"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Headphones,
  Volume2,
  RotateCcw,
  Lightbulb,
  Eye,
  EyeOff,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Sparkles,
  BookOpen,
  Layers,
  Award,
  Square,
} from "lucide-react";
import type {
  ChapterUnit,
  Course,
  DictationEvaluationResult,
  FlashcardSRS,
  PracticeScriptBundle,
  PracticeSentenceItem,
  SupportedStudyLanguage,
} from "@/types/course";
import {
  evaluateDictationInput,
  extractPracticeSentencesFromChapter,
  extractPracticeSentencesFromFlashcards,
  loadCachedAiScripts,
} from "@/lib/practiceUtils";
import { speakSmartWithCallback, stopAllSpeech } from "@/lib/tts";
import {
  recordLearningActivity,
  syncAttendanceWithSupabase,
} from "@/lib/storage";
import { triggerChibiCelebrate } from "@/lib/chibiEvents";
import AiScriptGeneratorPanel from "./practice/AiScriptGeneratorPanel";

type PracticeSource = "chapter" | "vocab" | "ai_dialogue";
const SPEED_OPTIONS = [0.75, 0.9, 1.0, 1.15] as const;

interface DictationStudioProps {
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

export default function DictationStudio({
  course,
  chapter,
  flashcards,
  starredKeys,
}: DictationStudioProps) {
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
  const [currentIndex, setCurrentIndex] = useState(0);
  const [userInput, setUserInput] = useState("");
  const [evaluation, setEvaluation] = useState<DictationEvaluationResult | null>(null);
  const [showTranslation, setShowTranslation] = useState(false);
  const [showAnswerReveal, setShowAnswerReveal] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [scoresByItemId, setScoresByItemId] = useState<Record<string, number>>({});
  const [sessionLogged, setSessionLogged] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const cached = loadCachedAiScripts();
    if (cached.length > 0) {
      setAiScript((prev) => prev || cached[0]);
    }
  }, []);

  // Auto-switch away from empty source when chapter/course changes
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

  // Reset index when source or list changes
  useEffect(() => {
    setCurrentIndex(0);
    setUserInput("");
    setEvaluation(null);
    setShowAnswerReveal(false);
    setScoresByItemId({});
    setSessionLogged(false);
    stopAllSpeech();
    setIsPlaying(false);
  }, [source, chapter?.id, aiScript?.id]);

  // Cleanup speech on unmount
  useEffect(() => {
    return () => {
      stopAllSpeech();
    };
  }, []);

  const safeIndex = items.length > 0 ? currentIndex % items.length : 0;
  const currentItem = items[safeIndex];

  const handlePlayAudio = () => {
    if (!currentItem) return;
    if (isPlaying) {
      stopAllSpeech();
      setIsPlaying(false);
      return;
    }
    setIsPlaying(true);
    speakSmartWithCallback(currentItem.text, {
      rate: speed,
      onEnd: () => setIsPlaying(false),
      onError: () => setIsPlaying(false),
    });
  };

  const handleCheck = () => {
    if (!currentItem || !userInput.trim()) return;
    const res = evaluateDictationInput(currentItem.text, userInput);
    setEvaluation(res);
    setScoresByItemId((prev) => ({
      ...prev,
      [currentItem.id]: Math.max(prev[currentItem.id] ?? 0, res.accuracy),
    }));
  };

  const handleHintNextWord = () => {
    if (!currentItem) return;
    const expectedWords = currentItem.text.trim().split(/\s+/);
    const currentWords = userInput.trim() ? userInput.trim().split(/\s+/) : [];
    if (expectedWords.length === 1 && /[\u3040-\u30ff\u4e00-\u9fff]/.test(currentItem.text)) {
      // CJK character hint
      const chars = Array.from(currentItem.text.trim());
      const nextLen = Math.min(chars.length, Array.from(userInput.trim()).length + 2);
      setUserInput(chars.slice(0, nextLen).join(""));
    } else {
      const nextCount = Math.min(expectedWords.length, currentWords.length + 1);
      setUserInput(expectedWords.slice(0, nextCount).join(" ") + " ");
    }
    textareaRef.current?.focus();
  };

  const goToIndex = (nextIdx: number) => {
    stopAllSpeech();
    setIsPlaying(false);
    setCurrentIndex(nextIdx);
    setUserInput("");
    setEvaluation(null);
    setShowAnswerReveal(false);
    setTimeout(() => textareaRef.current?.focus(), 60);
  };

  const completedCount = Object.keys(scoresByItemId).length;
  const avgAccuracy =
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
        : aiScript?.title || "Bài nghe AI";

    await recordLearningActivity({
      type: "dictation_practice",
      title: `Nghe Chép Chính Tả: ${sourceLabel}`,
      details: `Hoàn thành ${completedCount}/${items.length} câu • Độ chính xác TB ${avgAccuracy}%`,
    });
    await syncAttendanceWithSupabase();
    triggerChibiCelebrate({
      badge: "🎧 BẬC THẦY NGHE CHÉP!",
      message: `Xuất sắc! Hoàn thành ${completedCount} câu Dictation với độ chính xác ${avgAccuracy}%!`,
      subtext: "Đã cộng vào chuỗi ngày học & đồng bộ Cloud!",
    });
  };

  // Auto-log when user completes all sentences in a session
  useEffect(() => {
    if (
      items.length > 0 &&
      completedCount === items.length &&
      !sessionLogged
    ) {
      void handleFinishAndLogSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedCount, items.length, sessionLogged]);

  return (
    <div className="space-y-4">
      {/* Header & Source Selector */}
      <div className="rounded-xl border-2 border-[#F5EFE6] bg-[#1D1C19] p-4 sm:p-5 shadow-[4px_4px_0_0_#F5EFE6] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#F5EFE6] bg-[#A7D7A9] text-[#141413]">
              <Headphones className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-[#F5EFE6]">
                Phòng Nghe Chép Chính Tả (Dictation)
              </h3>
              <p className="text-xs text-[#B8B2A6]">
                Nghe từng câu, gõ lại chính xác &amp; soi từng từ thiếu/sai tức thì (0 credit).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg border-2 border-[#3A3832] bg-[#141413] px-3 py-1.5 text-xs font-extrabold text-[#F3C969]">
              Đã chép: {completedCount}/{items.length}
            </span>
            {completedCount > 0 && (
              <span className="rounded-lg border-2 border-[#F5EFE6] bg-[#A7D7A9] px-3 py-1.5 text-xs font-extrabold text-[#141413]">
                TB: {avgAccuracy}%
              </span>
            )}
          </div>
        </div>

        {/* 3 Source Tabs + Speed Control */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1">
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
              <span className="truncate">AI Tạo bài nghe</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 rounded-xl border-2 border-[#3A3832] bg-[#141413] p-1">
            <span className="px-2 text-[11px] font-extrabold text-[#B8B2A6]">Tốc độ:</span>
            {SPEED_OPTIONS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSpeed(sp)}
                className={`min-h-[36px] rounded-lg px-2.5 text-xs font-extrabold cursor-pointer ${
                  speed === sp
                    ? "bg-[#F3C969] text-[#141413]"
                    : "text-[#B8B2A6] hover:text-[#F5EFE6]"
                }`}
              >
                {sp}x
              </button>
            ))}
          </div>
        </div>

        {/* AI Generator Panel when AI source selected */}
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
          <Headphones className="mx-auto h-10 w-10 text-[#78746A]" />
          <h4 className="text-sm font-extrabold text-[#F5EFE6]">
            {source === "chapter"
              ? "Chương này chưa được soạn bài giảng AI để trích câu nghe."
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
              Chuyển sang AI Tạo bài nghe ngay
            </button>
          )}
        </div>
      ) : (
        currentItem && (
          <div className="rounded-xl border-2 border-[#F5EFE6] bg-[#1D1C19] p-5 sm:p-6 shadow-[4px_4px_0_0_#F5EFE6] space-y-5">
            {/* Sentence Index Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {items.map((it, idx) => {
                const score = scoresByItemId[it.id];
                const isActive = idx === safeIndex;
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => goToIndex(idx)}
                    className={`shrink-0 min-h-[36px] rounded-lg border-2 px-3 py-1 text-xs font-extrabold cursor-pointer ${
                      isActive
                        ? "border-[#F5EFE6] bg-[#F3C969] text-[#141413]"
                        : score !== undefined
                        ? "border-[#A7D7A9] bg-[#A7D7A9]/15 text-[#A7D7A9]"
                        : "border-[#3A3832] bg-[#141413] text-[#B8B2A6]"
                    }`}
                  >
                    Câu {idx + 1}
                    {score !== undefined ? ` (${score}%)` : ""}
                  </button>
                );
              })}
            </div>

            {/* Big Audio Play Control */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 rounded-xl border-2 border-[#3A3832] bg-[#141413] p-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handlePlayAudio}
                  className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border-2 border-[#F5EFE6] shadow-[3px_3px_0_0_#F5EFE6] transition-transform active:translate-x-[1px] active:translate-y-[1px] cursor-pointer ${
                    isPlaying
                      ? "bg-[#FF8A8A] text-[#141413]"
                      : "bg-[#A7D7A9] text-[#141413]"
                  }`}
                  title="Phát / Dừng câu (Phím tắt: Tab)"
                >
                  {isPlaying ? (
                    <Square className="h-6 w-6 fill-current" />
                  ) : (
                    <Volume2 className="h-7 w-7" />
                  )}
                </button>
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-[#F5EFE6]">
                      Câu {safeIndex + 1} / {items.length}
                    </span>
                    {currentItem.speaker && (
                      <span className="rounded bg-[#C8B6FF]/20 px-2 py-0.5 text-[11px] font-extrabold text-[#C8B6FF]">
                        {currentItem.speaker}
                      </span>
                    )}
                    {currentItem.focusWord && (
                      <span className="rounded bg-[#F3C969]/15 px-2 py-0.5 text-[11px] font-bold text-[#F3C969]">
                        Từ khóa: {currentItem.focusWord}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#B8B2A6]">
                    Bấm loa hoặc nhấn <kbd className="rounded bg-[#2A2823] px-1.5 py-0.5 font-mono text-[10px] text-[#F5EFE6]">Tab</kbd> để nghe lại ở tốc độ {speed}x. Nhấn <kbd className="rounded bg-[#2A2823] px-1.5 py-0.5 font-mono text-[10px] text-[#F5EFE6]">Enter</kbd> để kiểm tra.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowTranslation((v) => !v)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border-2 border-[#3A3832] bg-[#1D1C19] px-3 py-1.5 text-xs font-bold text-[#F5EFE6] hover:border-[#F5EFE6] cursor-pointer"
                >
                  {showTranslation ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {showTranslation ? "Ẩn dịch" : "Xem dịch"}
                </button>
                <button
                  type="button"
                  onClick={handleHintNextWord}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border-2 border-[#3A3832] bg-[#1D1C19] px-3 py-1.5 text-xs font-bold text-[#F3C969] hover:border-[#F3C969] cursor-pointer"
                >
                  <Lightbulb className="h-3.5 w-3.5" />
                  Gợi ý 1 từ
                </button>
              </div>
            </div>

            {showTranslation && currentItem.translation && (
              <div className="rounded-xl border border-[#3A3832] bg-[#141413] px-4 py-2.5 text-xs text-[#D5CFC2]">
                <strong className="text-[#F3C969]">Nghĩa tiếng Việt:</strong>{" "}
                {currentItem.translation}
              </div>
            )}

            {/* Dictation Input */}
            <div className="space-y-3">
              <textarea
                ref={textareaRef}
                rows={3}
                value={userInput}
                onChange={(e) => {
                  setUserInput(e.target.value);
                  if (evaluation) setEvaluation(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Tab") {
                    e.preventDefault();
                    handlePlayAudio();
                  } else if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (evaluation && safeIndex < items.length - 1) {
                      goToIndex(safeIndex + 1);
                    } else {
                      handleCheck();
                    }
                  }
                }}
                placeholder="Gõ lại chính xác những gì bạn vừa nghe được..."
                spellCheck={false}
                className="w-full rounded-xl border-2 border-[#F5EFE6] bg-[#141413] p-4 text-base font-bold text-[#F5EFE6] placeholder:text-[#78746A] focus:outline-none focus:ring-2 focus:ring-[#A7D7A9]"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAnswerReveal((v) => !v)}
                    className="min-h-[44px] rounded-xl border-2 border-[#3A3832] bg-[#141413] px-3.5 py-2 text-xs font-bold text-[#B8B2A6] hover:border-[#F5EFE6] hover:text-[#F5EFE6] cursor-pointer"
                  >
                    {showAnswerReveal ? "Ẩn đáp án" : "Hiện đáp án"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUserInput("");
                      setEvaluation(null);
                      textareaRef.current?.focus();
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border-2 border-[#3A3832] bg-[#141413] px-3.5 py-2 text-xs font-bold text-[#B8B2A6] hover:border-[#F5EFE6] hover:text-[#F5EFE6] cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Gõ lại
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!userInput.trim()}
                  onClick={handleCheck}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 border-[#F5EFE6] bg-[#F3C969] px-6 py-2 text-xs font-extrabold text-[#141413] shadow-[3px_3px_0_0_#F5EFE6] disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Kiểm tra chính tả
                </button>
              </div>
            </div>

            {showAnswerReveal && (
              <div className="rounded-xl border-2 border-[#C8B6FF]/60 bg-[#141413] p-4 space-y-1">
                <p className="text-[11px] font-extrabold uppercase text-[#C8B6FF]">
                  Đáp án chuẩn:
                </p>
                <p className="text-sm font-extrabold text-[#F5EFE6]">
                  {currentItem.text}
                </p>
                {currentItem.ipaOrPhonetic && (
                  <p className="font-mono text-xs text-[#B8B2A6]">
                    {currentItem.ipaOrPhonetic}
                  </p>
                )}
              </div>
            )}

            {/* Word-by-word Diff Result */}
            {evaluation && (
              <div className="rounded-xl border-2 border-[#F5EFE6] bg-[#141413] p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-lg border-2 border-[#F5EFE6] px-3 py-1 text-xs font-extrabold text-[#141413] ${
                        evaluation.accuracy >= 85
                          ? "bg-[#A7D7A9]"
                          : evaluation.accuracy >= 60
                          ? "bg-[#F3C969]"
                          : "bg-[#FF8A8A]"
                      }`}
                    >
                      Chính xác: {evaluation.accuracy}% ({evaluation.correctCount}/{evaluation.totalExpected})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                    <span className="text-[#A7D7A9]">● Đúng</span>
                    <span className="text-[#FF8A8A]">● Gõ sai</span>
                    <span className="text-[#F3C969]">● Nghe sót</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 leading-loose">
                  {evaluation.tokens.map((tok, i) => {
                    if (tok.status === "correct") {
                      return (
                        <span
                          key={i}
                          className="rounded-md bg-[#A7D7A9]/20 px-2 py-0.5 text-sm font-bold text-[#A7D7A9]"
                        >
                          {tok.expected}
                        </span>
                      );
                    }
                    if (tok.status === "wrong") {
                      return (
                        <span
                          key={i}
                          className="inline-flex items-center gap-1 rounded-md border border-[#FF8A8A]/60 bg-[#FF8A8A]/15 px-2 py-0.5 text-sm font-bold"
                        >
                          <span className="line-through text-[#FF8A8A]">{tok.actual}</span>
                          <span className="text-[#F5EFE6]">→ {tok.expected}</span>
                        </span>
                      );
                    }
                    if (tok.status === "missing") {
                      return (
                        <span
                          key={i}
                          className="rounded-md border border-dashed border-[#F3C969] bg-[#F3C969]/15 px-2 py-0.5 text-sm font-bold text-[#F3C969]"
                          title="Từ bạn nghe sót"
                        >
                          {tok.expected}
                        </span>
                      );
                    }
                    return (
                      <span
                        key={i}
                        className="rounded-md bg-[#3A3832] px-2 py-0.5 text-xs line-through text-[#B8B2A6]"
                        title="Từ gõ dư"
                      >
                        {tok.actual}
                      </span>
                    );
                  })}
                </div>

                {currentItem.translation && (
                  <p className="border-t border-[#3A3832] pt-2 text-xs text-[#B8B2A6]">
                    <strong className="text-[#F5EFE6]">Nghĩa:</strong> {currentItem.translation}
                  </p>
                )}
              </div>
            )}

            {/* Navigation + Finish Session */}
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
