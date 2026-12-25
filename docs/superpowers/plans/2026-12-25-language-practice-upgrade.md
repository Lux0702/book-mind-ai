# Language Practice Upgrade (Active Recall Vocab + Dictation + Shadowing) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade BookMind AI's `/srs` practice area with a 4-mode Active Recall `FlashcardArena`, a 3-source `DictationStudio`, and a 3-source `ShadowingStudio` (with iOS Safari 0-credit fallback and optional 5-credit AI phoneme analysis), all synced with `StudyStreak` / `LearningActivity` on Supabase.

**Architecture:** Extract pure, client-side sentence extraction and LCS word/character diffing into `src/lib/practiceUtils.ts` so Typing Recall, Context Cloze, Dictation, and Shadowing Tier 1 run at **0 AI credits** across English, Chinese, Japanese, and Korean. Add two lightweight AI routes (`/api/agent/generate-practice-script` and `/api/agent/evaluate-sentence`) powered by the existing 4-provider router (`getClient` in `src/lib/geminiAgent.ts`) and `fetchAiAgent` (`src/lib/quotaManager.ts`), and wire all four practice modes into `/srs` via URL query params.

**Tech Stack:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v3.4, Node.js 24 native test runner (`node --test`), Cloud Neural TTS (`/api/tts` + `src/lib/tts.ts`), Supabase dual-storage (`recordLearningActivity` + `syncAttendanceWithSupabase`).

**Spec:** [2026-12-25-language-practice-upgrade-design.md](file:///d:/ImproveSkills/book-mind-ai/docs/superpowers/specs/2026-12-25-language-practice-upgrade-design.md)

## Global Constraints

- Follow `/srs` Editorial Warm Obsidian styling (`#141413`, `#1D1C19`, `#F5EFE6` border, accents `#F3C969`, `#C8B6FF`, `#A7D7A9`); zero neon "AI Slop" gradients.
- Mobile-first responsive layout: interactive buttons >= `44x44px`, zero horizontal overflow (`overflow-x-hidden`), `MediaRecorder` checks `isTypeSupported` for `audio/mp4` (iOS Safari) and `audio/webm` (Android/Desktop).
- All client AI calls MUST go through `fetchAiAgent()` (`src/lib/quotaManager.ts`). Keep `/api/agent/evaluate-pronunciation` priced at **5 credits** (do not alter existing pricing).
- Core drills (Typing Recall, Context Cloze, Dictation, Shadowing Tier 1) MUST cost **0 AI credits**.
- Do not break existing `ExamArena`, `FlashcardArena` SM-2 scheduling, `AudioSpeakButton`, `PronunciationModal`, or Supabase sync.

## Review Focus

- **Un-generated or empty chapter**: When a user selects a chapter with `lesson === null` or no courses at all, Dictation/Shadowing must never crash and must gracefully prompt switching to Vocab or AI Script source.
- **CJK languages without spaces (Chinese / Japanese)**: `evaluateDictationInput` must diff character-by-character (ignoring CJK punctuation `。！？，、`) rather than treating the whole sentence as 1 space-delimited word.
- **Contractions, case & punctuation in English**: `"Don't stop!"` vs `"don't stop"` or `"dont stop"` must normalize punctuation cleanly so users aren't unfairly penalized for trailing periods or capitalization.
- **Context Cloze with < 4 flashcards or inflected word**: If `card.word` isn't found verbatim in `quoteFromBook` or the deck has < 4 cards, Context Cloze must degrade cleanly to typing mode or fallback card notice rather than showing broken blanks or duplicate options.
- **iOS Safari / Firefox without `SpeechRecognition`**: `ShadowingStudio` must detect unsupported/conflicting `SpeechRecognition` and automatically present 0-credit own-voice playback comparison + manual `Đạt / Cần luyện thêm` self-rating.

---

## File Structure

- **Modify**: `src/types/course.ts` — Add `"dictation_practice" | "shadowing_practice"` to `LearningActivity["type"]` and add practice interfaces (`PracticeSentenceItem`, `PracticeScriptBundle`, `DictationTokenDiff`, `DictationEvaluationResult`, `SentenceEvaluationResult`).
- **Modify**: `src/lib/tts.ts` — Add `speakSmartWithCallback(text, options)` supporting explicit playback `rate` and reliable `onEnd`/`onError` callbacks.
- **Create**: `src/lib/practiceUtils.ts` — Sentence extractors (chapter & flashcards), LCS word/CJK diff engine, Context Cloze builder, and `localStorage` cache helpers for AI practice scripts.
- **Create**: `tests/practiceUtils.test.ts` — Unit tests pinning all `practiceUtils.ts` behaviors and Review Focus edge cases.
- **Modify**: `src/lib/geminiAgent.ts` — Add `generatePracticeScriptWithAI` and `evaluateVocabSentenceWithAI`.
- **Create**: `src/app/api/agent/generate-practice-script/route.ts` — Server route for AI dialogue/monologue script generation.
- **Create**: `src/app/api/agent/evaluate-sentence/route.ts` — Server route for AI vocabulary sentence evaluation.
- **Modify**: `src/lib/quotaManager.ts` — Register credit pricing for `/api/agent/generate-practice-script` (2 credits) and `/api/agent/evaluate-sentence` (1 credit).
- **Modify**: `src/components/FlashcardArena.tsx` — Add 4-mode Active Recall switcher (`flip`, `typing`, `cloze`, `sentence_ai`) integrated with SM-2.
- **Create**: `src/components/practice/AiScriptGeneratorPanel.tsx` — Reusable panel for generating and selecting cached AI practice scripts.
- **Create**: `src/components/DictationStudio.tsx` — 3-source Dictation practice studio with speed control, shortcuts, hints, word diff, and streak logging.
- **Create**: `src/components/ShadowingStudio.tsx` — 3-source Shadowing practice studio with visibility modes, Auto-Shadow, iOS Safari 0-credit fallback, optional 5-credit AI phoneme analysis, and streak logging.
- **Modify**: `src/app/(app)/srs/page.tsx` — Expand mode selector to 4 modes (`exam`, `flashcards`, `dictation`, `shadowing`) and allow Dictation/Shadowing even with 0 courses.
- **Modify**: `src/components/AttendanceDashboard.tsx` — Display badges/icons for `"dictation_practice"` and `"shadowing_practice"` in the activity log.

---

### Task 1: Core Types, TTS Callback Helper & Practice Utilities (TDD)

**Files:**
- Modify: `src/types/course.ts:235-245` (and append practice interfaces at end of file)
- Modify: `src/lib/tts.ts:255-325`
- Create: `src/lib/practiceUtils.ts`
- Test: `tests/practiceUtils.test.ts`

**Interfaces:**
- Produces (`src/types/course.ts`):
  - `LearningActivity["type"]` includes `"dictation_practice" | "shadowing_practice"`
  - `PracticeSentenceItem`, `PracticeScriptBundle`, `DictationTokenDiff`, `DictationEvaluationResult`, `SentenceEvaluationResult`
- Produces (`src/lib/tts.ts`):
  - `speakSmartWithCallback(text: string, options?: { lang?: string; rate?: number; onEnd?: () => void; onError?: () => void }): void`
- Produces (`src/lib/practiceUtils.ts`):
  - `extractPracticeSentencesFromChapter(chapter: ChapterUnit | null | undefined, maxItems?: number): PracticeSentenceItem[]`
  - `extractPracticeSentencesFromFlashcards(cards: FlashcardSRS[], starredKeys?: string[], maxItems?: number): PracticeSentenceItem[]`
  - `evaluateDictationInput(expected: string, userInput: string): DictationEvaluationResult`
  - `buildContextClozePrompt(quote: string, targetWord: string): { maskedSentence: string; matchedForm: string } | null`
  - `loadCachedAiScripts(): PracticeScriptBundle[]`
  - `saveCachedAiScript(bundle: PracticeScriptBundle): PracticeScriptBundle[]`

- [ ] **Step 1: Add practice types to `src/types/course.ts`**

Add `"dictation_practice" | "shadowing_practice"` to `LearningActivity["type"]` and append `PracticeSentenceItem`, `PracticeScriptBundle`, `DictationTokenStatus` (`"correct" | "wrong" | "missing" | "extra"`), `DictationTokenDiff`, `DictationEvaluationResult`, and `SentenceEvaluationResult`.

- [ ] **Step 2: Write failing unit tests in `tests/practiceUtils.test.ts`**

```ts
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

  const partial = evaluateDictationInput("She reads books every day.", "She read books day");
  assert.equal(partial.tokens.some((t) => t.status === "wrong" && t.expected === "reads"), true);
  assert.equal(partial.tokens.some((t) => t.status === "missing" && t.expected === "every"), true);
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

test("buildContextClozePrompt masks target word case-insensitively and returns null if absent", () => {
  const ok = buildContextClozePrompt("He showed great Resilience today.", "resilience");
  assert.ok(ok);
  assert.equal(ok.maskedSentence, "He showed great _____ today.");
  assert.equal(ok.matchedForm, "Resilience");
  assert.equal(buildContextClozePrompt("Unrelated sentence here.", "resilience"), null);
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `node --test tests/practiceUtils.test.ts`
Expected: FAIL with module not found (`src/lib/practiceUtils.ts`).

- [ ] **Step 4: Implement `src/lib/practiceUtils.ts` and `speakSmartWithCallback` in `src/lib/tts.ts`**

- In `src/lib/practiceUtils.ts`: implement all 6 exported functions using LCS alignment for `evaluateDictationInput` (detect CJK via `/[\u3040-\u30ff\u4e00-\u9fff]/` to split by characters; otherwise split by whitespace after stripping surrounding punctuation while keeping internal apostrophes like `don't`). Cache key: `bookmind_ai_practice_scripts_v1` (max 10 items).
- In `src/lib/tts.ts`: add `speakSmartWithCallback(text, options)` that sets `audio.playbackRate = options?.rate ?? preferredPlaybackRate` (and `utterance.rate` in fallback) and invokes `options?.onEnd?.()` on completion when `sessionId === currentPlaySessionId`.

- [ ] **Step 5: Run tests and TypeScript check**

Run: `node --test tests/practiceUtils.test.ts; npx tsc --noEmit`
Expected: All 5 tests PASS and `tsc` exits with code 0.

---

### Task 2: AI Endpoints & Credit Configuration (`generate-practice-script` & `evaluate-sentence`)

**Files:**
- Modify: `src/lib/geminiAgent.ts` (append 2 exported AI functions at end of file)
- Create: `src/app/api/agent/generate-practice-script/route.ts`
- Create: `src/app/api/agent/evaluate-sentence/route.ts`
- Modify: `src/lib/quotaManager.ts:125-137`

**Interfaces:**
- Consumes: `getClient` in `src/lib/geminiAgent.ts`, `PracticeScriptBundle`, `SentenceEvaluationResult`, `CEFRLevel`, `SupportedStudyLanguage`.
- Produces:
  - `POST /api/agent/generate-practice-script` -> `{ script: PracticeScriptBundle }` (2 AI credits)
  - `POST /api/agent/evaluate-sentence` -> `{ evaluation: SentenceEvaluationResult }` (1 AI credit)

- [ ] **Step 1: Add `generatePracticeScriptWithAI` and `evaluateVocabSentenceWithAI` in `src/lib/geminiAgent.ts`**

Use `getClient(params.apiKey, params.masterApiKey)` with `responseMimeType: "application/json"` and strict `responseSchema`:
- `generatePracticeScriptWithAI`: generates 6–8 natural sentences (`text`, `translation`, `ipaOrPhonetic`, `speaker`, `focusWord`) tailored to `topic`, `level` (A1–C2), `language` (English/Chinese/Japanese/Korean), and `mode` (`dialogue` | `monologue`), returning a `PracticeScriptBundle`.
- `evaluateVocabSentenceWithAI`: evaluates `userSentence` for target `word` + `meaning` + `targetLanguage`, returning `SentenceEvaluationResult` (`score`, `isWordUsedCorrectly`, `grammarFeedback`, `naturalSuggestion`, `vietnameseExplanation`).

- [ ] **Step 2: Create both Next.js App Router API routes**

- `src/app/api/agent/generate-practice-script/route.ts`: validates non-empty `topic`, calls `generatePracticeScriptWithAI`, returns `{ script }`.
- `src/app/api/agent/evaluate-sentence/route.ts`: validates non-empty `word` and `userSentence`, calls `evaluateVocabSentenceWithAI`, returns `{ evaluation }`.

- [ ] **Step 3: Register credit pricing in `src/lib/quotaManager.ts`**

Add entries to `AI_TASK_CREDITS`:
- `"/api/agent/generate-practice-script"`: `credits: 2`, `costTier: "Trung bình"`
- `"/api/agent/evaluate-sentence"`: `credits: 1`, `costTier: "Thấp"`

- [ ] **Step 4: Verify TypeScript compilation**

Run: `npx tsc --noEmit`
Expected: Exits with code 0.

---

### Task 3: Upgrade `FlashcardArena` to 4-Mode Active Recall Arena

**Files:**
- Modify: `src/components/FlashcardArena.tsx`

**Interfaces:**
- Consumes: `buildContextClozePrompt` (`src/lib/practiceUtils.ts`), `fetchAiAgent` (`src/lib/quotaManager.ts`), `SentenceEvaluationResult` (`src/types/course.ts`), `speakSmart` (`src/lib/tts.ts`), existing SM-2 `handleRate(quality)` inside `FlashcardArena`.
- Produces: Enhanced `FlashcardArena` with mode state `"flip" | "typing" | "cloze" | "sentence_ai"`.

- [ ] **Step 1: Add 4-mode switcher bar above the flashcard**

Add 4 tactile buttons (`min-h-[44px]`): `1. Lật thẻ`, `2. Nghe & Gõ`, `3. Điền câu gốc`, `4. Đặt câu AI`. Reset per-card input/check states whenever `currentIndex` or `studyMode` changes.

- [ ] **Step 2: Implement `typing` (Nghe & Gõ chính tả) mode — 0 credit**

- Auto-play word pronunciation on card load (toggleable), display `vietnameseMeaning` + `partOfSpeech` + optional IPA toggle.
- Text input + `"Gợi ý 1 chữ"` button (reveals prefix progressively) + `Enter` to check.
- Compare normalized input against `currentCard.word`: highlight correct/incorrect, show full word + quote, and display SM-2 rating bar with recommended highlight (`4/5` if exact without hints; `1/3` otherwise).

- [ ] **Step 3: Implement `cloze` (Điền câu gốc) mode — 0 credit**

- Call `buildContextClozePrompt(currentCard.quoteFromBook, currentCard.word)`.
- If matched and deck has >= 4 unique words, build 4 shuffled options (1 correct + 3 distractors from other cards); if deck < 4 cards or word not verbatim in quote, cleanly fall back to a typing input with `quoteTranslation` hint so it never shows broken blanks.
- On answer selection, reveal full sentence + audio + SM-2 rating buttons.

- [ ] **Step 4: Implement `sentence_ai` (Đặt câu cùng AI) mode — 1 credit**

- Textarea prompting user to write a sentence using `currentCard.word`.
- Submit calls `fetchAiAgent("/api/agent/evaluate-sentence", { word, meaning, userSentence, targetLanguage })`.
- Render `score`, `isWordUsedCorrectly` badge, `grammarFeedback`, `naturalSuggestion` (with `AudioSpeakButton`), `vietnameseExplanation`, and SM-2 rating buttons.

- [ ] **Step 5: Verify TypeScript compilation**

Run: `npx tsc --noEmit`
Expected: Exits with code 0.

---

### Task 4: Build `AiScriptGeneratorPanel` & `DictationStudio`

**Files:**
- Create: `src/components/practice/AiScriptGeneratorPanel.tsx`
- Create: `src/components/DictationStudio.tsx`

**Interfaces:**
- Consumes: `extractPracticeSentencesFromChapter`, `extractPracticeSentencesFromFlashcards`, `evaluateDictationInput`, `loadCachedAiScripts`, `saveCachedAiScript` (`src/lib/practiceUtils.ts`); `speakSmartWithCallback`, `stopAllSpeech` (`src/lib/tts.ts`); `fetchAiAgent` (`src/lib/quotaManager.ts`); `recordLearningActivity`, `syncAttendanceWithSupabase` (`src/lib/storage.ts`).
- Produces:
  - `AiScriptGeneratorPanel({ defaultLanguage, onSelectScript, activeScriptId })`
  - `DictationStudio({ course, chapter, flashcards, starredKeys })`

- [ ] **Step 1: Create `src/components/practice/AiScriptGeneratorPanel.tsx`**

Compact Warm Obsidian card allowing users to pick `topic` (with quick suggestion chips like *"Giao tiếp hằng ngày"*, *"Phỏng vấn xin việc"*, *"Du lịch & Khách sạn"*, *"IELTS Speaking"*), `level` (`A1–C2`), `language` (`English/Chinese/Japanese/Korean`), and `mode` (`dialogue` | `monologue`), call `fetchAiAgent("/api/agent/generate-practice-script", ...)`, save to `saveCachedAiScript`, and switch between up to 10 cached scripts without spending credits again.

- [ ] **Step 2: Create `src/components/DictationStudio.tsx`**

Implement:
- Source selector tabs: `Chương sách (N câu)` | `Từ vựng (N câu)` | `AI Tạo bài nghe`. Auto-selects the first non-empty source (or opens `AiScriptGeneratorPanel` if no chapter/vocab sentences exist).
- Playback speed pills: `0.75x`, `0.9x`, `1.0x`, `1.15x`.
- Active sentence player using `speakSmartWithCallback`, keyboard shortcuts (`Tab` to replay audio, `Enter` to check answer, `Ctrl+Enter` for next sentence).
- Input textarea + helper buttons: `Gợi ý 1 từ` (fills next missing word), `Xem dịch Việt` toggle, `Hiện đáp án`.
- Visual Word/Char Diff panel rendering `evaluateDictationInput` tokens (green = `correct`, red strikethrough + expected = `wrong`, amber dashed pill = `missing`, muted = `extra`).
- Session summary card (average accuracy %, total sentences completed) that logs `recordLearningActivity({ type: "dictation_practice", ... })` and triggers `syncAttendanceWithSupabase()`.

- [ ] **Step 3: Verify TypeScript compilation**

Run: `npx tsc --noEmit`
Expected: Exits with code 0.

---

### Task 5: Build `ShadowingStudio` (with iOS Safari 0-Credit Fallback & Optional 5-Credit AI Check)

**Files:**
- Create: `src/components/ShadowingStudio.tsx`

**Interfaces:**
- Consumes: `AiScriptGeneratorPanel`, `extractPracticeSentencesFromChapter`, `extractPracticeSentencesFromFlashcards`, `evaluateDictationInput`, `speakSmartWithCallback`, `stopAllSpeech`, `detectTextLang`, `extractCleanSpeechTranscript`, `fetchAiAgent` (`/api/agent/evaluate-pronunciation`), `recordLearningActivity`, `syncAttendanceWithSupabase`.
- Produces: `ShadowingStudio({ course, chapter, flashcards, starredKeys })`.

- [ ] **Step 1: Create `src/components/ShadowingStudio.tsx` with 3-source selector, speed & visibility controls**

- Source tabs (`Chương sách`, `Từ vựng`, `AI Tạo bài hội thoại`) + speed pills (`0.8x`, `0.9x`, `1.0x`, `1.15x`).
- 3 text visibility modes: `Đầy đủ` (text + phonetic + translation), `Chỉ chữ gốc` (hide translation), `Thử thách (Mù chữ)` (blurred/hidden until after recording).
- `Auto-Shadow` toggle: when enabled, `speakSmartWithCallback`'s `onEnd` triggers a brief 500ms visual countdown and automatically starts recording.

- [ ] **Step 2: Implement dual-platform recording & 2-tier evaluation**

- Detect `isSpeechRecognitionSupported` (disable parallel `SpeechRecognition` on iOS Safari where it conflicts with `MediaRecorder`).
- Start `MediaRecorder` using first supported mimeType (`audio/mp4` on iOS Safari, `audio/webm;codecs=opus` or `audio/webm` elsewhere), store recorded Blob URL so user can replay their own voice side-by-side with the model voice.
- **Tier 1 (0 credit)**:
  - On supported browsers: run `evaluateDictationInput(currentItem.text, cleanTranscript)` for instant word-level match % and colored tokens.
  - On iOS Safari / Firefox fallback: display side-by-side `"Nghe mẫu"` vs `"Nghe giọng mình"` buttons + 0-credit self-rating buttons (`Đạt — Tự tin` = 90%, `Cần luyện thêm` = 60%) to record progress smoothly.
- **Tier 2 (Optional — 5 credits)**:
  - Button `"AI Phân Tích Âm Vị (5 credit)"` sends recorded `audioBase64` + `audioMimeType` + `targetText` to `fetchAiAgent("/api/agent/evaluate-pronunciation", ...)` and renders `PronunciationEvaluation` (overall score, fluency, mispronounced words & mouth tips).
- Cleanup `URL.createObjectURL`, `MediaStream` tracks, `SpeechRecognition`, and `stopAllSpeech()` on unmount/sentence switch.
- On session completion (>= 1 practiced sentence), log `recordLearningActivity({ type: "shadowing_practice", ... })` and call `syncAttendanceWithSupabase()`.

- [ ] **Step 3: Verify TypeScript compilation**

Run: `npx tsc --noEmit`
Expected: Exits with code 0.

---

### Task 6: Integrate into `/srs` Page, AttendanceDashboard & Final Verification

**Files:**
- Modify: `src/app/(app)/srs/page.tsx`
- Modify: `src/components/AttendanceDashboard.tsx:505-535`

**Interfaces:**
- Consumes: `DictationStudio`, `ShadowingStudio`, `FlashcardArena`, `ExamArena`, `getStarredVocabIds`.
- Produces: Unified 4-mode `/srs` workspace (`exam`, `flashcards`, `dictation`, `shadowing`) + updated activity log rendering.

- [ ] **Step 1: Update `src/app/(app)/srs/page.tsx`**

- Expand `reviewSubTab` type to `"exam" | "flashcards" | "dictation" | "shadowing"` synced with `?mode=`.
- Update `3. Chế Độ` button container to a responsive 2x2 grid (`min-h-[44px]`): `Thi Kiểm Tra`, `Từ Vựng & SRS`, `Nghe Chép Chính Tả`, `Luyện Shadowing`.
- Render `DictationStudio` and `ShadowingStudio` when selected (passing `targetCourse`, `targetChapter`, `scopedFlashcards`, and `starredKeys`), and allow them to render even when `courses.length === 0` so learners can immediately use the AI Script source.

- [ ] **Step 2: Update `src/components/AttendanceDashboard.tsx`**

Add distinct Warm Obsidian / pastel icon & badge handling for `act.type === "dictation_practice"` (Headphones / Ear icon) and `act.type === "shadowing_practice"` (Mic icon) in the activity log list.

- [ ] **Step 3: Full verification suite**

Run: `node --test tests/practiceUtils.test.ts; npx tsc --noEmit; npm run build`
Expected: All unit tests PASS, `tsc` exits 0, and Next.js production build succeeds with zero errors.
