"use client";

import React, { useEffect, useState } from "react";
import { Sparkles, Loader2, History, MessageSquare, Mic2, CheckCircle2 } from "lucide-react";
import type {
  CEFRLevel,
  PracticeScriptBundle,
  SupportedStudyLanguage,
} from "@/types/course";
import { fetchAiAgent } from "@/lib/quotaManager";
import { loadCachedAiScripts, saveCachedAiScript } from "@/lib/practiceUtils";

const QUICK_TOPICS = [
  "Giao tiếp hằng ngày ở quán cà phê",
  "Phỏng vấn xin việc bằng ngoại ngữ",
  "Đặt phòng khách sạn & du lịch",
  "Thảo luận công việc & họp nhóm",
  "IELTS Speaking: Công nghệ & AI",
];

const LEVELS: CEFRLevel[] = ["A1", "A2", "B1", "B2", "C1", "C2"];
const LANGUAGES: { value: SupportedStudyLanguage; label: string }[] = [
  { value: "English", label: "Tiếng Anh" },
  { value: "Chinese", label: "Tiếng Trung" },
  { value: "Japanese", label: "Tiếng Nhật" },
  { value: "Korean", label: "Tiếng Hàn" },
];

interface AiScriptGeneratorPanelProps {
  defaultLanguage?: SupportedStudyLanguage;
  activeScriptId?: string;
  onSelectScript: (script: PracticeScriptBundle) => void;
}

export default function AiScriptGeneratorPanel({
  defaultLanguage = "English",
  activeScriptId,
  onSelectScript,
}: AiScriptGeneratorPanelProps) {
  const [topic, setTopic] = useState("");
  const [level, setLevel] = useState<CEFRLevel>("B1");
  const [language, setLanguage] = useState<SupportedStudyLanguage>(defaultLanguage);
  const [mode, setMode] = useState<"dialogue" | "monologue">("dialogue");
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cachedScripts, setCachedScripts] = useState<PracticeScriptBundle[]>([]);

  useEffect(() => {
    const loaded = loadCachedAiScripts();
    setCachedScripts(loaded);
  }, []);

  const handleGenerate = async () => {
    const cleanTopic = topic.trim();
    if (!cleanTopic || isGenerating) return;
    setIsGenerating(true);
    setErrorMsg(null);
    try {
      const res = await fetchAiAgent("/api/agent/generate-practice-script", {
        topic: cleanTopic,
        level,
        language,
        mode,
        sentenceCount: 7,
      });
      const data = (await res.json()) as {
        script?: PracticeScriptBundle;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Không thể tạo bài luyện lúc này.");
      }
      if (data.script && data.script.items.length > 0) {
        const updated = saveCachedAiScript(data.script);
        setCachedScripts(updated);
        onSelectScript(data.script);
        setTopic("");
      } else {
        setErrorMsg("AI chưa trả về câu luyện tập nào. Hãy thử chủ đề rõ hơn nhé.");
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Không thể tạo bài luyện lúc này."
      );
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="rounded-xl border-2 border-[#F5EFE6] bg-[#141413] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#C8B6FF]" />
          <h4 className="text-sm font-extrabold text-[#F5EFE6]">
            AI Tạo Bài Hội Thoại / Bài Nghe Theo Chủ Đề
          </h4>
        </div>
        <span className="rounded-md border border-[#3A3832] bg-[#1D1C19] px-2.5 py-0.5 text-[11px] font-bold text-[#F3C969]">
          2 AI credit / bài • Lưu sẵn trên máy để luyện lại miễn phí
        </span>
      </div>

      {/* Quick topic chips */}
      <div className="flex flex-wrap gap-1.5">
        {QUICK_TOPICS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTopic(t)}
            className="min-h-[34px] rounded-lg border border-[#3A3832] bg-[#1D1C19] px-2.5 py-1 text-[11px] font-bold text-[#D5CFC2] hover:border-[#C8B6FF] hover:text-[#F5EFE6] transition-colors cursor-pointer"
          >
            {t}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
        <input
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleGenerate();
            }
          }}
          placeholder="Nhập chủ đề bạn muốn luyện (VD: Gọi đồ ăn, Thương lượng lương...)"
          className="min-h-[44px] sm:col-span-5 rounded-xl border-2 border-[#3A3832] bg-[#1D1C19] px-3.5 py-2 text-xs font-bold text-[#F5EFE6] placeholder:text-[#78746A] focus:border-[#F5EFE6] focus:outline-none"
        />

        <select
          value={language}
          onChange={(e) => setLanguage(e.target.value as SupportedStudyLanguage)}
          className="min-h-[44px] sm:col-span-2 rounded-xl border-2 border-[#3A3832] bg-[#1D1C19] px-2.5 py-2 text-xs font-bold text-[#F5EFE6] focus:border-[#F5EFE6] focus:outline-none"
        >
          {LANGUAGES.map((l) => (
            <option key={l.value} value={l.value}>
              {l.label}
            </option>
          ))}
        </select>

        <select
          value={level}
          onChange={(e) => setLevel(e.target.value as CEFRLevel)}
          className="min-h-[44px] sm:col-span-2 rounded-xl border-2 border-[#3A3832] bg-[#1D1C19] px-2.5 py-2 text-xs font-bold text-[#F5EFE6] focus:border-[#F5EFE6] focus:outline-none"
        >
          {LEVELS.map((lv) => (
            <option key={lv} value={lv}>
              Trình độ {lv}
            </option>
          ))}
        </select>

        <div className="sm:col-span-3 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setMode("dialogue")}
            className={`min-h-[44px] inline-flex items-center justify-center gap-1 rounded-xl border-2 px-2 text-xs font-extrabold cursor-pointer ${
              mode === "dialogue"
                ? "border-[#F5EFE6] bg-[#C8B6FF] text-[#141413]"
                : "border-[#3A3832] bg-[#1D1C19] text-[#B8B2A6]"
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5 shrink-0" />
            Hội thoại
          </button>
          <button
            type="button"
            onClick={() => setMode("monologue")}
            className={`min-h-[44px] inline-flex items-center justify-center gap-1 rounded-xl border-2 px-2 text-xs font-extrabold cursor-pointer ${
              mode === "monologue"
                ? "border-[#F5EFE6] bg-[#C8B6FF] text-[#141413]"
                : "border-[#3A3832] bg-[#1D1C19] text-[#B8B2A6]"
            }`}
          >
            <Mic2 className="h-3.5 w-3.5 shrink-0" />
            Bài nói
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {errorMsg ? (
          <p className="text-xs font-bold text-[#FF8A8A]">{errorMsg}</p>
        ) : (
          <p className="text-[11px] text-[#B8B2A6]">
            AI tạo 7 câu tự nhiên kèm phiên âm &amp; dịch Việt để luyện cả Dictation lẫn Shadowing.
          </p>
        )}
        <button
          type="button"
          disabled={!topic.trim() || isGenerating}
          onClick={handleGenerate}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 border-[#F5EFE6] bg-[#F3C969] px-5 py-2 text-xs font-extrabold text-[#141413] shadow-[3px_3px_0_0_#F5EFE6] disabled:opacity-50 cursor-pointer"
        >
          {isGenerating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Đang biên soạn bài nghe...
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              Tạo bài mới (2 credit)
            </>
          )}
        </button>
      </div>

      {/* Cached scripts picker */}
      {cachedScripts.length > 0 && (
        <div className="border-t border-[#3A3832] pt-3 space-y-2">
          <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#A7D7A9]">
            <History className="h-3.5 w-3.5" />
            Bài AI đã tạo gần đây (Luyện lại 0 credit)
          </p>
          <div className="flex flex-wrap gap-2">
            {cachedScripts.map((sc) => {
              const isSelected = sc.id === activeScriptId;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => onSelectScript(sc)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border-2 px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                    isSelected
                      ? "border-[#F5EFE6] bg-[#A7D7A9] text-[#141413]"
                      : "border-[#3A3832] bg-[#1D1C19] text-[#F5EFE6] hover:border-[#F5EFE6]"
                  }`}
                >
                  {isSelected && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                  <span className="max-w-[220px] truncate">{sc.title}</span>
                  <span className="rounded bg-black/20 px-1.5 py-0.5 text-[10px] font-extrabold">
                    {sc.level} • {sc.items.length} câu
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
