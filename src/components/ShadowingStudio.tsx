"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Mic,
  MicOff,
  Volume2,
  Play,
  Square,
  Sparkles,
  BookOpen,
  Layers,
  ChevronLeft,
  ChevronRight,
  Award,
  Loader2,
  CheckCircle2,
  RotateCcw,
  Eye,
  EyeOff,
  Zap,
} from "lucide-react";
import type {
  ChapterUnit,
  Course,
  DictationEvaluationResult,
  FlashcardSRS,
  PracticeScriptBundle,
  PracticeSentenceItem,
  PronunciationEvaluation,
  SupportedStudyLanguage,
} from "@/types/course";
import {
  evaluateDictationInput,
  extractPracticeSentencesFromChapter,
  extractPracticeSentencesFromFlashcards,
  loadCachedAiScripts,
} from "@/lib/practiceUtils";
import {
  detectTextLang,
  extractCleanSpeechTranscript,
  speakSmartWithCallback,
  stopAllSpeech,
} from "@/lib/tts";
import { fetchAiAgent } from "@/lib/quotaManager";
import {
  recordLearningActivity,
  syncAttendanceWithSupabase,
} from "@/lib/storage";
import { triggerChibiCelebrate } from "@/lib/chibiEvents";
import AiScriptGeneratorPanel from "./practice/AiScriptGeneratorPanel";

type PracticeSource = "chapter" | "vocab" | "ai_dialogue";
type VisibilityMode = "full" | "text_only" | "blind";
const SPEED_OPTIONS = [0.8, 0.9, 1.0, 1.15] as const;

interface ShadowingStudioProps {
  course?: Course | null;
  chapter?: ChapterUnit | null;
  flashcards: FlashcardSRS[];
  starredKeys: string[];
}

function mapCourseLangToSupported(lang?: string): SupportedStudyLanguage {
  const lower = (lang || "").toLowerCase();
  if (lower.includes("chinese") || lower.includes("trung")) return "Chinese";
  if (lower.includes("japanese") || lower.includes("nhật")) return "Japanese";
  if (lower.includes("korean") || lower.includes("hàn")) return "Korean";
  return "English";
}

function detectSupportsParallelSpeechRec(): boolean {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (isIOS) return false;
  const SpeechRec =
    (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  return Boolean(SpeechRec);
}

function pickSupportedRecorderMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore
    }
  }
  return "";
}

export default function ShadowingStudio({
  course,
  chapter,
  flashcards,
  starredKeys,
}: ShadowingStudioProps) {
  const chapterItems = useMemo(
    () => extractPracticeSentencesFromChapter(chapter, 12),
    [chapter]
  );
  const vocabItems = useMemo(
    () => extractPracticeSentencesFromFlashcards(flashcards, starredKeys, 15),
    [flashcards, starredKeys]
  );

  const [aiScript, setAiScript] = useState<PracticeScriptBundle | null>(null);
  const [source, setSource] = useState<PracticeSource>(() => {
    if (chapterItems.length > 0) return "chapter";
    if (vocabItems.length > 0) return "vocab";
    return "ai_dialogue";
  });

  const [speed, setSpeed] = useState<number>(1.0);
  const [visibility, setVisibility] = useState<VisibilityMode>("full");
  const [autoShadow, setAutoShadow] = useState<boolean>(true);
  const [currentIndex, setCurrentIndex] = useState(0);

  // Playback & Recording state
  const [isModelPlaying, setIsModelPlaying] = useState(false);
  const [countdownActive, setCountdownActive] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [audioBase64, setAudioBase64] = useState<string>("");
  const [audioMimeType, setAudioMimeType] = useState<string>("audio/webm");
  const [recordError, setRecordError] = useState<string | null>(null);

  // Tier 1 (0 credit) & Tier 2 (5 credit AI) evaluations
  const [tier1Diff, setTier1Diff] = useState<DictationEvaluationResult | null>(null);
  const [selfRated, setSelfRated] = useState<"pass" | "retry" | null>(null);
  const [isAiEvaluating, setIsAiEvaluating] = useState(false);
  const [aiEval, setAiEval] = useState<PronunciationEvaluation | null>(null);
  const [aiEvalError, setAiEvalError] = useState<string | null>(null);

  const [scoresByItemId, setScoresByItemId] = useState<Record<string, number>>({});
  const [sessionLogged, setSessionLogged] = useState(false);
  const [supportsParallelSpeechRec, setSupportsParallelSpeechRec] = useState(false);

  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const transcriptRef = useRef<string>("");
  const countdownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ownAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setSupportsParallelSpeechRec(detectSupportsParallelSpeechRec());
    const cached = loadCachedAiScripts();
    if (cached.length > 0) {
      setAiScript((prev) => prev || cached[0]);
    }
  }, []);

  useEffect(() => {
    if (source === "chapter" && chapterItems.length === 0) {
      if (vocabItems.length > 0) setSource("vocab");
      else setSource("ai_dialogue");
    }
  }, [chapter?.id, chapterItems.length, vocabItems.length, source]);

  const items: PracticeSentenceItem[] = useMemo(() => {
    if (source === "chapter") return chapterItems;
    if (source === "vocab") return vocabItems;
    return aiScript?.items || [];
  }, [source, chapterItems, vocabItems, aiScript]);

  const safeIndex = items.length > 0 ? currentIndex % items.length : 0;
  const currentItem = items[safeIndex];

  const stopRecordingHardware = useCallback(() => {
    if (countdownTimerRef.current) {
      clearTimeout(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdownActive(false);

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }

    setIsRecording(false);
  }, []);

  const resetSentenceState = useCallback(() => {
    stopAllSpeech();
    stopRecordingHardware();
    setIsModelPlaying(false);
    setTranscript("");
    transcriptRef.current = "";
    setTier1Diff(null);
    setSelfRated(null);
    setAiEval(null);
    setAiEvalError(null);
    setRecordError(null);
    setAudioBase64("");
    setRecordedAudioUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [stopRecordingHardware]);

  useEffect(() => {
    resetSentenceState();
    setCurrentIndex(0);
    setScoresByItemId({});
    setSessionLogged(false);
  }, [source, chapter?.id, aiScript?.id, resetSentenceState]);

  useEffect(() => {
    return () => {
      stopAllSpeech();
      stopRecordingHardware();
      if (ownAudioRef.current) {
        ownAudioRef.current.pause();
      }
    };
  }, [stopRecordingHardware]);

  const startRecording = useCallback(async () => {
    if (!currentItem) return;
    stopAllSpeech();
    setIsModelPlaying(false);
    setRecordError(null);
    setTier1Diff(null);
    setSelfRated(null);
    setAiEval(null);
    setAiEvalError(null);
    setTranscript("");
    transcriptRef.current = "";
    setAudioBase64("");
    setRecordedAudioUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const chosenMime = pickSupportedRecorderMimeType();
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      const chunks: Blob[] = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const finalMime = recorder.mimeType || chosenMime || "audio/webm";
        setAudioMimeType(finalMime);
        if (chunks.length > 0) {
          const blob = new Blob(chunks, { type: finalMime });
          const url = URL.createObjectURL(blob);
          setRecordedAudioUrl(url);

          const reader = new FileReader();
          reader.onloadend = () => {
            const result = typeof reader.result === "string" ? reader.result : "";
            const base64 = result.includes(",") ? result.split(",")[1] : result;
            setAudioBase64(base64);
          };
          reader.readAsDataURL(blob);
        }

        // Run Tier 1 0-credit diff if transcript was captured
        const finalTranscript = transcriptRef.current.trim();
        if (finalTranscript && currentItem) {
          const diff = evaluateDictationInput(currentItem.text, finalTranscript);
          setTier1Diff(diff);
          setScoresByItemId((prev) => ({
            ...prev,
            [currentItem.id]: Math.max(prev[currentItem.id] ?? 0, diff.accuracy),
          }));
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);

      // Start parallel Web Speech Recognition when supported (non-iOS)
      if (supportsParallelSpeechRec) {
        const SpeechRec =
          (window as any).SpeechRecognition ||
          (window as any).webkitSpeechRecognition;
        if (SpeechRec) {
          try {
            const rec = new SpeechRec();
            rec.lang = detectTextLang(currentItem.text);
            rec.continuous = true;
            rec.interimResults = true;
            rec.onresult = (event: any) => {
              const cleaned = extractCleanSpeechTranscript(event.results);
              transcriptRef.current = cleaned;
              setTranscript(cleaned);
            };
            rec.onerror = () => {
              // Silent fallback to audio-only self-rating
            };
            recognitionRef.current = rec;
            rec.start();
          } catch {
            // ignore
          }
        }
      }
    } catch {
      setRecordError(
        "Không thể mở Micro. Hãy kiểm tra quyền truy cập Micro của trình duyệt rồi thử lại."
      );
      setIsRecording(false);
    }
  }, [currentItem, supportsParallelSpeechRec]);

  const handlePlayModelAndShadow = () => {
    if (!currentItem) return;
    if (isModelPlaying) {
      stopAllSpeech();
      setIsModelPlaying(false);
      return;
    }
    if (isRecording) {
      stopRecordingHardware();
    }
    setIsModelPlaying(true);
    speakSmartWithCallback(currentItem.text, {
      rate: speed,
      onEnd: () => {
        setIsModelPlaying(false);
        if (autoShadow) {
          setCountdownActive(true);
          countdownTimerRef.current = setTimeout(() => {
            setCountdownActive(false);
            void startRecording();
          }, 500);
        }
      },
      onError: () => setIsModelPlaying(false),
    });
  };

  const handlePlayOwnVoice = () => {
    if (!recordedAudioUrl) return;
    stopAllSpeech();
    if (ownAudioRef.current) {
      ownAudioRef.current.pause();
    }
    const audio = new Audio(recordedAudioUrl);
    ownAudioRef.current = audio;
    void audio.play();
  };

  const handleSelfRate = (rating: "pass" | "retry") => {
    if (!currentItem) return;
    setSelfRated(rating);
    const score = rating === "pass" ? 90 : 60;
    setScoresByItemId((prev) => ({
      ...prev,
      [currentItem.id]: Math.max(prev[currentItem.id] ?? 0, score),
    }));
  };

  const handleDeepAiEvaluate = async () => {
    if (!currentItem || (!audioBase64 && !transcript.trim()) || isAiEvaluating) return;
    setIsAiEvaluating(true);
    setAiEvalError(null);
    try {
      const res = await fetchAiAgent("/api/agent/evaluate-pronunciation", {
        expectedText: currentItem.text,
        spokenText: transcript.trim(),
        audioBase64,
        audioMimeType,
        contextHint: currentItem.translation || "",
      });
      const data = (await res.json()) as {
        evaluation?: PronunciationEvaluation;
        error?: string;
      };
      if (!res.ok || !data.evaluation) {
        throw new Error(data.error || "Không thể chấm phát âm AI lúc này.");
      }
      setAiEval(data.evaluation);
      setScoresByItemId((prev) => ({
        ...prev,
        [currentItem.id]: Math.max(
          prev[currentItem.id] ?? 0,
          data.evaluation!.overallScore
        ),
      }));
    } catch (err: unknown) {
      setAiEvalError(
        err instanceof Error ? err.message : "Không thể chấm phát âm AI lúc này."
      );
    } finally {
      setIsAiEvaluating(false);
    }
  };

  const goToIndex = (nextIdx: number) => {
    resetSentenceState();
    setCurrentIndex(nextIdx);
  };

  const completedCount = Object.keys(scoresByItemId).length;
  const avgScore =
    completedCount > 0
      ? Math.round(
          Object.values(scoresByItemId).reduce((a, b) => a + b, 0) /
            completedCount
        )
      : 0;

  const handleFinishAndLogSession = async () => {
    if (completedCount === 0 || sessionLogged) return;
    setSessionLogged(true);
    const sourceLabel =
      source === "chapter"
        ? `Chương ${chapter?.index ?? ""}: ${chapter?.title ?? "Sách"}`
        : source === "vocab"
        ? `Bộ Từ Vựng (${completedCount} câu)`
        : aiScript?.title || "Hội thoại AI";

    await recordLearningActivity({
      type: "shadowing_practice",
      title: `Luyện Shadowing: ${sourceLabel}`,
      details: `Đã nhại ${completedCount}/${items.length} câu • Điểm TB ${avgScore}%`,
    });
    await syncAttendanceWithSupabase();
    triggerChibiCelebrate({
      badge: "🎙️ CAO THỦ SHADOWING!",
      message: `Tuyệt vời! Bạn đã hoàn thành ${completedCount} câu Shadowing (TB ${avgScore}%)!`,
      subtext: "Cơ miệng và phản xạ nói đang tiến bộ từng ngày!",
    });
  };

  useEffect(() => {
    if (items.length > 0 && completedCount === items.length && !sessionLogged) {
      void handleFinishAndLogSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedCount, items.length, sessionLogged]);

  const isTextBlurred =
    visibility === "blind" && !recordedAudioUrl && !tier1Diff && !aiEval;

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="rounded-xl border-2 border-[#F5EFE6] bg-[#1D1C19] p-4 sm:p-5 shadow-[4px_4px_0_0_#F5EFE6] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#F5EFE6] bg-[#C8B6FF] text-[#141413]">
              <Mic className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-[#F5EFE6]">
                Shadowing Studio (Nghe &amp; Nhại Theo Nhịp)
              </h3>
              <p className="text-xs text-[#B8B2A6]">
                Nghe giọng mẫu → Tự động bật mic nhại theo → So sánh giọng &amp; độ khớp (0 credit).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg border-2 border-[#3A3832] bg-[#141413] px-3 py-1.5 text-xs font-extrabold text-[#F3C969]">
              Đã nhại: {completedCount}/{items.length}
            </span>
            {completedCount > 0 && (
              <span className="rounded-lg border-2 border-[#F5EFE6] bg-[#A7D7A9] px-3 py-1.5 text-xs font-extrabold text-[#141413]">
                TB: {avgScore}%
              </span>
            )}
          </div>
        </div>

        {/* 3 Source Tabs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setSource("chapter")}
            className={`min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs font-extrabold cursor-pointer ${
              source === "chapter"
                ? "border-[#F5EFE6] bg-[#F3C969] text-[#141413] shadow-[2px_2px_0_0_#F5EFE6]"
                : "border-[#3A3832] bg-[#141413] text-[#B8B2A6] hover:border-[#F5EFE6] hover:text-[#F5EFE6]"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Chương sách ({chapterItems.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSource("vocab")}
            className={`min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs font-extrabold cursor-pointer ${
              source === "vocab"
                ? "border-[#F5EFE6] bg-[#F3C969] text-[#141413] shadow-[2px_2px_0_0_#F5EFE6]"
                : "border-[#3A3832] bg-[#141413] text-[#B8B2A6] hover:border-[#F5EFE6] hover:text-[#F5EFE6]"
            }`}
          >
            <Layers className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Từ vựng ({vocabItems.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSource("ai_dialogue")}
            className={`min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs font-extrabold cursor-pointer ${
              source === "ai_dialogue"
                ? "border-[#F5EFE6] bg-[#C8B6FF] text-[#141413] shadow-[2px_2px_0_0_#F5EFE6]"
                : "border-[#3A3832] bg-[#141413] text-[#B8B2A6] hover:border-[#F5EFE6] hover:text-[#F5EFE6]"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">AI Tạo hội thoại</span>
          </button>
        </div>

        {/* Speed + Visibility + Auto-Shadow Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border-2 border-[#3A3832] bg-[#141413] p-1">
            <span className="px-2 text-[11px] font-extrabold text-[#B8B2A6]">Tốc độ:</span>
            {SPEED_OPTIONS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSpeed(sp)}
                className={`min-h-[34px] rounded-lg px-2.5 text-xs font-extrabold cursor-pointer ${
                  speed === sp
                    ? "bg-[#F3C969] text-[#141413]"
                    : "text-[#B8B2A6] hover:text-[#F5EFE6]"
                }`}
              >
                {sp}x
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border-2 border-[#3A3832] bg-[#141413] p-1">
            {(
              [
                { id: "full", label: "Đầy đủ", icon: Eye },
                { id: "text_only", label: "Chỉ chữ gốc", icon: Eye },
                { id: "blind", label: "Mù chữ", icon: EyeOff },
              ] as const
            ).map((v) => {
              const Icon = v.icon;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setVisibility(v.id)}
                  className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-xs font-extrabold cursor-pointer ${
                    visibility === v.id
                      ? "bg-[#C8B6FF] text-[#141413]"
                      : "text-[#B8B2A6] hover:text-[#F5EFE6]"
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  {v.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setAutoShadow((a) => !a)}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border-2 px-3 py-1.5 text-xs font-extrabold cursor-pointer ${
              autoShadow
                ? "border-[#A7D7A9] bg-[#A7D7A9]/20 text-[#A7D7A9]"
                : "border-[#3A3832] bg-[#141413] text-[#B8B2A6]"
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            Auto-Shadow: {autoShadow ? "BẬT" : "TẮT"}
          </button>
        </div>

        {source === "ai_dialogue" && (
          <AiScriptGeneratorPanel
            defaultLanguage={mapCourseLangToSupported(course?.targetLanguage)}
            activeScriptId={aiScript?.id}
            onSelectScript={(sc) => setAiScript(sc)}
          />
        )}
      </div>

      {/* Empty state */}
      {items.length === 0 ? (
        <div className="rounded-xl border-2 border-[#3A3832] bg-[#1D1C19] p-8 text-center space-y-3">
          <Mic className="mx-auto h-10 w-10 text-[#78746A]" />
          <h4 className="text-sm font-extrabold text-[#F5EFE6]">
            {source === "chapter"
              ? "Chương này chưa có bài giảng AI để lấy câu Shadowing."
              : source === "vocab"
              ? "Chương này chưa có thẻ từ vựng nào kèm câu ví dụ."
              : "Hãy chọn hoặc tạo một bài hội thoại AI ở bảng phía trên để bắt đầu!"}
          </h4>
          {source !== "ai_dialogue" && (
            <button
              type="button"
              onClick={() => setSource("ai_dialogue")}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 border-[#F5EFE6] bg-[#C8B6FF] px-4 py-2 text-xs font-extrabold text-[#141413] cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              Chuyển sang AI Tạo hội thoại ngay
            </button>
          )}
        </div>
      ) : (
        currentItem && (
          <div className="rounded-xl border-2 border-[#F5EFE6] bg-[#1D1C19] p-5 sm:p-6 shadow-[4px_4px_0_0_#F5EFE6] space-y-5">
            {/* Sentence Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {items.map((it, idx) => {
                const sc = scoresByItemId[it.id];
                const active = idx === safeIndex;
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => goToIndex(idx)}
                    className={`shrink-0 min-h-[36px] rounded-lg border-2 px-3 py-1 text-xs font-extrabold cursor-pointer ${
                      active
                        ? "border-[#F5EFE6] bg-[#C8B6FF] text-[#141413]"
                        : sc !== undefined
                        ? "border-[#A7D7A9] bg-[#A7D7A9]/15 text-[#A7D7A9]"
                        : "border-[#3A3832] bg-[#141413] text-[#B8B2A6]"
                    }`}
                  >
                    Câu {idx + 1}
                    {sc !== undefined ? ` (${sc}%)` : ""}
                  </button>
                );
              })}
            </div>

            {/* Target Sentence Display */}
            <div className="rounded-xl border-2 border-[#3A3832] bg-[#141413] p-5 space-y-2.5 text-center">
              <div className="flex flex-wrap items-center justify-center gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#F3C969]">
                  Câu {safeIndex + 1} / {items.length}
                </span>
                {currentItem.speaker && (
                  <span className="rounded bg-[#C8B6FF]/20 px-2 py-0.5 text-[11px] font-extrabold text-[#C8B6FF]">
                    {currentItem.speaker}
                  </span>
                )}
              </div>

              <p
                className={`text-lg sm:text-xl font-extrabold leading-relaxed text-[#F5EFE6] transition-all ${
                  isTextBlurred ? "blur-md select-none opacity-40" : ""
                }`}
              >
                {currentItem.text}
              </p>

              {isTextBlurred && (
                <p className="text-xs font-bold text-[#C8B6FF]">
                  Chế độ Mù chữ: Nghe kỹ và nhại lại — chữ gốc sẽ tự hiện sau khi bạn ghi âm xong!
                </p>
              )}

              {visibility === "full" && currentItem.ipaOrPhonetic && (
                <p className="font-mono text-xs text-[#C8B6FF]">
                  {currentItem.ipaOrPhonetic}
                </p>
              )}

              {visibility === "full" && currentItem.translation && (
                <p className="text-xs text-[#B8B2A6]">{currentItem.translation}</p>
              )}
            </div>

            {/* Primary Shadowing Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handlePlayModelAndShadow}
                className={`flex min-h-[54px] items-center justify-center gap-2 rounded-xl border-2 border-[#F5EFE6] px-4 py-3 text-sm font-extrabold text-[#141413] shadow-[3px_3px_0_0_#F5EFE6] transition-transform active:translate-x-[1px] active:translate-y-[1px] cursor-pointer ${
                  isModelPlaying
                    ? "bg-[#FF8A8A]"
                    : countdownActive
                    ? "bg-[#F3C969]"
                    : "bg-[#A7D7A9]"
                }`}
              >
                {isModelPlaying ? (
                  <>
                    <Square className="h-4 w-4 fill-current" />
                    Đang đọc mẫu ({speed}x) — Bấm dừng
                  </>
                ) : countdownActive ? (
                  <>
                    <Mic className="h-4 w-4 animate-pulse" />
                    Chuẩn bị nhại theo...
                  </>
                ) : (
                  <>
                    <Volume2 className="h-5 w-5" />
                    {autoShadow ? "1. Nghe mẫu → Tự bật mic nhại" : "1. Nghe giọng mẫu"}
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isRecording) {
                    stopRecordingHardware();
                  } else {
                    void startRecording();
                  }
                }}
                className={`flex min-h-[54px] items-center justify-center gap-2 rounded-xl border-2 border-[#F5EFE6] px-4 py-3 text-sm font-extrabold shadow-[3px_3px_0_0_#F5EFE6] transition-transform active:translate-x-[1px] active:translate-y-[1px] cursor-pointer ${
                  isRecording
                    ? "bg-[#FF8A8A] text-[#141413] animate-pulse"
                    : "bg-[#C8B6FF] text-[#141413]"
                }`}
              >
                {isRecording ? (
                  <>
                    <MicOff className="h-5 w-5" />
                    Đang ghi âm... Bấm để Dừng &amp; Chấm
                  </>
                ) : (
                  <>
                    <Mic className="h-5 w-5" />
                    2. Bấm ghi âm nhại lại
                  </>
                )}
              </button>
            </div>

            {recordError && (
              <p className="rounded-xl border border-[#FF8A8A] bg-[#FF8A8A]/10 px-4 py-2.5 text-xs font-bold text-[#FF8A8A]">
                {recordError}
              </p>
            )}

            {/* Live transcript preview while recording */}
            {isRecording && transcript && (
              <div className="rounded-xl border border-[#C8B6FF]/50 bg-[#141413] p-3 text-xs text-[#F5EFE6]">
                <span className="font-extrabold text-[#C8B6FF]">Đang nhận diện: </span>
                {transcript}
              </div>
            )}

            {/* Post-recording Results: Own Voice Playback + Tier 1 (0 credit) + Tier 2 (5 credit AI) */}
            {(recordedAudioUrl || tier1Diff) && !isRecording && (
              <div className="rounded-xl border-2 border-[#F5EFE6] bg-[#141413] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {recordedAudioUrl && (
                      <button
                        type="button"
                        onClick={handlePlayOwnVoice}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border-2 border-[#F5EFE6] bg-[#F3C969] px-3.5 py-2 text-xs font-extrabold text-[#141413] cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Nghe lại giọng mình
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        stopAllSpeech();
                        speakSmartWithCallback(currentItem.text, { rate: speed });
                      }}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border-2 border-[#3A3832] bg-[#1D1C19] px-3.5 py-2 text-xs font-bold text-[#F5EFE6] hover:border-[#F5EFE6] cursor-pointer"
                    >
                      <Volume2 className="h-3.5 w-3.5 text-[#A7D7A9]" />
                      So với giọng mẫu
                    </button>
                  </div>

                  {/* Tier 2 Optional Deep AI Analysis (5 credits, matching quotaManager.ts) */}
                  <button
                    type="button"
                    disabled={isAiEvaluating || (!audioBase64 && !transcript.trim())}
                    onClick={handleDeepAiEvaluate}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border-2 border-[#F5EFE6] bg-[#C8B6FF] px-3.5 py-2 text-xs font-extrabold text-[#141413] disabled:opacity-50 cursor-pointer"
                  >
                    {isAiEvaluating ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        AI đang phân tích sóng âm...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        AI Phân Tích Âm Vị (5 credit)
                      </>
                    )}
                  </button>
                </div>

                {/* Tier 1 Instant Diff (0 credit) OR iOS Safari / Firefox 0-credit Self-Rating */}
                {tier1Diff ? (
                  <div className="space-y-2 border-t border-[#3A3832] pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`rounded-lg border-2 border-[#F5EFE6] px-2.5 py-0.5 text-xs font-extrabold text-[#141413] ${
                          tier1Diff.accuracy >= 85
                            ? "bg-[#A7D7A9]"
                            : tier1Diff.accuracy >= 60
                            ? "bg-[#F3C969]"
                            : "bg-[#FF8A8A]"
                        }`}
                      >
                        Độ khớp tức thì (0 credit): {tier1Diff.accuracy}% ({tier1Diff.correctCount}/{tier1Diff.totalExpected})
                      </span>
                      <span className="text-[11px] text-[#B8B2A6]">
                        Bạn vừa nói: “{transcript}”
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {tier1Diff.tokens.map((tok, i) => (
                        <span
                          key={i}
                          className={`rounded-md px-2 py-0.5 text-xs font-bold ${
                            tok.status === "correct"
                              ? "bg-[#A7D7A9]/20 text-[#A7D7A9]"
                              : tok.status === "missing"
                              ? "border border-dashed border-[#F3C969] bg-[#F3C969]/15 text-[#F3C969]"
                              : tok.status === "wrong"
                              ? "bg-[#FF8A8A]/20 text-[#FF8A8A]"
                              : "bg-[#3A3832] text-[#B8B2A6] line-through"
                          }`}
                        >
                          {tok.status === "wrong"
                            ? `${tok.actual} → ${tok.expected}`
                            : tok.expected || tok.actual}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5 border-t border-[#3A3832] pt-3">
                    <p className="text-xs text-[#D5CFC2]">
                      Hãy bấm <strong>Nghe lại giọng mình</strong> so với <strong>giọng mẫu</strong> rồi tự đánh giá nhịp điệu &amp; phát âm (0 credit):
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelfRate("pass")}
                        className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border-2 px-4 py-2 text-xs font-extrabold cursor-pointer ${
                          selfRated === "pass"
                            ? "border-[#F5EFE6] bg-[#A7D7A9] text-[#141413]"
                            : "border-[#A7D7A9]/60 bg-[#A7D7A9]/10 text-[#A7D7A9]"
                        }`}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Đạt — Tự tin
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelfRate("retry")}
                        className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border-2 px-4 py-2 text-xs font-extrabold cursor-pointer ${
                          selfRated === "retry"
                            ? "border-[#F5EFE6] bg-[#F3C969] text-[#141413]"
                            : "border-[#F3C969]/60 bg-[#F3C969]/10 text-[#F3C969]"
                        }`}
                      >
                        <RotateCcw className="h-4 w-4" />
                        Cần luyện thêm
                      </button>
                    </div>
                  </div>
                )}

                {aiEvalError && (
                  <p className="text-xs font-bold text-[#FF8A8A]">{aiEvalError}</p>
                )}

                {/* Tier 2 Deep AI Pronunciation Report */}
                {aiEval && (
                  <div className="space-y-2.5 border-t border-[#3A3832] pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg border-2 border-[#F5EFE6] bg-[#C8B6FF] px-3 py-1 text-xs font-extrabold text-[#141413]">
                        AI Chấm Sâu: {aiEval.overallScore}/100 ({aiEval.accuracyGrade})
                      </span>
                      <span className="text-xs font-bold text-[#A7D7A9]">
                        Trôi chảy: {aiEval.fluencyScore}%
                      </span>
                    </div>
                    <p className="text-xs text-[#F5EFE6]">{aiEval.generalFeedback}</p>
                    {aiEval.mispronouncedWords && aiEval.mispronouncedWords.length > 0 && (
                      <div className="space-y-1.5">
                        {aiEval.mispronouncedWords.map((mw, idx) => (
                          <div
                            key={idx}
                            className="rounded-lg border border-[#FF8A8A]/40 bg-[#FF8A8A]/10 p-2.5 text-xs"
                          >
                            <span className="font-extrabold text-[#FF8A8A]">{mw.word}</span>{" "}
                            {mw.expectedPhonetic && (
                              <span className="font-mono text-[#C8B6FF]">{mw.expectedPhonetic}</span>
                            )}
                            : <span className="text-[#F5EFE6]">{mw.issue}</span>
                            {mw.tip && (
                              <p className="mt-0.5 text-[11px] text-[#A7D7A9]">
                                Mẹo sửa: {mw.tip}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Navigation & Finish */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <button
                type="button"
                disabled={safeIndex === 0}
                onClick={() => goToIndex(safeIndex - 1)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border-2 border-[#F5EFE6] bg-[#141413] px-4 py-2 text-xs font-extrabold text-[#F5EFE6] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4 text-[#F3C969]" />
                Câu trước
              </button>

              {completedCount >= 1 && !sessionLogged && (
                <button
                  type="button"
                  onClick={handleFinishAndLogSession}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border-2 border-[#F5EFE6] bg-[#A7D7A9] px-4 py-2 text-xs font-extrabold text-[#141413] shadow-[2px_2px_0_0_#F5EFE6] cursor-pointer"
                >
                  <Award className="h-4 w-4" />
                  Lưu điểm danh ({completedCount} câu)
                </button>
              )}

              <button
                type="button"
                disabled={safeIndex >= items.length - 1}
                onClick={() => goToIndex(safeIndex + 1)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border-2 border-[#F5EFE6] bg-[#141413] px-4 py-2 text-xs font-extrabold text-[#F5EFE6] disabled:opacity-40 cursor-pointer"
              >
                Câu tiếp theo
                <ChevronRight className="h-4 w-4 text-[#F3C969]" />
              </button>
            </div>
          </div>
        )
      )}
    </div>
  );
}
