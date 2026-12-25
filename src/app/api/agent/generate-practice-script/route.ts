import { NextRequest, NextResponse } from "next/server";
import { generatePracticeScriptWithAI } from "@/lib/geminiAgent";
import type { CEFRLevel, SupportedStudyLanguage } from "@/types/course";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      topic,
      level = "B1",
      language = "English",
      mode = "dialogue",
      sentenceCount = 7,
      apiKey,
      masterApiKey,
      model,
    } = body;

    if (!topic || !String(topic).trim()) {
      return NextResponse.json(
        { error: "Vui lòng nhập chủ đề để AI tạo bài luyện nghe - nói." },
        { status: 400 }
      );
    }

    const script = await generatePracticeScriptWithAI({
      topic: String(topic).trim(),
      level: level as CEFRLevel,
      language: language as SupportedStudyLanguage,
      mode: mode === "monologue" ? "monologue" : "dialogue",
      sentenceCount: Number(sentenceCount) || 7,
      apiKey,
      masterApiKey,
      model,
    });

    return NextResponse.json({ script });
  } catch (err: unknown) {
    const message =
      err instanceof Error
        ? err.message
        : "Lỗi khi AI tạo bài luyện nghe - nói.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
