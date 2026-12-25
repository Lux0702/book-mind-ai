# Design Spec: Nâng Cấp Phương Pháp Học Ngôn Ngữ Chuyên Sâu (Active Recall Vocab + Dictation + Shadowing)

**Ngày tạo**: 2026-12-25  
**Dự án**: BookMind AI  
**Phương án đã chọn**: Phương án C — Bộ lõi luyện tập 3-in-1 tích hợp ngay trong `/srs` với kiến trúc nguồn câu mở rộng (Sách/Chương + Từ vựng + AI tạo bài hội thoại theo chủ đề).

---

## 1. Mục tiêu & Lý do (Intent & Why)

BookMind AI hiện đã có hạ tầng mạnh cho việc học qua sách (phân tích chương, ngữ pháp, dịch, đề thi 4 kỹ năng, Flashcard SM-2, Cloud Neural TTS đa ngôn ngữ và AI chấm phát âm). Tuy nhiên, người học ngoại ngữ thường gặp 2 điểm nghẽn lớn:
1. **Nhớ từ thụ động (Passive Recognition)**: Lật Flashcard chỉ kiểm tra "nhìn thấy từ → nhớ nghĩa", dễ quên khi cần viết hoặc nói ra. Muốn nhớ lâu cần **Active Recall** (nghe/nhìn nghĩa → gõ chính tả, điền từ vào câu gốc, tự đặt câu với từ).
2. **Thiếu bài luyện phản xạ Nghe–Nói chuyên sâu**: Chưa có 2 phương pháp kinh điển hiệu quả nhất cho Listening & Speaking là **Nghe Chép Chính Tả (Dictation)** để luyện tai bắt âm/âm cuối/nối âm, và **Shadowing (Nghe – Nhại theo nhịp)** để luyện cơ miệng, ngữ điệu và tốc độ phản xạ.

### Goals (Mục tiêu)
- Nâng cấp `FlashcardArena` thành **Đấu Trường Nhớ Từ 4 Chế Độ** (Lật thẻ SRS, Nghe & Gõ chính tả, Điền ngữ cảnh từ câu gốc, Đặt câu cùng AI), tất cả đều nối trực tiếp vào thuật toán lặp lại ngắt quãng **SM-2**.
- Xây dựng **Dictation Studio (Nghe Chép Chính Tả)** và **Shadowing Studio (Nghe – Nhại)** ngay trong trang `/srs` (bên cạnh `Thi Kiểm Tra` và `Flashcard`), hỗ trợ **4 ngôn ngữ** (English, Chinese, Japanese, Korean).
- Cung cấp **3 nguồn bài luyện** linh hoạt cho Dictation & Shadowing:
  1. **Từ Chương Sách đang chọn** (mặc định, **0 tốn AI credit**).
  2. **Từ Bộ Từ Vựng / Flashcard của chương** (ưu tiên các câu ví dụ chứa từ mục tiêu/đánh sao, **0 tốn AI credit**).
  3. **AI Tạo Bài Hội Thoại / Bài Nghe theo chủ đề** (chọn Chủ đề + Trình độ A1–C2 + Ngôn ngữ → AI sinh 6–8 câu tự nhiên kèm bản dịch & từ khóa, tốn 1 AI credit/lần tạo).
- Tự động ghi nhận tiến độ vào **Điểm danh (`LearningActivity` + `StudyStreak`)** và đồng bộ hai chiều với Supabase qua `recordLearningActivity()` / `syncAttendanceWithSupabase()`.
- Tuân thủ phong cách giao diện hiện tại của `/srs` (Warm Obsidian `#141413` / `#1D1C19`, viền kem `#F5EFE6`, điểm nhấn `#F3C969`, `#C8B6FF`, `#A7D7A9`) và chuẩn **Mobile-First** (nút bấm >= `44x44px`, không tràn ngang, hỗ trợ ghi âm `audio/mp4` trên iOS Safari và `audio/webm` trên Android/Desktop).

### Non-Goals & Anti-Goals
- **Non-Goals**: Không huấn luyện (train) model AI riêng; không tạo trang route mới rườm rà ngoài `/srs`; không thay đổi schema bảng Supabase (dùng cơ chế `LearningActivity` & `localStorage` hiện có cho lịch sử bài AI tạo tạm).
- **Anti-Goals**:
  - Không làm người dùng tốn AI credit cho các thao tác luyện tập cơ bản (Typing Recall, Context Cloze, Dictation, so khớp Shadowing nhanh phải chạy **0 credit** trên client).
  - Không bắt buộc phải có API key hoặc sách mới dùng được (nếu chưa có chương sách đã soạn, hiển thị hướng dẫn rõ ràng hoặc cho phép chuyển ngay sang nguồn Từ vựng / AI tạo bài).
  - Không dùng gradient neon "AI Slop" lòe loẹt làm lệch thiết kế Editorial hiện có.

---

## 2. Các Phương Án Đã Cân Nhắc (Approaches)

| Phương án | Mô tả | Đánh đổi |
|---|---|---|
| **A. Chỉ dùng dữ liệu Sách & SRS** | Nâng cấp Flashcard 4 chế độ + Dictation + Shadowing chỉ lấy câu từ chương sách đã soạn. | 0 tốn credit, gắn chặt sách; nhưng thiếu bài hội thoại giao tiếp đời sống và khó dùng nếu học viên chưa soạn chương nào. |
| **B. Phòng Nghe–Nói Độc Lập bằng AI** | Trang mới `/listening-speaking`, mỗi lần luyện đều gọi AI sinh bài hội thoại theo chủ đề. | Luyện giao tiếp tự nhiên, không cần sách; nhưng tốn AI credit liên tục và tách rời khỏi sách/SRS cốt lõi. |
| **C. Kết hợp A + B (Đã chọn)** | Tích hợp 3-in-1 ngay trong `/srs` với 3 nguồn bài (Chương sách / Từ vựng / AI tạo hội thoại). | Tận dụng 100% kho sách (0 credit mặc định) + vẫn có nút tạo bài hội thoại AI ngay tại chỗ khi cần đổi gió. |

---

## 3. Kiến Trúc & Thiết Kế Chi Tiết

### 3.1. Cấu trúc dữ liệu & Utility lõi

1. **Mở rộng `LearningActivity["type"]`** trong `src/types/course.ts`:
   - Thêm `"dictation_practice"` và `"shadowing_practice"` vào union type `LearningActivity["type"]` (tương thích ngược hoàn toàn với Supabase JSONB `user_quotas.data`).
2. **Định nghĩa interface dùng chung cho Practice Script** (`src/lib/practiceUtils.ts`):
   ```ts
   export interface PracticeSentenceItem {
     id: string;
     text: string;              // Câu mục tiêu (Anh/Trung/Nhật/Hàn)
     translation: string;       // Nghĩa tiếng Việt
     ipaOrPhonetic?: string;    // Phiên âm IPA / Pinyin / Furigana nếu có
     speaker?: string;          // Tên nhân vật (nếu là hội thoại AI)
     focusWord?: string;        // Từ khóa trọng tâm (nếu trích từ Flashcard)
     source: "chapter" | "vocab" | "ai_dialogue";
   }
   ```
3. **Bộ trích xuất câu thông minh không tốn AI credit** (`extractPracticeSentencesFromChapter`, `extractPracticeSentencesFromFlashcards` trong `src/lib/practiceUtils.ts`):
   - **Từ Chương Sách (`ChapterUnit`)**:
     - Ưu tiên 1: `lesson.translationExercises` (`originalSentence` + `referenceTranslation`, lọc `direction === "EN_TO_VI"` hoặc câu ngôn ngữ đích).
     - Ưu tiên 2: `lesson.vocabulary` (`quoteFromBook` + `quoteTranslation`, kèm `word` làm `focusWord` và `ipa`).
     - Ưu tiên 3: `lesson.contentAnalysis` (`originalExcerpt` tách thành câu đơn độ dài 5–28 từ cho tiếng Anh/Hàn hoặc 8–45 ký tự cho tiếng Trung/Nhật, kèm `vietnameseTranslation`).
     - Khử trùng lặp (deduplicate theo chuỗi chuẩn hóa), giới hạn mặc định 12–15 câu/phiên để phiên học vừa sức.
   - **Từ Flashcard (`FlashcardSRS[]`)**:
     - Lấy các thẻ có `quoteFromBook` hợp lệ (ưu tiên thẻ được đánh sao `starred` lên đầu).
4. **Thuật toán chấm Nghe Chép Chính Tả (Word/Char Diff)** (`evaluateDictationInput` trong `src/lib/practiceUtils.ts`):
   - Chuẩn hóa: bỏ dấu câu thừa, đưa về chữ thường (với tiếng Anh/Hàn tách theo từ; với tiếng Trung/Nhật không có khoảng trắng thì tách theo từng ký tự CJK).
   - Dùng thuật toán LCS (Longest Common Subsequence) để trả về mảng token với trạng thái:
     - `correct`: Khớp chính xác.
     - `wrong`: Người học gõ sai chính tả (kèm từ đúng để đối chiếu).
     - `missing`: Người học nghe sót từ.
     - `extra`: Người học gõ dư từ.
   - Tính điểm chính xác `%` (`0–100`) và số từ đúng/tổng số từ.
5. **Nâng cấp `src/lib/tts.ts`**:
   - Thêm hàm `speakSmartWithCallback(text, options?: { lang?: string; rate?: number; onEnd?: () => void; onError?: () => void })` (giữ nguyên `speakSmart` cũ không phá vỡ chỗ nào).
   - Hỗ trợ truyền `rate` trực tiếp (`0.75`, `0.9`, `1.0`, `1.15`) áp dụng lên cả Cloud Audio (`audio.playbackRate`) lẫn Browser Fallback (`utterance.rate`), và gọi `onEnd` chính xác khi câu đọc xong (cực kỳ quan trọng cho luồng tự động bật mic của Shadowing).

---

### 3.2. Tính năng 1: Nâng cấp `FlashcardArena` (4 Chế Độ Nhớ Sâu)

Giữ nguyên cấu trúc hiện có của `src/components/FlashcardArena.tsx` (lọc Tất cả / Đánh sao, vuốt mobile, nút phát âm, nút chấm phát âm) và bổ sung **Thanh chọn 4 Chế Độ Học** ở phía trên thẻ:

1. **Lật thẻ (Flip SRS)** *(mặc định)*: Giữ nguyên trải nghiệm hiện tại.
2. **Nghe & Gõ (Typing Recall)** *(0 AI credit)*:
   - Ẩn mặt chữ của `card.word`; hiển thị nghĩa tiếng Việt (`vietnameseMeaning`), loại từ (`partOfSpeech`), IPA (tùy chọn ẩn/hiện), và tự động phát âm từ đó.
   - Ô nhập text cho học viên gõ lại từ. Có nút **"Gợi ý 1 chữ cái"** (hiện dần từng ký tự khi bí).
   - Nhấn Enter kiểm tra ngay:
     - Đúng hoàn toàn (không dùng gợi ý) → đề xuất chấm SM-2 mức **Tốt (4)** hoặc **Dễ (5)**.
     - Sai / dùng gợi ý → hiện đáp án + tô vị trí sai, đề xuất chấm **Quên (1)** hoặc **Khó (3)** để thẻ quay lại sớm.
3. **Điền câu gốc (Context Cloze)** *(0 AI credit)*:
   - Tự động thay thế `card.word` (khớp không phân biệt hoa thường / biến thể cơ bản) trong `card.quoteFromBook` bằng `_____`.
   - Hiển thị câu tiếng Việt (`quoteTranslation`) và 4 phương án trắc nghiệm (1 đáp án đúng + 3 từ nhiễu lấy từ các thẻ khác trong cùng bộ, fallback sang ô gõ nếu bộ thẻ < 4 từ).
   - Chọn đúng/sai tự động ghi nhận điểm và gợi ý đánh giá SM-2 tương ứng.
4. **Đặt câu cùng AI (Active Production)** *(1 AI credit/lần chấm)*:
   - Yêu cầu học viên viết 1 câu hoàn chỉnh sử dụng từ `card.word`.
   - Gọi endpoint mới `POST /api/agent/evaluate-sentence` (dùng `fetchAiAgent` + `generateTextWithRotation` 4 cổng AI).
   - AI trả về JSON: `{ score (0-100), isWordUsedCorrectly, grammarFeedback, naturalSuggestion, vietnameseExplanation }`.
   - Hiển thị nhận xét gọn gàng, có nút nghe câu AI gợi ý bản xứ.

---

### 3.3. Tính năng 2: `DictationStudio` (Nghe Chép Chính Tả)

Component mới: `src/components/DictationStudio.tsx`.

- **Thanh điều khiển trên cùng**:
  - **Chọn Nguồn Bài**: `Chương sách (N câu)` | `Từ vựng (N câu)` | `AI Tạo bài nghe`.
  - **Tốc độ đọc**: `0.75x` | `0.9x` | `1.0x` | `1.15x`.
  - **Thanh tiến độ**: Câu `X / N` + điểm chính xác trung bình phiên.
- **Khu vực luyện từng câu**:
  - Nút **Phát / Nghe lại** lớn (phím tắt `Tab` hoặc `Ctrl + Space`), hiển thị hiệu ứng sóng âm khi đang đọc.
  - Ô `textarea` để người học gõ những gì nghe được (phím tắt `Enter` để kiểm tra, `Shift+Enter` xuống dòng nếu cần).
  - Các nút hỗ trợ nhanh: **Gợi ý từ tiếp theo** (điền hộ 1 từ đang bí), **Xem nghĩa tiếng Việt** (toggle), **Bỏ qua / Hiện đáp án**.
- **Kết quả đối chiếu từng từ (Word Diff)**:
  - Hiển thị trực quan câu chuẩn đối chiếu với câu người học gõ:
    - Từ đúng: màu xanh lá (`#A7D7A9`).
    - Từ gõ sai: gạch ngang đỏ kèm từ đúng ngay bên cạnh.
    - Từ nghe thiếu: khung nét đứt vàng (`#F3C969`).
  - Nút **"Nghe lại câu này"** + **"Thử gõ lại"** + **"Câu tiếp theo"**.
- **Tổng kết phiên**:
  - Khi hoàn thành tất cả câu (hoặc bấm Kết thúc khi đã làm >= 3 câu): hiển thị % chính xác trung bình, danh sách từ hay nghe nhầm, và tự động gọi `recordLearningActivity("dictation_practice", ...)` + `syncAttendanceWithSupabase()`.

---

### 3.4. Tính năng 3: `ShadowingStudio` (Luyện Nghe – Nhại Theo Nhịp)

Component mới: `src/components/ShadowingStudio.tsx`.

- **Thanh điều khiển trên cùng**:
  - **Chọn Nguồn Bài**: Dùng chung 3 nguồn (`Chương sách` | `Từ vựng` | `AI Tạo bài hội thoại`).
  - **Tốc độ đọc**: `0.8x` | `0.9x` | `1.0x` | `1.15x`.
  - **Chế độ hiển thị văn bản (3 cấp độ khó)**:
    - `Đầy đủ`: Hiện chữ gốc + phiên âm + dịch Việt.
    - `Chỉ chữ gốc`: Ẩn dịch Việt để tập trung đọc theo.
    - `Thử thách (Mù chữ)`: Ẩn hoàn toàn chữ gốc, chỉ hiện sau khi nhại xong.
  - **Tự động bật mic sau khi máy đọc (Auto-Shadow toggle)**: Bật mặc định — máy đọc xong → đếm ngược ngắn `0.5s` → tự động bật ghi âm để học viên nhại liền mạch.
- **Chu trình luyện từng câu (3 bước trong 1 thẻ)**:
  1. **Nghe mẫu**: Gọi `speakSmartWithCallback` với tốc độ đã chọn.
  2. **Nhại theo (Ghi âm)**: Dùng `SpeechRecognition` (nếu trình duyệt hỗ trợ) song song `MediaRecorder` (kiểm tra `MediaRecorder.isTypeSupported` cho `audio/mp4` trên iOS Safari và `audio/webm` trên Android/Desktop) + dùng `extractCleanSpeechTranscript` để tránh lỗi lặp chữ Android Chrome. Có nút **Nghe lại giọng của chính mình** (play Blob đã ghi) để tự so sánh ngữ điệu với máy!
  3. **Đánh giá 2 tầng**:
     - **Tầng 1 — Tức thì (0 AI credit)**:
       - Trên trình duyệt hỗ trợ `SpeechRecognition` (Chrome/Edge Desktop & Android): so khớp transcript Web Speech với câu gốc bằng `evaluateDictationInput`, hiện % độ khớp và tô xanh/đỏ từng từ vừa đọc.
       - **Fallback cho iOS Safari / Firefox** (không hỗ trợ chạy song song `SpeechRecognition` + `MediaRecorder`): giữ trọn trải nghiệm 0 credit bằng **Nghe lại giọng mình song song giọng mẫu + Tự đánh giá nhanh (`Đạt` / `Cần luyện thêm`)** để tính hoàn thành phiên (Builder call).
     - **Tầng 2 — AI Chấm Phát Âm Sâu (tùy chọn, dùng đúng mức credit hiện hành của `/api/agent/evaluate-pronunciation` trong `quotaManager.ts` là 5 credit)**: Nút *"AI Phân Tích Âm Vị (5 credit)"* gửi audio Base64/transcript qua endpoint sẵn có `/api/agent/evaluate-pronunciation` để soi chi tiết từng âm sai, độ trôi chảy (fluency) và mẹo sửa miệng — giữ nguyên bảng giá hiện có của hệ thống, không thay đổi giá của `PronunciationModal` hay `ExamArena` (Builder call).
- **Tổng kết phiên**:
  - Điểm trung bình các câu đã nhại → tự động gọi `recordLearningActivity("shadowing_practice", ...)` + `syncAttendanceWithSupabase()`.

---

### 3.5. Hai API Route AI Mới (Sử dụng Router 4 Cổng Sẵn Có)

1. `POST /api/agent/generate-practice-script` (1–2 AI credit trong `quotaManager.ts` — đặt 2 credit tương đương tạo bài tập ngắn):
   - Input: `{ topic: string, level: CEFRLevel, language: SupportedStudyLanguage, mode: "dialogue" | "monologue", sentenceCount?: number }`.
   - Server gọi `generateTextWithRotation()` trong `src/lib/geminiAgent.ts` (dùng hệ thống xoay vòng 4 cổng Gemini / Groq / OpenRouter / SiliconFlow sẵn có).
   - Output JSON: `{ title, scenario, items: PracticeSentenceItem[] }` (6–8 câu tự nhiên, đúng trình độ, có phiên âm IPA/Pinyin và bản dịch tiếng Việt).
   - Lưu cache bài AI gần nhất vào `localStorage` (`bookmind_ai_practice_scripts_v1`, tối đa 10 bài) để người học luyện đi luyện lại cả Dictation lẫn Shadowing mà không tốn lại credit.
2. `POST /api/agent/evaluate-sentence` (1 AI credit trong `quotaManager.ts`):
   - Input: `{ word: string, meaning: string, userSentence: string, targetLanguage?: string }`.
   - Output JSON: `{ score: number, isWordUsedCorrectly: boolean, grammarFeedback: string, naturalSuggestion: string, vietnameseExplanation: string }`.

---

### 3.6. Tích hợp vào `/srs` (`src/app/(app)/srs/page.tsx`)

- Mở rộng mục `3. Chế Độ` từ 2 nút lên **4 nút gọn gàng** (grid 2x2 trên desktop & mobile, chuẩn chạm >= `44px`):
  1. `Thi Kiểm Tra` (`mode=exam`)
  2. `Từ Vựng & SRS` (`mode=flashcards`)
  3. `Nghe Chép Chính Tả` (`mode=dictation`)
  4. `Luyện Shadowing` (`mode=shadowing`)
- Giữ nguyên URL query syncing (`?course=...&chapter=...&mode=...`) để reload trang hay chia sẻ link không mất trạng thái.
- Nếu người học chưa có khóa học nào trong tài khoản, vẫn cho phép mở `Dictation` / `Shadowing` ở nguồn **"AI Tạo bài nghe/hội thoại"** thay vì màn hình trống.

---

## 4. Ràng buộc kỹ thuật (Constraints) & Phần để người triển khai quyết định

- **Ràng buộc**:
  - Không phá vỡ bất kỳ luồng hiện có nào của `ExamArena`, `FlashcardArena` (SM-2), `AudioSpeakButton`, `PronunciationModal`, hay đồng bộ Supabase.
  - Mọi lời gọi AI từ client bắt buộc đi qua `fetchAiAgent()` (`src/lib/quotaManager.ts`) để tự động đồng bộ Master AI Keys cho mobile và trừ/hoàn credit chuẩn xác.
  - Kiểm tra `npm run build` / TypeScript sạch lỗi trước khi hoàn tất.
- **Để người triển khai (Builder) tự quyết định**:
  - Chi tiết layout micro-interaction, phím tắt phụ, cách bố trí modal/panel nhỏ của form "AI Tạo bài hội thoại", và cấu trúc test unit cho `practiceUtils.ts` (`evaluateDictationInput`, `extractPracticeSentencesFromChapter`).
