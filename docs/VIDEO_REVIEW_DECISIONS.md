# Reviewing and fixing videos

Updated 10 December 2026 (Tải xuống uses the shared table; the series page shows "Ghi nhớ" as a tab).

## Fixing a video after seeing it — agreed with the owner and built, 13 November 2026

Driven end to end in fixture mode on a copy of the real data, with the real chat on Claude. **No fix has run live yet**, so how a remade shot or still actually looks is unproven. Code: `src/shared/video-fix.ts` (pure, tested), `src/main/video/runner.ts`, `src/main/video/look.ts`, chat tools in `src/main/chat/tools.ts`, `src/renderer/src/components/videos.tsx`.

### Who and why

Content staff spending company money, not directors, judged on accepted videos per hour and cost per accepted video. A bad video has three exits: accept it, throw it away, or fix it. Throwing away costs a whole video and no effort, so a fix is only worth offering if it costs less than a new video and takes under a minute. Hence the rule: **the operator says what is wrong in one sentence; the app answers with what it will make again and the price; only the changed parts are paid for.**

### The price follows what changes

| What is wrong | What is made again | Rough cost |
| --- | --- | --- |
| One shot glitched (odd mouth, hands, expression) | That shot | $0.10–0.25 |
| An action or object is not shown; wrong kind of shot at a moment | One new still, moved locally | About $0.12 |
| A character looks wrong everywhere (direction, outfit) | Their still and all their speaking shots | About half the video |
| Voice wrong (pronunciation, tone) | Voice and every shot; stills stay | Nearly full |
| Words of a line wrong on a finished video (same speaker, same place) | The speech clip of that line, in place ([below](#changing-the-words-of-a-finished-video--agreed-with-the-owner-and-built-8-december-2026)) | About one clip |
| Lines added, removed, moved or given to another speaker | A new script version ([scripts to videos](VIDEO_COMMIT_DECISIONS.md)) | Full |

The operator never classifies the problem. The chat does, and code computes the price.

### Rules

1. **Picture fixes happen in place.** One script stays one card with one video. Since 8 December 2026 a change to the words of existing lines of a finished video also happens in place (below); adding, removing or moving lines, or another speaker, still makes a new version. This narrows the 12 November rule "a new version reuses nothing": that rule existed because a re-voiced line sounds different, which does not apply when the voice is unchanged.
2. **The old video stays until the new one is ready**, playable on the card while the fix runs.
3. **"Bản trước"** swaps the video with the cut before the last fix, free, and "Bản sau" swaps back. A stopped or failed fix can be abandoned the same way. Nothing is deleted; one earlier cut is kept.
4. **Two ways in.** Click a shot on a finished video: "Giữ để làm lại" with its price (no words needed), or "Nhắc trong chat" (puts "Cảnh N: " in the composer). On the card, "Sửa video" references the whole video and opens the chat (13 Nov: renamed from "Nhắc trong chat" so the label names the outcome; while a video is still being made it stays "Nhắc trong chat"). Hovering a pickable shot shows "Làm lại", so the click is discoverable.
5. **The chat proposes, the operator holds.** A proposal is a card in the chat: one line saying what changes, how much is made again, the price, and a hold button (a plain button when free). The chat never spends. A proposal is spent once used and goes stale when the video changes.
6. **This video, and later ones.** Every piece of video feedback ends with both paths in one short reply: the fix for this video (rule 5) and one question, "Chỉ video này", "Cả series" or "Mọi series". A series or all-series answer saves a [learned preference](#learned-preferences-ghi-nhớ--agreed-and-built-13-november-2026) (since 13 Nov; before, it was appended to the series direction).
7. **One pause, on a video made on its own.** A planned video made by its own button stops after the stills: status "Xem cảnh chính", larger stills, and "Giữ để tạo video" with the remaining price (the first hold is "Giữ để tạo các cảnh chính", priced to the pause). Fixes at the pause cost only the still. The batch button never pauses.
8. **Keeping a video teaches the series.** Downloading a video counts as keeping it. Its generated character stills are saved as the series' look and reused by later videos (free, same faces and seats), unless the automatic check complained about them, or the character or place was edited since. A correction from the operator always generates a fresh still. The same marker ends the pause for the series. Since 25 November 2026 videos made from a staged plan use the series' material instead ([series material](SERIES_MATERIAL_DECISIONS.md)): filed when a video finishes, not when it is downloaded; the look described here remains only for videos made without a plan.
9. **Costs never go down.** Parts a fix replaces stay in the video's total.
10. **The chat never names providers or models**; it describes what they do. It says before any spending when something is not possible yet.
11. **Every proposal is logged** to `feedback.jsonl` in the data folder (the operator's words, the changes, the price), so repeated complaints can become built-in [directing rules](DIRECTING_RULES.md). The chat also reads the series' latest lines, to notice a repeat.

### What a fix can change

| Change | Effect |
| --- | --- |
| Redo a shot | The same shot again; optionally with a new direction. A wide or detail shot remakes its still. A product's own photo cannot be remade. |
| Redo a still | A character's or the scene's still again with a correction, and every shot made from it. |
| Re-plan a line | Different shots during one dialogue line. The words must be reproduced exactly and split only after punctuation; identical shots are reused. Since 13 Nov it can also add a hold (1–2 s of silence after the line, on its last shot; 4 s in all): that shot is made again with the silence, and every later shot and subtitle moves for free. |

### Not possible yet (the chat says so)

Re-planning a line once speech exists (refused with "Chưa sửa được phần lời nói của video"). Changing its words is possible on a finished video since 8 December 2026 (next section).

Since 4 December 2026 a speaking clip can be made again without changing its words (fixture mode only so far). Redoing a speaking shot remakes its line on the chosen speaking model; redoing a character's still remakes every line spoken on it. Only those clips are paid. The other lines are not asked again: their raw clips are gone from a finished video ([disk space](STORAGE_DECISIONS.md)), so the new dialogue file is joined from the previous dialogue file and the new clip (`dialogueBefore` and `withSpeechRemade` in `src/shared/video-fix.ts`, `dialogueCuts` in `src/shared/speech.ts`). Every later shot and subtitle moves for free, and "Bản trước" goes back. A video whose saved speech positions do not add up to its dialogue file is refused ("Lời nói của bản này dựng theo cách cũ nên chưa làm lại được").

Characters walking or standing up; detail shots with real motion (they are a still with a slow push-in); two people speaking in one shot; correcting a subtitle on its own (subtitles are timed from the voice's own text); music.

### Changing the words of a finished video — agreed with the owner and built, 8 December 2026

Built and checked in fixture mode only; not yet used by an operator. One paid proof of 7 December (one clip re-spoken with new words, owner listened 8 December) showed the fix can work; it did not show why the old words were misread.

**One video has one set of words.** The voice, the subtitles, Kịch bản and Dàn dựng always show the words of the video in use. Changing the words of existing lines of a finished video is a fix in place, like "Làm lại": same script, same number, no "bản 2".

- **Where.** The redo bar of a scene has a field with the whole line (not only the scene's part). Unchanged words give the plain redo. Typing saves a draft on the video (free; it changes nothing else and survives leaving the screen). Emptying the field or typing the current words removes it. A draft is kept only while the line still reads what it was written against (`wordDrafts`, `src/shared/line-words.ts`).
- **Several lines.** One hold remakes every line with a waiting draft; the price is the sum; the scenes made again are marked "Làm lại" and listed on the bar.
- **The hold.** In one write the current video becomes "Bản trước" (its cut now keeps the lines), the new words go on the video, the drafts are cleared and the request is marked. Then the script takes the video's words (`followVideoWords` in `src/main/board.ts`, also after "Bản trước"/"Bản sau" and on start), without a new version, a restage or an outdated mark.
- **What is made again** (`change_words` in `src/shared/video-fix.ts`). The new words are shared out over the line's scenes: unchanged words stay with their scene, changed words go to the scene they were in, words added exactly between two scenes go to the scene before, and the result must split after punctuation as any plan (`splitLineWords`). Only speech clips whose words changed are remade, on the same picture, voice and model pick unless another model is picked in the bar; their length is asked from the new words, never from the old clip. A note saved on the scene by an earlier redo is not carried over. A line read by a voice model remakes only the reading; a model whose voice is replaced remakes the clip and the replacement, both priced.
- **Silent scenes inside the line.** No clip is sped up or slowed down. A silent provider clip keeps its clip and is placed again for free while its estimated new place fits; if not, it is made again inside the price. If it turns out shorter only after the new speech arrives, it holds its last frame and the scene gets the note "Lời mới dài hơn cảnh này nên cảnh dừng hình ở cuối, hãy xem lại cảnh này". The price on the hold is the most that is spent.
- **Refused.** Unknown or empty line, unchanged words, a line without speech, words no model can say in one clip, words that cannot be split where the scenes change, a video not finished (including the "Xem cảnh chính" pause, which keeps today's behaviour), packed or made the old way.
- **Kịch bản and Dàn dựng never spend.** In Kịch bản the editor of a line of a finished video says "Đã có video"; Enter is "Sửa trên video" (keeps the draft and opens the scene on the Video step with the bar open), the quieter "Lưu thành bản mới" is the earlier behaviour. A line with a waiting draft shows "Chờ làm lại", which opens the scene. In Dàn dựng the words of a scene open the same editor with the whole line.
- **Chat and outside agents.** `change_words` is one of the fix changes of `propose_video_fix` (card "Đổi lời câu N", "Làm lại cảnh …") and `fix_video` (quoted, started only with the quote, within the daily limit). `draft_line_words` saves a draft exactly as the bar does and answers with the scenes and the estimate; `read_video` lists waiting drafts.
- **Costs and recovery** are those of any fix: the new clip is a charge on the same video, the replaced clip counts under "Làm lại", download marks are cleared, and the request marks, attach after restart, one automatic retry, stop and free local retry all apply.

### Open

- A remade shot uses the same still, so it should match its neighbours. Untested live.
- Reusing stills across videos of a series is untested live.
- The make button's estimate does not know yet that a series with a kept look needs fewer stills.
- Videos made before shot plans can be fixed too, but their old clips were cut slightly differently, so lips may be off by a fraction of a second after a fix.
- Whether "downloaded" is the right meaning of "kept".
- The failed attempt row ("Tính cách sửa…" with a warning mark) shows when the chat corrects its own proposal; consider hiding it.

## Learned preferences ("Ghi nhớ") — agreed and built, 13 November 2026

Results should improve with use: what an operator says they like or dislike is kept and applied to later scripts and videos. Code: `src/shared/notes.ts` (pure, tested), `src/main/store.ts`, chat tools `list_notes`, `save_note`, `remove_note` in `src/main/chat/tools.ts` (they replace `save_series_direction`; old transcripts keep their saved row labels), rules in `src/main/chat/runtime.ts`, `src/renderer/src/components/notes-list.tsx`. Built and driven in fixture mode only; the chat's judgement (when to offer, area, wording, duplicates) needs the real chat.

- **A note** is one short sentence in the operator's language, saying what to do, with an area (`script` wording and story, `picture` look, staging and shots, `voice`, `editing` pacing, holds, subtitles), a scope (this series, or every series), when it was saved, and where from (session, script, the operator's own words).
- **Storage.** Series notes on the series, all-series notes in the workspace. The series' direction (`guidance`) stays the operator's own text; nothing was migrated.
- **Who reads what.** The script writer (new scripts, variants, rewrites, the routing step) gets `script` and `voice` notes; voice generation itself takes no instructions, so voice notes act through wording and punctuation. The director gets `picture` and `editing` notes, next to the series direction. The chat itself gets every area, since it writes fixes and edits scripts. All-series notes come first, then the series'. Notes only reach the director when the series has a place (without one the plan is rules only, as before).
- **Cap.** 30 notes per scope. At the cap a save is refused and the chat asks which note to drop or replace. Saving the same sentence again, or passing a note's id, replaces instead of adding.
- **Ways in, all through the chat.** (1) The operator states a lasting preference or says "nhớ…": the chat asks the scope once with choices and confirms in a few words. (2) After every fix proposal, one question: "Chỉ video này", "Cả series", "Mọi series". (3) Feedback this video cannot get yet is still saved when the writer or director can follow it next time ("Cả series", "Mọi series", "Không lưu"); when nothing can follow it (real motion in detail shots, two speakers in one shot, subtitles alone, music, which side someone sits on) the chat says so and saves nothing. (4) The chat reads the series' last 8 lines of `feedback.jsonl`; a complaint seen before is named as a repeat. A prompt rule, no classifier.
- **Before saving**, the chat lists the notes and replaces a duplicate or contradicting one.
- **Seen and edited** on the series page (the "Ghi nhớ" tab, with the count when there are notes and "Chưa có ghi nhớ." when there are none: text, area, click to edit, × removes) and in Cài đặt ("Ghi nhớ cho mọi series", shown only when there are notes). Remove is immediate and has no undo: neither screen has an undo pattern.
- **Out of scope:** learning across customers, rules extracted without the operator's yes, changing built-in directing rules.

Open:
- Every video complaint now ends with the remember question, including one-off glitches (a bent mouth) where there is nothing to remember. Owner's call (13 Nov); watch whether it annoys.
- Seats are fixed by who speaks first, so "Bà luôn ngồi bên trái" cannot be followed; the chat refuses it. A writer rule ("Bà speaks first") would make it work.
- Whether 30 per scope is the right cap, and whether notes need a per-batch on/off.

## Another quality level for a finished video — removed 25 November 2026

"Thử chất lượng khác", the version tabs and "Dùng {level} cho N video chưa tạo?" are gone with the Quality levels ([scripts to videos](VIDEO_COMMIT_DECISIONS.md), "Models, named"). No new versions are made. A video saved with versions shows the version that was in use; the others stay in its `job.json` (`takes`) and their files on disk.

**Videos made the old way (voice first, then lip sync).** A finished one stays to watch, save and see its cost; it cannot be fixed ("Video làm theo cách cũ" where the models row would be) and its "⋯" menu has "Tạo lại video": a fresh video for the same script (staged, then the usual hold), the old `job.json` kept as `job-cach-cu.json` and new files written under a new revision so none of the old ones is overwritten. An unfinished one was reset on load to a fresh, not-started video, files left alone.

## Saying what to change on a redo, and subtitles on or off (30 November 2026)

Asked after the test round of 28 November.

- **A note on a redo.** Picking a scene opens the bar with a one-line field, "Muốn đổi gì? (không bắt buộc)", above "Giữ để làm lại". The note goes to what is made again: the picture when the redo draws it again, the clip (and its speech) when the video model makes it again, added to the prompt as a correction to follow exactly. It stays for later redos until a new note replaces it and never changes the price. Empty means a plain redo. A failed scene goes through the same bar ("Thử lại" selects it, then "Giữ để thử lại"). Since 4 December 2026 the bar also chooses what is made again, "Video" (the clip, from the same picture) or "Hình ảnh" (the picture and everything made from it), and the model for it, each with its price ([AI models](MODEL_DECISIONS.md)); this replaces the earlier limit that a wish about the picture needed "Sửa video" in the chat.
- **Subtitles per batch.** The Video page has a quiet strip of settings at the top: "Phụ đề" (on by default, stored on the session) and the series' "Mô hình" ([AI models](MODEL_DECISIONS.md)). Switching it re-assembles every finished video of the batch on this Mac, free, while the old cut stays playable; videos still being made pick it up at assembly. It is not a fix: no "Bản trước", no cost, and a failed re-assembly leaves the old video intact. Videos made the old way are left as they are. Code: `src/shared/recut.ts`.

## Step 4 "Tải xuống": watch, select, save — built 3 December 2026

Replaces the "Tải video xuống" dialog of 20 November. Code: `src/shared/download.ts` and `src/shared/video-export.ts` (pure, tested), `pickVideos`, `setPickedTempo` and `saveFinals` in `src/main/video/runner.ts`, `src/main/save-folder.ts`, `src/renderer/src/components/download-step.tsx`, `download-player.tsx`, `download-fullscreen.tsx`. Driven in fixture mode on a copy of the data with real key and mouse input; saving was run with the folder picker stubbed. Not seen: a real batch of 30, and a fix clearing the marks in the running app (unit-tested). The faster selection, the batch folder, the remembered folder and the speed for all ticked videos (below) were driven the same way; the real folder picker and Finder opening were not seen.

### Why a step of its own

Deciding which videos to keep is a different job from making and fixing them, so it does not sit in the Video page's settings strip, and nothing is fixed from here. The old dialog listed titles, and titles in a batch are often the same: the only way to tell videos apart is to watch them. So the step is built around a large player, and a batch is judged with two keys: → to watch the next one, Enter to keep it and go on.

Two earlier designs were dropped: pass/fail marks with filter tabs on the Video page, and a full-window viewer whose "Chọn" and "Bỏ qua" both moved to the next video (a double-click could select the wrong video). Enter moving on is safe where those buttons were not: a key press does not double, key repeat is ignored, and a mouse click never moves.

### The screen

- **Entry.** A fourth step in the session's step row, after "Video"; disabled until one video is finished. The Video page's toolbar button is gone; a card's own "Tải xuống" stays for one video.
- **Top right.** In a row of their own, so the player and the table start on one line: the save folder once one is remembered (a quiet folder icon and the folder's name, full path on hover), "Tốc độ" for every selected video, "Chọn tất cả" / "Bỏ chọn tất cả", and "Tải N video" ("Tải video", disabled, when nothing is selected).
- **Left: the player.** One video is always the current one. The player is phone-sized: at most 340 px wide, 38% of the step, and what the height allows at 9:16 with the controls under it. Under it: the number, the title with its version, a full-width button "Chọn" (outline) that becomes "Đã chọn" with a check (filled blue) once selected, one line with the speed of this video ("Tốc độ", the same menu as on the Video page, so the saved file takes that speed) and "Sửa video" (opens this video on the Video step), and one quiet line of keys: `←` `→` Chuyển video, `Enter` Chọn.
- **Right: the table.** The shared table of the session's steps (`VideoTable` in `src/renderer/src/components/video-table.tsx`), one row per finished video in board order: number, title, length, "Đã tải" once saved, and a tick box. The row of the current video sits on a grey ground; no ring. This pane scrolls by itself, so the player stays in place.
- **One look for "selected".** Blue: the ticked box on a row, and the filled "Đã chọn" under the player, the same blue as "Tải N video". Blue means selected and nothing else; "now showing" is the grey ground.

### Rules

- **Nothing selected at first.** The app does not decide for the operator; "Chọn tất cả" is one click.
- **Sound.** Arriving never plays anything. A video plays, from the start and at its tempo, only when the operator moves to it (a row, ← →, Enter, the arrows in the large view). The step opens on the first video not saved yet.
- **Enter selects and moves on.** Enter switches the current video's selection, then moves to the next video, which plays as with →. On the last video it switches and stays. Holding the key down does nothing more.
- **A click never moves.** "Chọn" / "Đã chọn" and a row's tick box change the selection of that video and nothing else; ticking a row's box does not change the current video. A click elsewhere on a row makes it the current video and does not select it.
- **Shift-click selects a range.** Shift-click on a row (anywhere on it or its box) sets every video from the anchor to that row, both included, to one state, in one step, without changing the current video. The anchor is the row last ticked by a click (a box click, or the end of the last shift-click); before any, it is the current video. The state is what that click left the anchor at; with no clicked anchor, selected. Shift-click does not select text. Code: `pickRange` in `src/shared/download.ts`.
- **Keys.** ← → previous and next, Space play and pause, Enter select and move on, F the large view, Esc leaves it. They do nothing while the operator types (the chat is beside the step) or another dialog or menu is open. After Tab has moved the focus onto another button, Space and Enter belong to that button.
- **Large view.** Fills the app window, same keys, the same "Chọn" / "Đã chọn" button as a pill under the video, with the line of keys under it; entering and leaving keeps the playhead, and only one player exists at a time.
- **Speed for many.** "Tốc độ" in the top row sets the speed of every selected video at once; the main process checks them all before changing any. It shows the speed when all selected videos share one, and only "Tốc độ" when they differ; disabled when nothing is selected. The speed under the player stays, for one video.
- **Selection and "saved" belong to the cut.** `picked` and `savedAt` are stored on the job's current cut. A fix, a fresh assembly or a remake clears both; "Bản trước"/"Bản sau" bring back the returning cut's own marks; switching subtitles or tempo keeps them. Only a finished video can be selected.
- **Saving.** The main process saves what is ticked at that moment (the screen sends no list). The first "Tải N video" opens the folder picker ("Chọn thư mục lưu video"); cancelling changes nothing. The chosen folder is remembered for the whole app (in `settings.json` of the data folder) and later saves go straight into it; when it is gone or cannot be written to, the picker opens again. The folder button in the top row opens the picker and remembers the new choice without saving. Each save goes into a folder of its own inside it, named after the series and the day (`Trà đạo 2026-12-03`; the session's name when the series has none), made when missing and reused the same day. Files are copied as `02 Title.mp4`; nothing is overwritten (a taken name gets " 2", " 3", …, compared ignoring case and accent encoding). The series look is joined as for a single download. A saved video gets the time in `savedAt` and loses its tick, but only if the cut that was copied is still the current one (a subtitle switch in between keeps the cut). All saved: the batch's folder opens in Finder. Some failed: "Chưa lưu được: #3, #5" and those stay ticked, so the button retries just them. A saved video can be selected and saved again.
- **What is recorded.** Activity events `video-picked` and `video-saved`; columns `picked` and `saved_at` in the cost report's `videos.csv`; statistics "Video đã tải" (of the videos finished in the period, how many are saved) and "Mỗi video đã tải" (all money of the period divided by those saved videos; a video finished earlier and saved now is not counted). A download is a useful signal, not proof that the video was accepted.

## Earlier concepts (10–12 November prototypes)

The prototype-era review concepts that are not built yet (a quality marker, remove with undo, timestamp references) are tracked as open work in the owner's private task list. Where they differ from the sections above, the sections above win.
