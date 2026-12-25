import { NextRequest, NextResponse } from "next/server";
import { evaluateVocabSentenceWithAI } from "@/lib/geminiAgent";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      word,
      meaning = "",
      userSentence,
      targetLanguage = "English",
      apiKey,
      masterApiKey,
      model,
    } = body;

    if (!word || !String(word).trim() || !userSentence || !String(userSentence).trim()) {
      return NextResponse.json(
        { error: "Vui lòng nhập câu đặt với từ vựng trước khi chấm điểm." },
        { status: 400 }
      );
    }

    const evaluation = await evaluateVocabSentenceWithAI({
      word: String(word).trim(),
      meaning: String(meaning).trim(),
      userSentence: String(userSentence).trim(),
      targetLanguage: String(targetLanguage || "English"),
      apiKey,
      masterApiKey,
      model,
    });

    return NextResponse.json({ evaluation });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Lỗi khi AI chấm câu đặt từ vựng.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
