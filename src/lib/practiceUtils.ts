import type {
  ChapterUnit,
  DictationEvaluationResult,
  DictationTokenDiff,
  FlashcardSRS,
  PracticeScriptBundle,
  PracticeSentenceItem,
} from "../types/course";

const AI_SCRIPTS_STORAGE_KEY = "bookmind_ai_practice_scripts_v1";
const MAX_CACHED_AI_SCRIPTS = 10;

const CJK_REGEX = /[\u3040-\u30ff\u4e00-\u9fff]/;

function normalizeSentenceKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeTokenForCompare(token: string): string {
  return token
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
    .trim();
}

function tokenizeForDictation(
  text: string,
  isCjk: boolean
): { raw: string; norm: string }[] {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];

  if (isCjk) {
    const chars: { raw: string; norm: string }[] = [];
    for (const ch of Array.from(cleaned)) {
      // Skip whitespace and CJK/Latin punctuation
      if (/^[\s.,!?;:"'()\[\]{}«»—–\-…·、。！？；：“”‘’（）【】《》「」『』]$/.test(ch)) {
        continue;
      }
      chars.push({ raw: ch, norm: ch.toLowerCase() });
    }
    return chars;
  }

  return cleaned
    .split(/\s+/)
    .map((raw) => {
      const stripped = raw.replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, "");
      const norm = normalizeTokenForCompare(stripped);
      return { raw: stripped || raw, norm };
    })
    .filter((item) => item.norm.length > 0);
}

/**
 * Evaluate dictation or shadowing transcript against expected text using LCS alignment.
 * Supports English/Korean (word-level) and Chinese/Japanese (character-level), 0 AI credits.
 */
export function evaluateDictationInput(
  expected: string,
  userInput: string
): DictationEvaluationResult {
  const isCjk = CJK_REGEX.test(expected);
  const expTokens = tokenizeForDictation(expected, isCjk);
  const actTokens = tokenizeForDictation(userInput, isCjk);

  const n = expTokens.length;
  const m = actTokens.length;

  if (n === 0) {
    return {
      accuracy: 100,
      correctCount: 0,
      totalExpected: 0,
      tokens: [],
      isCjk,
    };
  }

  if (m === 0) {
    return {
      accuracy: 0,
      correctCount: 0,
      totalExpected: n,
      tokens: expTokens.map((t) => ({ status: "missing", expected: t.raw })),
      isCjk,
    };
  }

  // Build LCS DP table
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0)
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (expTokens[i].norm === actTokens[j].norm) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  // Backtrack into raw operations, then merge adjacent missing+extra pairs into "wrong"
  const rawDiffs: DictationTokenDiff[] = [];
  let i = 0;
  let j = 0;
  let correctCount = 0;

  while (i < n || j < m) {
    if (i < n && j < m && expTokens[i].norm === actTokens[j].norm) {
      rawDiffs.push({
        status: "correct",
        expected: expTokens[i].raw,
        actual: actTokens[j].raw,
      });
      correctCount++;
      i++;
      j++;
    } else if (i < n && (j === m || dp[i + 1][j] >= dp[i][j + 1])) {
      rawDiffs.push({
        status: "missing",
        expected: expTokens[i].raw,
      });
      i++;
    } else if (j < m) {
      rawDiffs.push({
        status: "extra",
        actual: actTokens[j].raw,
      });
      j++;
    }
  }

  // Pair up adjacent missing + extra (or extra + missing) as "wrong" (substitution)
  const tokens: DictationTokenDiff[] = [];
  for (let k = 0; k < rawDiffs.length; k++) {
    const curr = rawDiffs[k];
    const next = rawDiffs[k + 1];
    if (curr.status === "missing" && next?.status === "extra") {
      tokens.push({
        status: "wrong",
        expected: curr.expected,
        actual: next.actual,
      });
      k++;
    } else if (curr.status === "extra" && next?.status === "missing") {
      tokens.push({
        status: "wrong",
        expected: next.expected,
        actual: curr.actual,
      });
      k++;
    } else {
      tokens.push(curr);
    }
  }

  const accuracy = Math.round((correctCount / n) * 100);

  return {
    accuracy,
    correctCount,
    totalExpected: n,
    tokens,
    isCjk,
  };
}

function isReasonableSentenceLength(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (CJK_REGEX.test(trimmed)) {
    return trimmed.length >= 6 && trimmed.length <= 60;
  }
  const wordCount = trimmed.split(/\s+/).length;
  return wordCount >= 4 && wordCount <= 32;
}

/**
 * Extract clean, deduplicated practice sentences from a generated ChapterUnit (0 AI credits).
 */
export function extractPracticeSentencesFromChapter(
  chapter: ChapterUnit | null | undefined,
  maxItems = 12
): PracticeSentenceItem[] {
  if (!chapter?.lesson) return [];

  const lesson = chapter.lesson;
  const seen = new Set<string>();
  const items: PracticeSentenceItem[] = [];

  const tryPush = (item: Omit<PracticeSentenceItem, "id" | "source">) => {
    if (items.length >= maxItems) return;
    const text = (item.text || "").replace(/\s+/g, " ").trim();
    if (!isReasonableSentenceLength(text)) return;
    const key = normalizeSentenceKey(text);
    if (!key || seen.has(key)) return;
    seen.add(key);
    items.push({
      id: `ch_${chapter.id}_${items.length + 1}`,
      text,
      translation: (item.translation || "").trim(),
      ipaOrPhonetic: item.ipaOrPhonetic,
      focusWord: item.focusWord,
      source: "chapter",
    });
  };

  // Priority 1: Translation exercises (original language -> Vietnamese)
  for (const ex of lesson.translationExercises || []) {
    if (ex.direction === "EN_TO_VI" || !ex.direction) {
      tryPush({
        text: ex.originalSentence,
        translation: ex.referenceTranslation,
        focusWord: ex.targetGrammarOrVocab?.[0],
      });
    } else if (ex.direction === "VI_TO_EN" && ex.referenceTranslation) {
      tryPush({
        text: ex.referenceTranslation,
        translation: ex.originalSentence,
        focusWord: ex.targetGrammarOrVocab?.[0],
      });
    }
  }

  // Priority 2: Vocabulary quotes from book
  for (const vocab of lesson.vocabulary || []) {
    if (vocab.quoteFromBook) {
      tryPush({
        text: vocab.quoteFromBook,
        translation: vocab.quoteTranslation || vocab.vietnameseMeaning,
        ipaOrPhonetic: vocab.ipa,
        focusWord: vocab.word,
      });
    }
  }

  // Priority 3: Split contentAnalysis excerpts into manageable sentences
  for (const sec of lesson.contentAnalysis || []) {
    const rawExcerpt = (sec.originalExcerpt || "").trim();
    if (!rawExcerpt) continue;
    const splitSentences = rawExcerpt
      .split(/(?<=[.!?。！？])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const sentence of splitSentences) {
      tryPush({
        text: sentence,
        translation: sec.vietnameseTranslation || "",
      });
    }
  }

  return items;
}

/**
 * Extract practice sentences from Flashcards, prioritizing starred words (0 AI credits).
 */
export function extractPracticeSentencesFromFlashcards(
  cards: FlashcardSRS[],
  starredKeys: string[] = [],
  maxItems = 15
): PracticeSentenceItem[] {
  if (!Array.isArray(cards) || cards.length === 0) return [];

  const starSet = new Set(starredKeys.map((k) => k.trim().toLowerCase()));
  const sorted = [...cards].sort((a, b) => {
    const aStar = starSet.has(a.word.trim().toLowerCase()) ? 1 : 0;
    const bStar = starSet.has(b.word.trim().toLowerCase()) ? 1 : 0;
    return bStar - aStar;
  });

  const seen = new Set<string>();
  const items: PracticeSentenceItem[] = [];

  for (const card of sorted) {
    if (items.length >= maxItems) break;
    const text = (card.quoteFromBook || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const key = normalizeSentenceKey(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    items.push({
      id: `vocab_${card.id}`,
      text,
      translation: card.quoteTranslation || card.vietnameseMeaning,
      ipaOrPhonetic: card.ipa,
      focusWord: card.word,
      source: "vocab",
    });
  }

  return items;
}

/**
 * Mask a target word inside its context quote for Context Cloze mode (case-insensitive).
 */
export function buildContextClozePrompt(
  quote: string,
  targetWord: string
): { maskedSentence: string; matchedForm: string } | null {
  const cleanQuote = (quote || "").trim();
  const cleanWord = (targetWord || "").trim();
  if (!cleanQuote || !cleanWord) return null;

  const escaped = cleanWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Match exact word or simple English inflections (s, es, ed, ing) when Latin
  const isCjk = CJK_REGEX.test(cleanWord);
  const pattern = isCjk
    ? new RegExp(escaped, "i")
    : new RegExp(`\\b${escaped}(?:s|es|ed|d|ing)?\\b`, "i");

  const match = cleanQuote.match(pattern);
  if (!match || match.index === undefined) return null;

  const matchedForm = match[0];
  const maskedSentence =
    cleanQuote.slice(0, match.index) +
    "_____" +
    cleanQuote.slice(match.index + matchedForm.length);

  return { maskedSentence, matchedForm };
}

/**
 * Load cached AI-generated practice scripts from localStorage.
 */
export function loadCachedAiScripts(): PracticeScriptBundle[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(AI_SCRIPTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Save a newly generated AI practice script to localStorage (keeps latest 10).
 */
export function saveCachedAiScript(
  bundle: PracticeScriptBundle
): PracticeScriptBundle[] {
  const existing = loadCachedAiScripts().filter((s) => s.id !== bundle.id);
  const updated = [bundle, ...existing].slice(0, MAX_CACHED_AI_SCRIPTS);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        AI_SCRIPTS_STORAGE_KEY,
        JSON.stringify(updated)
      );
    } catch {
      // ignore quota errors
    }
  }
  return updated;
}
