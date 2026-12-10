# Script board — decisions, updated 19 November 2026

Agreed with the owner in design discussions; a second round followed the first live run and a design review (12 November), and later additions are dated below. Built and walked through in fixture mode; the session chat was also driven with real Claude. The second round is not yet re-tested by the owner with real AI, nor by pilot-client staff. Covers the path from a series page to an approved set of scripts; video generation and review stay with [video review](VIDEO_REVIEW_DECISIONS.md). Where this differs from the prototype notes, this document is the newer decision.

## Operator and job

A content staffer at the pilot client whose main work is the human channel. On this screen they judge scripts; they do not write them. Their concerns are brand safety and correct product facts, stories that are not all alike, and not paying for a video from a script they would have rejected. The screen's job is to reach "make these" with as little reading as possible.

## Arriving from the series page

- Sending the request opens the session directly: no modal, no setup. The session appears in the sidebar under its series.
- The request becomes the first message of the session chat. The chat panel is open on arrival and collapses as before.
- Topics first, dialogue after. One planning pass produces a title and hook for every requested script, so cards appear within seconds and the stories differ by construction. The planner also sees topics from earlier sessions in the series. Dialogue then writes into each card in parallel.
- No approval step between topics and dialogue. A card can be deleted or replaced while others are still writing.

## Script card

- Shows title, hook, dialogue as speaker turns, the product featured and the estimated length (`43 giây`, neutral, never coloured, no "~"). Staging and camera notes sit behind a toggle.
- Title: the main idea, at most 8 words. Hook: the opening question or surprise, at most 14 words, never a story summary (the first live run produced 4-line summaries that made cards too tall). Both are clamped to two lines as a guard.
- No warnings or status on the card. The owner rejected flags such as "Dài hơn 45 giây". The writer checks and corrects its own output before a card appears: length near the target, product claims limited to the product description, and stories that are too alike. If length correction still misses, the honest length estimate is the only signal.
- Length: the series' length (45 seconds unless its description or "Độ dài" on the series page says otherwise, since 25 November 2026; see [direction](SERIES_SETUP_DECISIONS.md#direction-định-hướng--25-november-2026)) unless the request names one ("30 giây", "1 phút"). Variants keep their source's length; an edit that names a length changes it.
- **Length is the contract, pace follows (26 November 2026; built, not yet heard in a live video).** The length shown is words ÷ pace + pauses, where the pace is "a bit fast" (4 syllables a second) and rises to at most 5 when a script has more words than fit its length, so the video still lands on the series' length. Only past that does the shown length grow. A script with fewer words is a shorter video; speech is never slowed. One window everywhere a length is judged: 0.85 to 1.2 of the target (30 seconds means 26 to 36). Both pace numbers are guesses until a paid listening test (`src/shared/pace.ts`). The old estimate divided by 3.7, a rate from the separate voice; real videos measured 2.2, so "46 giây" came out at 1:12.
- **Edits keep the words (26 November 2026).** Only a newly written script, or a request that names a length, is fitted to a syllable budget. An edit, a variant with a request and a product change never shorten or pad. The chat copies a script (`copy_script`), changes single lines (`edit_lines`, untouched lines kept by code) and changes a script's length without touching its words (`set_length`); when the words do not fit even at the fastest pace it says the length and asks before cutting.
- Actions: Tạo biến thể (instant) and Tùy chỉnh (instruction field), on full and compact cards alike; pin; delete (with undo).

## One list for Kịch bản and Dàn dựng (9 December 2026, late)

Decided by the owner, replacing "Density follows the count", the Thẻ / Danh sách toggle and the remembered view choice. The operator could not match a script on Kịch bản to its dàn dựng because the two steps showed the batch differently.

- **One table on both steps** (`VideoTable` and `VideoRow` in `src/renderer/src/components/video-table.tsx`). Every row starts the same: muted `#N`, the title on one line, the versions control. Columns have fixed widths; only the title column stretches, so changing text (a staging step, a status) never moves the header or other rows. A row has one height in every state; only the line under it (over budget, length) adds height.
- **Same rows, same order** (`scriptRows` and `stagingRows` in `src/shared/video-rows.ts`): Dàn dựng lists the rows of Kịch bản that can be staged. A video already made stays in its place, quieter, with "Đã tạo video" and "Xem video"; it is not in the batch totals.
- **No cards.** Reading or editing a script means opening it from the table: the script alone (`?script=` on the route, so it survives moving between steps). The opened script and the opened Dàn dựng video share one header: "Về danh sách" alone at the left, then number, title and "2/4", then at the right the state or price, a left/right chevron pair ("Kịch bản trước" / "Kịch bản sau", "Video trước" / "Video sau") and the menu. ← and → move to the previous or next row of the table, folded or not, outside text fields, menus and dialogs and without modifier keys; on Dàn dựng ↑ and ↓ stay with the scenes. "2/4" keeps `[` and `]` for versions. A session with one script opens it directly; back shows the table.
- **Kịch bản columns**: first spoken line, length, state (Đã dàn dựng, Có video…). Selection (⌘/Shift-click, drag a box), the row menu (also the right-click menu), dragging rows into the chat and `[` / `]` work on rows.
- The chat panel's left edge drags (280–560 px, remembered); dragging well past the minimum closes it, and it reopens at its last width.

## Referencing scripts in chat

Cards are not selected (agreed 12 November 2026). Selection was doing three jobs at once (looked like "pick videos to make", bulk delete, and a silent chat attachment) and confused.

- A click on a compact card opens it; in the list a click reads the row. Keyboard: arrows move between cards, Enter opens, Delete removes the focused card (with undo).
- A script goes into the chat only on purpose, two ways:
  - "Nhắc trong chat" in a card's hover actions (full, compact and the reader). It adds the script as a chip in the composer and focuses it, opening the chat panel if it is closed. Clicking again, or the chip's x, removes it.
  - `#` in the composer opens a picker of scripts (`#2 Đi chậm không có nghĩa là đi lạc`). Digits filter by number, a word by title (accents ignored); arrows and Enter or a click choose, Esc closes. Choosing adds the chip and removes the typed `#query`.
  - Drag a card or list row onto the chat panel ("Thả để nhắc trong chat"). Drags start anywhere on the card except dialogue and staging, which stay selectable as text.
- Referenced cards show a small chat mark beside their number. Chips clear after sending.
- Selection came back in a narrow form (the owner, 12 November, later the same day): a box dragged over empty board space, or Cmd/Shift-click, selects several cards (blue ring). Selection only feeds a drag or a right-click; it never attaches anything by itself. Esc or a click on empty space clears it.
- Right-click on a card or row offers the same actions as its buttons (Mở, Tạo biến thể, Tùy chỉnh, Thử lại, Nhắc trong chat, Ghim, Xóa). On a selected card, the menu acts on the whole selection: Nhắc N kịch bản trong chat, Ghim/Bỏ ghim N, Xóa N, with one undo. Bulk delete is also possible from the chat ("xóa #2 và #4").

## Changing scripts: where you act decides the result

| Where | Result |
| --- | --- |
| On a card: Tạo biến thể, or the card's prompt for a guided variant | One new independent card per click, inserted directly after the original. Neighbours slide aside and the new card grows out of the original. It carries a "Mới" mark (since 16 Nov plain grey text in the card's top row: "#4 · Mới") until the next request (never on a session's first batch, where everything is new). The count on the primary button rises at the same moment. |
| In the chat: any edit request, for one script, several or all | Scripts are edited in place. The count does not change. |
| In the chat: a request for more scripts | New cards are appended at the end, marked "Mới". |

In-place edits:

- Every targeted card shows a writing state at once and swaps to its new text as it finishes.
- Changed cards keep a "Đã sửa" mark (since 16 Nov "#2 · Vừa sửa" in the top row) until the next request. Scripts the request did not need to change stay unmarked.
- The chat shows one line with the number changed and a single "Hoàn tác" that restores all of them.
- A card that fails to update keeps its old text, and the chat line says how many were skipped.
- No per-card version history for the pilot beyond the stack of versions (see "Stacked versions" below).

If the changed card is off screen, the board scrolls to it before the transition plays.

Superseded from the prototype: separate "Viết lại" and three-variants-at-once buttons, variants appended at the end of the board, and chat revisions that append alternatives.

## Session chat (agent), 12 November 2026

Built after a local feasibility spike (12 November). With Claude selected as the text AI, the chat is one conversation per session with the user's own Claude (Agent SDK on their installed `claude`; see "Bring your own agent" in `docs/TECH_STACK_AND_SKILLS.md`). With fal it keeps the one-shot pipeline above; fixture mode replays sample turns.

- The agent changes the board only through typed tools: list, read, update one script (writes it itself and gets back length and speaker/product warnings to correct), add (plans titles and hooks, the script writer fills dialogue in parallel), rewrite many (script writer, parallel), delete, and offer choices (buttons; a click sends the option). No files, shell or other tools.
- No title on the panel (the owner, 12 Nov: "Trợ lý" felt dated); it is plainly a chat, and "Chat" names it only for the toggle tooltip and screen readers. The placeholder follows the board: "Bạn muốn làm video về chủ đề gì" when empty, "Hỏi hoặc yêu cầu thay đổi kịch bản" with scripts, "Kịch bản đã chốt" after approval.
- Replies stream. Tool work shows as short rows ("Đọc #1", "Sửa #3", "Viết 3 kịch bản mới"); a card being written dims as soon as the call names it.
- One undo per turn. Each script is saved the first time the turn touches it, in the same write, so a stopped or crashed turn undoes completely; added scripts are removed.
- Dừng replaces send while a reply runs and ends the turn at once. Writing already under way finishes on its cards. Messages sent during a reply wait, dashed, and can be removed; any still waiting when the app quits come back as "Chưa gửi" with Gửi.
- Attachments: images, PDF and text files (drop, paste, paperclip), up to 10, copied into the session folder.
- Model and effort menu in the composer, always naming both ("Opus 5.5 Vừa"), like T3 Code. No "default" or "automatic" entries: they hid what runs. Fable is not offered: it uses up a plan's limits too fast (the owner, 12 Nov). Default Opus 5.5 · Vừa (the owner, 12 Nov); the last choice is remembered for new sessions. The script writer (new scripts, variants, bulk rewrites) uses the same choice, so what the composer shows is what writes. The conversation continues across a change.
- Errors say what to do, read from Claude's typed signals (as T3 Code does) rather than message text:
  - Not installed or signed out (including account on hold, billing or verification problems): a banner with Cài đặt or Đăng nhập opens Terminal on Anthropic's own command, and sending is disabled. Returning to the app re-checks, so the banner clears by itself.
  - Plan limit reached: Claude Code holds the turn until the window reopens, so the reply shows "Hết lượt dùng Claude đến HH:mm" while it waits, alongside Dừng. Paid extra usage does not count as a limit.
  - Claude does not start within 3 minutes, crashes, or any other failure: the message says so, with Thử lại.
  - Switching the text AI in Cài đặt takes effect on the next message.
  - "Tạo N video" waits while the chat is still working.
- The conversation resumes after an idle close or restart. Claude keeps the transcript under the app's own working folder; deleting a series deletes them.
- Choices replace the planned json-render replies for now: the tool's typed input is the UI spec, rendered by our own component. Revisit json-render if replies need richer layouts.

## Committing

Superseded by [scripts to videos](VIDEO_COMMIT_DECISIONS.md) (12 November): a ready check with an all-in price and a "one video first" nudge. Two points from the earlier version still stand: the board shows a total price, not one per card (the owner, 12 November: thirty identical per-card prices are noise), and 45 seconds stays the pilot default so quality is judged at the intended length.

## Shot plan stays in the background

Agreed with the owner, 12 November 2026. Built on 13 November as the directing pass, with four shot types instead of a full camera vocabulary ([directing rules](DIRECTING_RULES.md)); since 16 November it is the shot list and build of the [plan](VIDEO_GENERATION_DECISIONS.md).

- The card stays the approval surface: title, hook, dialogue, product, length, and the one-line "Dàn dựng" note. Staff never see shot sizes, camera, light or start frames.
- The plan is made per script after it is sent to video, so deleted, edited and variant cards never pay for one.
- Dialogue is locked at approval: the director chooses shots but may not change a word.
- Mechanical checks run on the plan with one automatic retry, not in front of staff (`src/shared/shot-plan.ts`, `shot-list.ts`). The plan is saved in the video's folder.
- Story rules (beats, hook types, humour devices, batch variety) belong in the board writer, where they shape cards invisibly.
- A different look is set on the series, not per script.
- Shots surface at video review as clips to redo, not as camera settings.
- **Since 17 Nov every written script is staged by itself** (free, the user's AI, about 3 s after it is written), sent or not; the line above about planning only after sending no longer holds. **Since 19 Nov a new script is done only when its words and its Dàn dựng both exist** (`stagingState` in `src/shared/session-steps.ts`): until then the card's "Dàn dựng" tab shimmers (a compact card says "Đang lên dàn dựng", a sent one's badge "Lên dàn dựng", the Video tab's status line "Đang lên dàn dựng"), and the tab shows the director at work. A failed staging marks the tab and shows "Lên dàn dựng" to try again, never "done". Approving the words is not blocked while staging runs; a sent script's hold appears once its plan exists. A plan dropped because the script or the Quality level changed is staged again by itself (before 19 Nov it could stay without one until "Lên dàn dựng").

## Still open

- Running work stops if the app quits; interrupted cards come back as failed (with Thử lại) or keep their previous text. Background execution remains open.
- Earlier chat edits keep their Hoàn tác after later requests; undoing an old edit restores those scripts' text even if they changed since.

- Default number of scripts when the request names none (5 for now).

## Product per video

Built 15–19 November, in `main`, fixture mode only.

- **One product per video**, or none. On the card the product chip ("<product name> · 46 giây") is a picker: the series' products first, then the rest of the library (picking one adds it to the series, so the writer knows it), then "Không có sản phẩm".
- **A change is a narrow revision** (`reviseProduct` in `src/main/script-writer.ts`): only the lines that name or describe the product are rewritten, checked against the new product's library description (so one tea never keeps another's taste); the product's part of "Dàn dựng" is rewritten, the rest kept; title, hook and every other line stay word for word. Fixture mode swaps the name deterministically.
- The card shows "Đang đổi sản phẩm…", then "Vừa sửa" in the top row with the rewritten lines marked; a toast "Đã đổi sản phẩm #N · Hoàn tác" (since 16 Nov, instead of a button on the card) brings back product, lines and staging (or removes the new version). The toast stays, not on a timer, until closed or until the next change to the board takes the undo away.
- **Scripts sent to video**: if the video has started (anything made or spent), the change goes onto a new version (`src/shared/versions.ts`). Otherwise the script changes in place, sent or not.
- **Dàn dựng follows the product without being made again** (19 Nov 2026, `src/shared/product-follow.ts`): when the words are unchanged, or changed only by swapping the product's name (the shots still say each line exactly), the plan is patched in code with no directing call: product shots show the new product, their plate picture (the empty spot) is kept, the cut-out and its price follow the new product, and wishes written on the old name follow it. It is staged again (minutes of the user's AI) when other words changed, the product was removed, the plan has no product shot to carry the new one (the director decides where a product goes), or a script has several products. A change while the staging is still being made is applied (it used to be refused with "Đang lên kế hoạch"): the staging follows it when it lands. Undo follows the same way.
- **Sharing products across new scripts** (agreed with the owner 16 November, changed 9 December; `newTopicProducts` in `src/shared/product-mix.ts` and `topicProducts` in `src/main/board.ts`, tested): nobody is asked, and the app assigns the product, never the AI. For each new topic, in order:
  1. A product named for that topic by the tool call (`product`), including an explicit "không".
  2. Products the request mentions by `@handle`, shared evenly among them (counts only that request; a mentioned library product joins the series).
  3. The series' product choice (`Series.productChoice`): one product for every open topic, or "none" for no product.
  4. No choice and the series' rule is "Không nhắc": no product.
  5. No choice: the batch's saved mix if any, otherwise an even split over the series' products, balanced against the board, starting one product later for each batch of the series. A series with exactly one product gives it to every script. A series with no products: none.

  So a script without a product in a series that has products comes only from "không" in the tool call, the choice "none", or the "Không nhắc" rule. Existing scripts change only on request.
- **The 16 November rule "one product or none: the writer chooses" is replaced** (9 December). In the owner's real data a series had one product and its direction said "some episodes lead to the product". The writer left the product out, and it took three more AI calls (attach the product, then rewrite to link it naturally) to get the script he wanted. Nothing on screen showed which product the next script would get. When a topic arrives with a product, the writer's prompt now says plainly that this script has this product, even if the direction says only some episodes carry it.
- **"Sản phẩm" chip in both prompt boxes** (9 December, `product-choice-chip.tsx`): series page and session chat, saved on the series through `series:update`. It shows the chosen product (thumbnail and name), "Tự chia" (no choice, two or more products), the only product (no choice, one product), or "Không có" (choice "none", the "Không nhắc" rule, or no products). Its menu: "Tự chia" (two or more products; clears the choice), each product of the series, "Không có sản phẩm", then "Thêm sản phẩm…", which opens the product picker on the series' products; if the picker adds exactly one product, it becomes the choice. Setting a product that is not in the series adds it; removing the chosen product from the series clears the choice; a stale choice is ignored. This is not the percentage chip removed on 16 November: it picks one product, sharing or none. The percentage mix is still set only in the chat.
- **Batch product mix**: whole percentages summing to 100, now set only by asking in the chat (`set_product_mix`); the "Sản phẩm" chip and its editor were removed on 16 November, so a saved mix is not shown anywhere on screen. An empty mix means the even split above.
- **`@` picks a product** in both prompt boxes (series page and session chat; `src/shared/mentions.ts`, `mention-picker.tsx`): the series' products first, then the library; filtered by name or handle without diacritics; writes `@handle` as plain text. Shares the popup and keys with the `#` script picker.
- **"Chọn tất cả" / "Bỏ chọn"** in the asset picker's footer when it lists two or more.
- **Chat tools**: `set_product_mix` (products by @handle with percentages), `assign_products` (script numbers to a product, the same revision as the picker, reports which lines and the staging changed, new versions included in the turn's undo), and an optional `product` per topic on `add_scripts` (overrides the mix).
- Variants keep their source's product.

Not verified: the real writer's revision (only the fixture swap ran), and the three chat tools with Claude.

## Card header (16 November 2026)

Agreed with the owner after a review of everything the header showed (number, version, chat and pin marks, title, hook, "Mới"/"Đã sửa", "Hoàn tác", the video status), all in one row that squeezed the title to two clipped lines.

- **Top row, small and grey:** `#N`, "· bản N", "· Mới" or "· Vừa sửa" (a coloured dot was tried first and was unclear), the chat mark and the pin on the left; the video status ("Đang tạo video", "Có video"…, a link to the Video tab) on the right; in the reader also "Chọn làm video thử".
- **The title below, full width**, balanced wrapping, never clipped on a full card. Compact cards keep two lines.
- **No hook on full cards:** it is the first line of dialogue. Compact cards and the list keep it, since they hide the dialogue.
- **One undo pattern on the board:** toasts (deleting, changing a product). Chat edits keep theirs in the chat.
- The toolbar no longer shows the product mix or the total length; "Tạo video" reads "Tạo N video" for several scripts.

## Editing a line by hand (21 November 2026)

The operator reviews scripts and often wants to fix one line without asking the chat.

- **Click a line to edit it** (Lời thoại tab, on a full card and in the list view's reader). Selecting text to copy does not open the editor; hover shows a light background and a pencil; the line is focusable and Enter opens it. In the editor Enter saves, Esc cancels, leaving the field saves; an empty or unchanged text is a cancel. No new lines inside a line; the text is cleaned like written lines (`cleanCues`, one trailing cue such as `[cười]` kept). The speaker, adding and reordering lines stay in the chat; removing a line is below. The length in the footer follows the draft.
- **Not editable** while the script is being written or its product is changing, and on a dimmed card of the "Chọn làm video thử" nudge (the click still picks the card).
- **In place or a new version, one rule** (`editsInPlace` in `src/shared/edit-in-place.ts`, also used by product changes and their undo): in place when the script is not sent, or sent but its video is untouched (no job, idle with nothing paid and no dialogue, staging in progress, or staging failed before anything was paid). Otherwise the edit goes to a new version and the original script, job and video are never touched. The editor says so before anything is typed: "Đã có video nên thay đổi lưu thành bản mới. Video cũ giữ nguyên." The copy is made only when a changed text is saved, in the same write as the edit, right after the version chain; the board then moves to it (list: active row; gallery: scrolled into view and focused) with the edited line marked against its source. The copy is not added to the chat's references.
- **A line of a finished video** (8 December 2026; built, checked in fixture mode only, not yet used by an operator): when the video is finished (not still being made, not packed, not made the old way), the editor of a spoken line says "Đã có video" and has "Sửa trên video" (Enter) and a quieter "Lưu thành bản mới" (the rule above), plus "Hủy"; leaving the field does nothing. "Sửa trên video" saves the words as a draft on the video and opens the Video step on that line's scene with the redo bar open and its price; nothing is paid there. While a draft waits the line shows "Chờ làm lại", which opens the scene. At the hold on the Video step the script takes the video's words in place: same script, same number, no new version, no restage, its undo cleared. "Bản trước" on the video brings the old words back to the script. Adding, removing or reordering lines, or another speaker, still makes a new version. The Dàn dựng of a started video opens the same editor when its scene words are clicked. See [video review](VIDEO_REVIEW_DECISIONS.md#changing-the-words-of-a-finished-video--agreed-with-the-owner-and-built-8-december-2026).
- **After saving**: the new text shows at once (no replay of the lines' reveal), the card reads "· Vừa sửa" (or "· Mới" for a new version), the line is marked like a product change, and a toast "Đã sửa lời thoại #N" or "Đã lưu thành bản mới #N" offers "Hoàn tác" until closed or until the next board change takes the undo away. A failed save shows the error in the toast and reopens the editor with the draft. If the line changed meanwhile (chat or another edit) the save is refused with "Kịch bản vừa thay đổi, hãy thử lại".
- **Removing a line** (23 November 2026): while a line is open in the editor, a quiet trash button at the end of its row ("Xóa lời thoại") removes it in one click, without a confirmation, because it can be undone. It follows the edit's rules exactly: the line must still read what the editor opened with, the same in-place-or-new-version rule and note, the same undo, mark and chat notice; the toast reads "Đã xóa lời thoại" or "Đã lưu thành bản mới". A script keeps at least one line, so the button is hidden on a single-line script and the save refuses it. Pressing the button does not also save the draft text. The Dàn dựng follows like after an edit (one removed line that is not the last one is a small restage, otherwise a full one). Still left out: adding and reordering lines, and renaming a speaker (deleting a scene of the Dàn dựng came later, below).
- **One undo on the board**: `Script.changeUndo` (was `productUndo`) and `board:undo-change` serve product changes and hand edits; an in-place undo is refused once the video has started. Each hand edit clears the other marks, so the undo covers the last edit only.
- **Dàn dựng follows** through the existing board listener: an unstarted job whose words changed is staged again from the previous plan (partial when the edit is small), an outdated staging is aborted, several quick edits restage from the original basis. A job whose staging failed before any spend is now replaced and staged again too. When a plan is made again because the words changed, the job records what changed by comparing the shown plan's scenes with the new ones (`src/shared/reworded.ts`, independent of which AI path ran): "Đã cập nhật N cảnh theo lời thoại mới" with a "Vừa sửa" badge on those scenes, or "Đã lên lại toàn bộ theo lời thoại mới" when nothing recognisable was kept; " · Đã bỏ N ý của bạn" counts scene wishes whose words are gone. Shown only while the video is untouched; a first plan shows nothing.
- **The chat agent is told**: scripts edited outside the chat (by hand, by the product picker, or by an undo) are listed on the board (`Board.handEdited`) and the next turn starts with a hidden note naming them by number, asking the agent to read them again before changing them. The list is cleared when that turn starts.

## Dàn dựng is its own step (23 November 2026)

Decided by the owner after the second user test: every script edit staged again (40–60 s each, mostly wasted), and the Dàn dựng was hidden behind a tab on the script card. Built, walked through once in a test copy with the user's own AI; not yet tested by the owner. Where an earlier section of this document or of [video generation](VIDEO_GENERATION_DECISIONS.md) and [scripts to videos](VIDEO_COMMIT_DECISIONS.md) says staging runs by itself, that a change stages again, or that the Video tab holds unstarted videos, this section is the newer decision.

- **Three steps in a session: Kịch bản › Dàn dựng › Video.** Kịch bản owns the words, Dàn dựng what is seen, Video the price and the paid result. The shortest path for a batch is one click ("Dàn dựng N kịch bản"), a wait, one click ("Tạo N video"), one hold on the Video step.
- **Dàn dựng runs only when asked**: the Kịch bản button, a card's "Dàn dựng" / "Cập nhật" / "Thử lại" / "Dàn dựng lại", or the chat (`direct_video`, `stage_scripts`). Never after an edit, never when a script is written. A chat request stages once, at the end of the turn.
- **A change never deletes a Dàn dựng; it makes it outdated** (`src/shared/staging-status.ts`): the words, the product (when it cannot be patched in code), the Quality level (to or from Nhanh) or a scene wish not yet applied. The old scenes stay, dimmed, with the reason and "Cập nhật". Outdated is worked out by comparison, not stored, so undoing the change makes the Dàn dựng current again with no call. This replaces the old behaviour where changing Quality threw every unpaid staging away.
- **Nothing is paid from an outdated or missing Dàn dựng**: no price, no hold, and the main process refuses to start or commit it.
- **Kịch bản step**: the button counts scripts whose words are ahead of their Dàn dựng; with none it is "Xem dàn dựng →". The card has no Dàn dựng tab; a quiet mark ("Đang dàn dựng", "Đã dàn dựng", "Dàn dựng cũ", "Lỗi dàn dựng") links to the step.
- **Dàn dựng step** (`src/renderer/src/components/staging.tsx`): one card per unstarted script, open in a grid up to six, folded in one column beyond; started videos listed below, read-only. Each card: title, a status line, Quality for that video, the cost fold ("Chi phí dự kiến" until the video starts) and the scenes; one action only while not ready ("Dàn dựng", "Cập nhật", "Thử lại", "Dừng"), none when ready.
- **Dàn dựng is a planning step: nothing on it spends money** (owner's feedback after trying it, 23 November 2026). No hold and no price on any button. The header has at most two buttons, both for the batch: "Dàn dựng N kịch bản" (or "Cập nhật N dàn dựng" when all of them are outdated) for every unstarted script that needs staging, and "Tạo N video →" for the ready scripts not yet committed (outline while something still needs staging). When every ready script is already committed it reads "Xem video →".
- **"Tạo N video" is free**: it commits those scripts and opens the Video step. If the ready check finds something to fix, its dialog opens first and its button commits what can be made, with no hold and no price. Paying happens only on the Video step, where each committed video shows its own hold with the price and the header holds them all.
- **The "one video first" nudge is not on this step.**
- **The Thiết lập bars are hidden pending a redesign**: no batch Quality bar on Dàn dựng; saving several videos is its own step, "Tải xuống" (see [Reviewing and fixing videos](VIDEO_REVIEW_DECISIONS.md)). Quality is set per video on its card.
- **Editing a scene by hand saves a wish** and marks the Dàn dựng outdated; several wishes are applied by one "Cập nhật".
- **"Sent to video" means committed from Dàn dựng, not paid.** The Video step lists only committed scripts; a committed script whose video has not started still shows on Dàn dựng, but is not counted in "Tạo N video".
- **Editing while a staging runs** stops that staging; nothing restarts by itself.
- **Deleting a scene** (23 November 2026): a scene carries words, so "delete" is one of two honest actions, named on a quiet trash button that shows on the scene's hover or keyboard focus while the Dàn dựng can be edited (video not started; ready, or outdated only by wishes). A scene that shares its line with other scenes offers "Gộp vào cảnh trước" ("Gộp vào cảnh sau" on the first scene of the video): it saves a scene wish with a fixed sentence (`MERGE_WISH` in `src/shared/scene-actions.ts`), so the scene reads "Sẽ gộp vào cảnh trước" with "Hoàn tác" until one "Cập nhật" applies it with the other wishes. A scene that is its line's only scene offers "Xóa cảnh và lời thoại": it removes that line through the board's delete-a-line path, with the same rules, the same "Đã xóa lời thoại · Hoàn tác" toast (shown on this step too) and chat notice; the Dàn dựng then reads "Kịch bản đã đổi". The button is hidden when neither is safe: the last spoken line, or a line that cannot be matched to exactly one script line. No confirmation, because both can be undone. Reordering scenes is not offered, because scene order follows the dialogue; adding scenes is not offered either. The chat agent is told to merge with the same sentence through `direct_video`.
- **A series without a Bối cảnh photo stops at Dàn dựng** (25 November 2026; `src/shared/series-place.ts`). Staging needs the place, so without one the step shows "Series chưa có bối cảnh" and its one button is "Thêm bối cảnh", which picks or creates a place over the same screen; the Kịch bản button and the card menu lead there, and the chat gets the same message. The main process refuses too. Before this, the app wrote a plan of plain speaking shots without the director and showed it as finished; such an unstarted plan now counts as not staged and is made from scratch. Started videos are unaffected. Planned replacement, not built: the app makes the place itself when the user gives none.

Known gaps: once "Cập nhật" starts, the old scenes are replaced by the progress steps, and a stopped update leaves the script without a Dàn dựng until it is run again; a missing character is checked before paying, not before staging.

## Stacked versions (9 December 2026)

Decided by the owner. Operators make variants and new versions of a script to explore an idea, then choose one to make into a video. They almost never make videos from two versions of one script, so the board shows each script's versions as one stack and only the chosen one goes on to Dàn dựng and video.

- **A family** (`stacksOf` in `src/shared/versions.ts`): a script, its variants, its copies and new versions, and theirs, followed up to the first script with no parent. A deleted or missing parent still links its children.
- **The top**: the version the operator picked, unless a member of the family was made after the pick; then the newest member. So a new variant or new version comes to the top by itself, also while it is being written.
- **Gộp các bản**: one toolbar button shared by Kịch bản and Dàn dựng, on by default, remembered on this computer. It shows only when some script has two or more versions. Folded: one row per script on both steps, showing the chosen version. Unfolded: every version is its own row on both steps, for comparing them.
- **"2/4"** (`VersionControl`): after the title of any script with more than one version, on rows of both steps and in the opened script and video. It opens the list of versions ("Bản 1", "Bản 2"… with the length on Kịch bản, the price or "Đã tạo video" on Dàn dựng); picking one makes it the chosen version. `[` and `]` on a row do the same.
- **A new version shows itself**: Nhân bản moves the opened script to the copy ("Đã nhân bản từ #1" with "Về #1"); Tạo biến thể and Tùy chỉnh keep the view, show "Đang viết bản mới" in the opened script, then "Đã tạo #15" with "Mở" (on any step).
- **Numbers do not change.** Each card keeps its own `#N` (see below), so the chat's numbers still match. A stack shows the number of the version on top; "‹ 2/3 ›" shows each version's own number. The chat's `#` picker still lists every script.
- **Hidden versions cannot be selected.** Turning stacking on drops them from the selection. When the board is asked to show a script under a top (open, focus after an edit or undo), that script becomes the pick.
- **What is left out while stacking is on**: a version that is not chosen is not a row on either step, so it is not in the selection, the batch total, the budget meter, "Dàn dựng N kịch bản", "Tạo N video" or the step counts (the owner, 9 December 2026, late; before, Dàn dựng kept hidden versions that had a dàn dựng). A made video of a version that is not chosen stays reachable through "2/4" and on the Video step.
- Outside agents name scripts themselves, so stacking does not change their tools.

## A script's number is its identity (9 December 2026, night)

The operator, the assistant's log and outside agents name scripts by number ("sửa #7"). Until now the number was the card's place on the board, so "Nhân bản" and a hand edit saved as a new version (both placed right after their original) moved every later card down one, and hidden versions in a stack took numbers too. A number that moves can point the next edit or the next paid video at the wrong script.

- **Given once, never changed.** A script gets the next unused number in the session when it is created, saved with it (`number` on the script in `board.json`, given by `numberScripts` in `src/shared/board.ts` on every board write). Deleting a script does not free its number. Copies and new versions get new numbers; moving a card by drag, pinning, deleting or undoing changes no number. Where a copy or version sits (beside its original, in its stack) is a separate matter.
- **Existing boards** are numbered once when read, in the order the board showed them (pinned first, then the rest, deleted scripts after), so old chat logs still point at the same cards; the numbers are saved with the next board write.
- **Everywhere the same number**: cards on Kịch bản, Dàn dựng and Video, the download list and file names, the chat's chips and log lines, the ready check, the budget meter and `read_prices`, and every tool that takes or returns a number. A tool given a number that does not exist says so and names the closest scripts by number and title (`scriptsByNumber` in `src/main/script-numbers.ts`) instead of guessing. The numbers can have gaps.

## Copying a staged script (9 December 2026, night)

"Nhân bản" used to stage the copy again (`carryToCopy` set the original's shot list as the basis and started a dàn dựng), so the operator saw "Đang dàn dựng" for work they did not ask for; with the real director that ran on their Claude for about a minute per copy, and fell back to a full staging whenever the carried plan did not read cleanly.

- **A copy with the same text carries the staging as data**: same scenes, same price, "Đã dàn dựng", no director run (`stagingCarriesAsIs` in `src/shared/copy-job.ts`). It needs the same spoken lines, product and place, no wish waiting to be applied, and the same models; the shot list file is shared so a later small edit restages cheaply. Also when the original's video is already made.
- **Otherwise the copy shows "Chưa dàn dựng"** and nothing starts; its wishes and the shot-list basis are kept for when the operator stages it. Once the copy's text is edited, its staging is outdated like any edited script.
- The assistant's `copy_script` does the same. A hand edit saved as a new version starts nothing. "Tạo bản khác" (another take on a new speaking model) still stages its copy, because the operator asked for that video and the scenes depend on the model.


Checked in the built app on a copy of the 13:22 data (fixture media, the operator's own Claude): the old board read with the numbers it showed before (#1 to #13, the 5-version stack on #8, the chat's "#13" still the same card). "Nhân bản" of #1 to #3 gave #14 to #16 in about 0.2 s, each "Đã dàn dựng" with the same scenes, models and plan as its original and no director prompt in its folder. A hand edit of #4 (video made) saved as #17 on top of its stack; deleting #10 and pinning #13 changed no number; the pager on that stack shows each version's own number. Through the outside-agent bridge, `read_scripts` for #10 named #8, #9 and #11 instead of guessing. The board has no drag to reorder cards (dragging a card attaches it to the chat); pinning is the only way order changes.

## One opened video, three parts (10 December 2026)

The owner opened a script that already had a dàn dựng and a video and had to go to each step and find the same video again. The operator's own records showed the same: most moves inside a batch are between Dàn dựng and Video, and each one landed on a list. Videos run up to 3 minutes 30 seconds (about 50 lines and several dozen scenes), so the three parts of one video are not stacked on one page: one part shows at a time and scrolls by itself.

- **Three tabs in the opened video's header**: Kịch bản, Dàn dựng, Video (`VideoParts` in `src/renderer/src/components/video-parts.tsx`, `partOpens` in `src/shared/video-parts.ts`). They sit in the same place on all three parts, before ‹ ›, and switch the part of the same video. Every card in the Video list carries them too (the owner landed on a card there and found no way back to its script or dàn dựng), in place of the lone "Dàn dựng" button. A part the video has not reached is greyed (Video before the video is sent). A spinner marks a part being made, red a part that failed.
- **The step bar stays the batch's.** It always goes to a step's list. A first version made the step bar keep the opened video instead of adding tabs; the owner tried it and could not find how to reach the dàn dựng, because nothing on the screen said the bar had changed, so it was replaced the same day.
- **Back and next.** The back arrow and Esc return to the list of the current step; ‹ › and ← → move to the previous or next video of that step.
- **One header for all three parts** (`OpenedHeader`). The owner saw the tabs move when he switched parts, because each part had its own frame. All three now use the same full-width header: back arrow, number and title, the part's own status and button, the tabs, ‹ ›, the menu. The tabs sit at the same point on every part. Under about 576 px of header width ‹ › hide (← → still work).
- **Batch buttons only on the lists.** While one video is opened, the top bar shows no budget, no "Dàn dựng N kịch bản", no "Tạo N video" (the owner saw them beside a single opened video and read them as that video's). The opened video carries its own button instead: Kịch bản has the hold to make this video (or "Thêm bối cảnh"), Dàn dựng has "Tạo video", Video has "Tải xuống". The opened script has no "Dàn dựng" button: the Dàn dựng tab is beside it and leads to the same thing.
- **A video with no dàn dựng yet** still opens on Dàn dựng: the page shows "Chưa dàn dựng" and one "Dàn dựng" button in the middle.
- **The Video step can open one video** (`?video=`): a card's title opens it alone. The list of cards stays for the batch.
- **Links name the video.** Status labels in the lists and "Sửa video" on Tải xuống open that video instead of a list scrolled to it.
- **Long scripts.** The opened script's header stays in view while the lines scroll.

Checked in the built app on a copy of real data (fixture media): the three tabs on a made video in each part; an unstaged video with Video greyed and Dàn dựng opening its "Dàn dựng" button; the step bar going to lists; ← → and Esc; a 52-line script with the header in view. The tabs were measured at the same point on Kịch bản, Dàn dựng and Video at 1800, 1440 and 1280 px window width with the chat open; at 1100 px with the chat and the sidebar both open the opened script's header is wider than its column. Not seen: several made videos stepped with ‹ › on the Video step, a new take made from an opened video, "Sửa video" from Tải xuống, the spinner and red states of a tab.
