import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateDictationInput,
  extractPracticeSentencesFromChapter,
  extractPracticeSentencesFromFlashcards,
  buildContextClozePrompt,
} from "../src/lib/practiceUtils.ts";

test("evaluateDictationInput handles English punctuation, case, wrong, missing, extra words", () => {
  const exact = evaluateDictationInput("Don't stop believing!", "don't stop believing");
  assert.equal(exact.accuracy, 100);
  assert.equal(exact.correctCount, 3);
  assert.equal(exact.totalExpected, 3);

  const partial = evaluateDictationInput("She reads books every day.", "She read books day");
  assert.equal(
    partial.tokens.some((t) => t.status === "wrong" && t.expected === "reads"),
    true
  );
  assert.equal(
    partial.tokens.some((t) => t.status === "missing" && t.expected === "every"),
    true
  );
  assert.ok(partial.accuracy > 0 && partial.accuracy < 100);
});

test("evaluateDictationInput handles empty input safely", () => {
  const empty = evaluateDictationInput("Hello world", "   ");
  assert.equal(empty.accuracy, 0);
  assert.equal(empty.tokens.length, 2);
  assert.equal(empty.tokens.every((t) => t.status === "missing"), true);
});

test("evaluateDictationInput diffs CJK (Chinese/Japanese) character-by-character ignoring punctuation", () => {
  const zh = evaluateDictationInput("今天天气很好！", "今天天气不错");
  assert.equal(zh.isCjk, true);
  assert.equal(zh.correctCount, 4);
  assert.equal(zh.totalExpected, 6);
  assert.equal(zh.accuracy, 67);
});

test("extractPracticeSentencesFromChapter handles null/un-generated chapter and deduplicates", () => {
  assert.deepEqual(extractPracticeSentencesFromChapter(null), []);
  const res = extractPracticeSentencesFromChapter({
    id: "ch1",
    courseId: "c1",
    index: 1,
    title: "Ch 1",
    summary: "",
    rawText: "",
    isGenerated: true,
    completedClozeIds: [],
    completedQuizIds: [],
    completedTranslationIds: [],
    lesson: {
      chapterTitle: "Ch 1",
      overview: { summary: "", keyThemes: [], learningObjectives: [] },
      contentAnalysis: [],
      grammarPoints: [],
      vocabulary: [
        {
          id: "v1",
          word: "resilient",
          ipa: "/rɪˈzɪljənt/",
          partOfSpeech: "adj",
          cefrLevel: "B2",
          vietnameseMeaning: "kiên cường",
          explanationInContext: "",
          quoteFromBook: "Teams remain resilient under pressure.",
          quoteTranslation: "Các đội ngũ vẫn kiên cường dưới áp lực.",
          collocations: [],
          synonyms: [],
        },
      ],
      clozeExercises: [],
      quizExercises: [],
      translationExercises: [
        {
          id: "t1",
          originalSentence: "Teams remain resilient under pressure.",
          direction: "EN_TO_VI",
          contextHint: "",
          targetGrammarOrVocab: [],
          referenceTranslation: "Các đội ngũ vẫn kiên cường dưới áp lực.",
        },
      ],
      generatedAt: new Date().toISOString(),
    },
  });
  assert.equal(res.length, 1);
  assert.equal(res[0].source, "chapter");
});

test("extractPracticeSentencesFromFlashcards prioritizes starred cards", () => {
  const res = extractPracticeSentencesFromFlashcards(
    [
      {
        id: "f1",
        courseId: "c1",
        chapterId: "ch1",
        word: "alpha",
        ipa: "",
        partOfSpeech: "n",
        cefrLevel: "B1",
        vietnameseMeaning: "a",
        explanationInContext: "",
        quoteFromBook: "Alpha comes first in the sequence.",
        quoteTranslation: "Alpha đứng đầu chuỗi.",
        collocations: [],
        interval: 1,
        repetition: 0,
        efactor: 2.5,
        nextReviewDate: "",
      },
      {
        id: "f2",
        courseId: "c1",
        chapterId: "ch1",
        word: "beta",
        ipa: "",
        partOfSpeech: "n",
        cefrLevel: "B1",
        vietnameseMeaning: "b",
        explanationInContext: "",
        quoteFromBook: "Beta follows right after alpha.",
        quoteTranslation: "Beta theo ngay sau alpha.",
        collocations: [],
        interval: 1,
        repetition: 0,
        efactor: 2.5,
        nextReviewDate: "",
      },
    ],
    ["beta"]
  );
  assert.equal(res.length, 2);
  assert.equal(res[0].focusWord, "beta");
});

test("buildContextClozePrompt masks target word case-insensitively and returns null if absent", () => {
  const ok = buildContextClozePrompt("He showed great Resilience today.", "resilience");
  assert.ok(ok);
  assert.equal(ok.maskedSentence, "He showed great _____ today.");
  assert.equal(ok.matchedForm, "Resilience");
  assert.equal(buildContextClozePrompt("Unrelated sentence here.", "resilience"), null);
});
