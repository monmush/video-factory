# Series setup

Updated 25 November 2026 (the direction became a structured record the app drafts and the operator confirms; see "Direction"). Earlier: 19 November 2026, to match the app. The earlier conversational setup (rough idea → sample script → sample video → approve series, with a context sidebar) is superseded. This document also owns the workspace shell, since it frames the series and session screens.

## Series as a saved record

Built in the app; the owner is still to review the flow.

- **A series is a record, not a conversation.** Fields: name, the description typed at creation (`guidance`), the direction drafted from it (`guide`, see "Direction"), and characters, products and Bối cảnh chosen from the shared library. It works like a Claude Project: saved context every session inherits.
- **A session is the conversation.** Each request typed on the series page starts one session with its own scripts, videos and chat. The request becomes the first chat message.
- **No setup gate.** "Tạo series" is one plain page: optional name, a description and asset pickers. The app reads the description back as the direction; the series is usable at once, also while that runs. The first session doubles as the sample. Nothing is saved until sent.
- **Chat edits the record, it does not hold it.** Direction is edited on the series page, and the chat can save a correction into it (see "Direction"). Other lessons from the chat are kept as separate [learned preferences](VIDEO_REVIEW_DECISIONS.md#learned-preferences-ghi-nhớ--agreed-and-built-13-november-2026), listed under "Ghi nhớ" on the series page. Changes apply to future sessions only; existing scripts and videos change only when explicitly targeted, never by automatic paid regeneration.
- **Delete** asks for confirmation, removes the series and its sessions, and moves their media folder to the Trash. Library assets are untouched.

## Direction ("Định hướng") — 25 November 2026

Built 25 November 2026 on the owner's request; tried in the built app with the user's own AI on three real descriptions and one batch of two scripts. No video was made from it yet.

**Why.** Operators describe a series in two or three rough lines. That text went unchanged into the writer's and the director's prompts, and three things followed in the saved test sessions: the writer's fixed rules imposed one format on every series (a wise idea and a laugh, the product named once), nobody saw how the app understood the description until scripts came out, and corrections made in a session were lost for the next one.

- **The description stays free text.** No form and no template to fill in. A structure is asked of the app, not of the operator.
- **The app reads it back.** The user's own AI turns the description, the chosen assets and the series' saved "Ghi nhớ" into a short direction: Nhân vật (who each character is and how they address each other), Câu chuyện, Giọng điệu (sample lines copied word for word), Câu kết, Hình và nhịp, Tránh, Khác, plus two settings, Sản phẩm (Không nhắc, Nhắc tự nhiên, Giới thiệu cuối video) and Độ dài. What the description states is kept in full; of what it leaves out, only what every script needs is filled in, marked "Tự điền". It also proposes a short series name when none was typed.
- **At most two questions, as buttons**, only where the answer changes the scripts and cannot be guessed (forms of address, the relationship, where each video ends). An option carries the whole new text of its line.
- **A missing character is said, not guessed around**: "Mô tả có 2 nhân vật, mới chọn 1", under the series' characters on the series page, where the + adds one.
- **Never a gate, never paid.** The prompt box works while the direction is read; a request sent meanwhile waits for it. The draft runs only on the user's own AI (a deterministic stand-in in fixture mode, nothing with a paid text AI). A series created before this gets its direction the first time its page opens.
- **Confirm once.** Until the operator presses "Xác nhận", the direction on the series page is drawn as a card, and the lines, the product rule and the length the AI filled in carry a "Tự động" tag. Editing a field there saves that field but does not confirm the direction. After "Xác nhận" the card border, the tags and the button go away; every part, the product rule and the length stay editable on the page.
- **The writer and the director read the direction, not the raw description** (`directionText` in `src/shared/series-guide.ts`). The writer's rules are composed from it (`src/shared/writing-rules.ts`): the default "one idea, one highlight" applies only when the direction states neither a story nor a tone; the product line follows the series' product rule and is absent for a script without a product; the last line follows "Câu kết" when there is one; idioms are optional. In a series whose rule is "Không nhắc", new scripts get no product unless one is named or the series' product choice (the "Sản phẩm" chip in the prompt box, 9 December 2026) names one. Otherwise the choice decides first: one product for every new script, or none; with no choice, a series with products gives every new script one of them (see "Sharing products across new scripts" in [the script board](SCRIPT_BOARD_DECISIONS.md#product-per-video)).
- **Length is the series' value**, 45 seconds unless the description says otherwise; a length named in a request still wins for that request.
- **Words follow the voice.** Each character is listed with its voice text; when that text names a region the writer keeps to that region's words ([voices](VOICE_DECISIONS.md)).
- **The chat saves a correction to the series.** When a correction to a script is about what the series is (address, roles, kind of story, tone, product, ending, length) the chat applies it, then asks once "Lưu cho cả series?"; "Cả series" rewrites that part of the direction (`update_series_direction`). Anything else, and "Mọi series", stays a "Ghi nhớ". Existing scripts and videos never change.

Code: `src/shared/series-guide.ts` (record and rules, tested), `src/main/series-guide.ts` (the draft and its prompt), `src/renderer/src/components/series-direction.tsx`.

Not done: example series to start from, a length control on the prompt boxes, the voice shown beside each character in the direction, drafting again after the description changes (the description is not edited after creation). Not yet seen: the chat's "Lưu cho cả series?" with real AI, dark mode, and any video made from a drafted direction.

## Reference images live in the library

A place or look the operator likes is saved as a "Bối cảnh" asset (images plus a description of the space; the AI description skips people and products), then chosen by the series like characters and products. Reason: the approved courtyard pack is reused across series, and one copy keeps edits consistent. Images dropped on the new-series composer open as a new Bối cảnh and are added to the series on save. Styles ("Phong cách") may follow the same pattern if mood references turn out to differ from places. Editing a shared asset must not silently change approved work. Changing which place a series uses no longer touches a started video ("A video keeps its place" in [video generation](VIDEO_GENERATION_DECISIONS.md)); still open: editing the photos of a place, character or product while a video that uses it is being made.

## Clean place photos

Built 13 November 2026, fixture mode only. A Bối cảnh's photos are what the image model sees as "this is the place" for every still, and it copies what it sees: one pilot place's photos show two people at the table and a lettered gift box, so stills redrew the box and the seating. Any customer can make the same mistake.

- **Check, free.** When photos are added to a place, and when a place whose photos were never checked is opened, the user's own AI looks at each photo: people? packaged goods for sale clearly in view? Since 4 December 2026 lettering that belongs to the place (a wall logo, a shop or office sign, posters, books, screens, plain jars and teaware) is never reported, and an unsure answer means nothing found: an office photo with the company's logo on the wall was being flagged as a lettered box, which is noise. The finding is saved on the photo (`placeCheck`, with the rule number it was made under) and not asked again; findings from an earlier rule are dropped on load and the photo is checked again, unless the user already chose to keep it. Like the still checks, it runs only live with Claude as the text AI; otherwise nothing is checked and nothing is marked. It never blocks saving. Code: `src/shared/place-check.ts` (pure, tested), `src/main/place-check.ts`.
- **Warning.** A flagged photo has a small mark and one line: "Có người", "Có bao bì sản phẩm" or "Có người và bao bì sản phẩm". Cleaning removes only what was flagged and keeps the place's signs and logos.
- **Clean version, paid.** "Giữ để làm sạch ~$X" (the still's per-image estimate, about $0.12) sends the photo to the image-edit model the stills use, asking it to remove what was found and keep everything else, at the original's aspect ratio. The result appears beside the original and is checked again; "Dùng ảnh này" puts it in the original's place (marked AI), "Bỏ" discards it. The original stays in the asset's folder (`original` on the photo) and "Dùng ảnh gốc" brings it back. Logged like other image calls (`clean-place-photo`). Fixture mode copies the photo for free.
- **Ready check.** A series place that still has a flagged photo is a warning (never a block) with "Làm sạch ảnh", which opens the place in place.
- Fixture testing: `HYAN_FIXTURE_PLACE_CHECK=1` (fixture mode only) answers every photo as showing people and packaging, except photos cleaned in fixture mode.
- **Not yet seen live:** whether the user's AI flags reliably (signs and small labels), and whether the image model really leaves the place untouched (furniture, light, framing) while removing people seated at a table. Compare each cleaned photo with its original before using it.

## Pictures of a place or character made by AI — 3 December 2026, redesigned 4 December 2026

Asked by the owner 3 December: until then a Bối cảnh picture had to be made in another tool and pasted in. The first design (3 December: a separate "Ảnh AI" block with its own text field, "Gợi ý", and "Phiên bản" with one in use) was found confusing: two text fields, and the make button far from the words it used. On 4 December the owner approved a new design after trying two clickable prototypes; it applies to Bối cảnh and Nhân vật, new and edit. Products keep their dialog.

- **One column.** "Tên" and "Mã gắn thẻ" on one row; "Ảnh" with four slots and a count (1/4); then "Mô tả". A character's dialog has two tabs in the header, "Hình ảnh" and "Giọng nói"; both stay mounted, so unsaved changes survive switching.
- **Four slots** hold uploaded and made pictures alike, four at most. An empty slot uploads (click or drop). The first picture is "Ảnh chính"; the others have "Đặt chính"; each has remove and "Làm mẫu"; clicking a picture opens it large. A character's pictures keep their angle tag ("Chưa gắn góc"). A place's pictures keep the place check under each slot ("Giữ để làm sạch", "Giữ nguyên", "Dùng ảnh gốc"), made or uploaded.
- **The prompt box is the description.** "Mô tả" is the asset's description, saved and read by the director as before; there is no second text field. Inside the box: "Ảnh mẫu" (uploads a reference that does not join the asset; hidden while a reference is attached), "Mô hình" (Tự động and seven models, each with its price for the task at hand), "Tỉ lệ", and on the right "Giữ để tạo ảnh" with the price. Placeholders: "Miêu tả bối cảnh để tạo ảnh, hoặc tải ảnh lên để AI viết mô tả" and "Miêu tả người để tạo ảnh, hoặc tải ảnh lên để AI viết mô tả".
- **The app picks the task** (`pictureTask`): no reference, text-to-image from the description; a reference, the edit endpoint (`pictureRequest`), with the description as what the picture should match and the chosen change; an empty description with a reference keeps the subject and reframes. The hold needs text or a reference, is disabled at four pictures ("Đã đủ 4 ảnh"), makes one picture per hold, and the picture goes into the next free slot.
- **Reference rules** (`src/shared/picture-composer.ts`). When the asset gets its first picture, the main picture becomes the reference; an existing asset opens with its main picture as the reference. It shows as a chip with a thumbnail and a remove button at the top of the box; the slot used is outlined. "Làm mẫu" picks another slot; removing the reference picture falls back to the main picture; a cleaned picture keeps the role. An uploaded reference stays until a picture is made from it, then the main picture takes over. With pictures and no reference the box warns "Không có ảnh mẫu: ảnh mới sẽ là một nơi khác." (or "…một người khác.").
- **Change chips** beside the reference, one at a time: a place "Góc khác", "Buổi sáng", "Hoàng hôn", "Ban đêm"; a character the known angles "Cận mặt", "Góc 3/4", "Toàn thân", and a picture made with one gets that angle tag. These replace the character's "Tạo thêm góc nhìn" panel: its prompt text per angle moved into `picturePrompt`, and its own channel (`assets:generate-angles`, `assets:estimate-angles`) and component were removed.
- **"Viết chi tiết hơn"** (sparkle, beside "Mô tả"): with text it rewrites the user's short text into a detailed, visible description for video generation, in the language the user wrote, keeping every fact given, with the pictures attached when there are any; without text and with pictures it reads "Viết mô tả từ ảnh" (the old "Tạo mô tả từ ảnh"). Same channel and provider rules as before (`assets:describe` with an optional `text`): the user's own text AI, a hold when that AI is paid. "Hoàn tác" restores the earlier text until the user types.
- **Models** (`PICTURE_MODELS` in `src/shared/picture-models.ts`; list prices read from fal 3 December 2026; kept in `LIST_UNIT_PRICE_USD` and the billed-units constants beside it):

  | Model | Text endpoint | Edit endpoint | From text | With a reference | 9:16 / 1:1 / 16:9 |
  |---|---|---|---|---|---|
  | GPT Image 2.6 (default, "Tự động") | `openai/gpt-image-2.6/sunburst/text-to-image` | `openai/gpt-image-2.6/sunburst/edit` | ~$0.035 | ~$0.045 | 864×1536 / 1152×1152 / 1536×864, quality high |
  | Nano Banana Pro | `fal-ai/nano-banana-pro` | `fal-ai/nano-banana-pro/edit` | $0.15 | $0.15 | `aspect_ratio`, 2K |
  | Nano Banana 3 | `google/nano-banana-3` | `google/nano-banana-3/edit` | ~$0.07 | ~$0.07 | `aspect_ratio`, 2K |
  | Nano Banana 2.1 | `google/nano-banana-2.1` | `google/nano-banana-2.1/edit` | ~$0.07 | ~$0.075 | `aspect_ratio`, 2K |
  | Seedream 5.5 | `bytedance/seedream/v5.5/text-to-image` | `bytedance/seedream/v5.5/edit` | $0.03 | $0.042 | 1152×2048 / 1536×1536 / 2048×1152 |
  | FLUX.2 Pro | `fal-ai/flux-2-pro` | `fal-ai/flux-2-pro/edit` | $0.045 | from $0.06 | 1088×1920 / 1440×1440 / 1920×1088 |
  | FLUX 3.1 | `blackforestlabs/flux-3.1/text-to-image` | `blackforestlabs/flux-3.1/edit-image` | $0.06 | $0.06 | `aspect_ratio`, 2k |

  Since 9 December 2026 FLUX 3.1 replaces FLUX 3 and Nano Banana 3 is added; neither has run in the app ([models](MODEL_DECISIONS.md)). A picture FLUX 3 made keeps its record.

  **Run live, 4 December 2026.** All six models, from text and from a reference, at 9:16, 1:1 and 16:9, for a place and a character: 36 pictures, every request accepted first time. Nano Banana Pro, Seedream 5.5, FLUX.2 Pro and FLUX 3 billed exactly the list price above. Two corrections came out of it. GPT Image's size presets (`portrait_16_9`, `landscape_16_9`) return only 608×1088, the smallest of the six, so the request now names the size; 864×1536 from text billed $0.033 (one call; the price with a reference and at the other two ratios is not measured). Nano Banana 2.1 billed $0.066 to $0.077, above the earlier estimate. Minh keeps GPT Image 2.6 as "Tự động". The video stills still use `portrait_16_9` (`src/shared/image-models.ts`) and were not changed here.

  How fal bills them: GPT Image 2.6 and Nano Banana 2.1 by tokens (unit price $1; the units per picture are an estimate, the same for every ratio, so their prices carry "~"); Nano Banana Pro flat per picture up to 2K; Seedream $0.03 per picture up to 2,601,123 pixels (every size above stays under it) plus $0.012 per input picture; FLUX.2 Pro $0.03 for the first megapixel of output plus $0.015 per further megapixel of output and input, each rounded up (`flux2ProBilledUnits`; all three sizes are 2 megapixels, and the price follows the reference's size); FLUX 3 flat per resolution tier. The ratio inputs were checked against fal's published schemas on 4 December 2026.
- **Left out**: Nano Banana 2, GPT Image 2.5 and GPT Image 2 (superseded); GPT Image 2.6 Flare; Seedream 5.0 Pro; models built for lettering or design.
- **Aspect ratio** ("Tỉ lệ"): 9:16 (default), 1:1, 16:9; taken by every request and price, recorded with each made picture. The choice is not saved.
- **Price** before the call: `picturePriceUsd(model, ratio, reference size)`, shown beside each model and on the hold button for the task at hand; "…" while a reference's size is being read (the hold waits). After the call the picture keeps what was billed.
- **What is kept**: each made picture still on the asset records its model, ratio, cost (`costBilled` when the provider's billed units gave it) and time on the picture itself (`AssetImage.made`). The four slots are the versions; there is no separate list and no "one in use". Older data with `imageTakes` loads as before: the version in use stays a picture and gets its record, the others are dropped from the data (their files stay in the asset folder). Setup sharing carries the records and cleans them on import (`cleanMade`).
- **Prompt** (`picturePrompt`, `src/shared/picture-prompt.ts`): English around the user's text. A place: a realistic, empty location framed to the ratio, with no people, no packaged goods and, from text alone, no text or logos (image models garble invented lettering); with a reference, the same architecture, layout, furniture and materials, the place's own signs and logos kept as they are, and only the chosen change. A character: one person, full body on a plain light grey background; with a reference, exactly the same face, body and outfit, turned to the chosen angle, with lettering on clothing kept or left plain.
- **Guards**: while a picture is made or a reference is picked the dialog cannot close or save ("Đang tạo ảnh…"); made pictures not saved ask before closing. The hold button refuses a second hold while one is running.
- **No dead end**: a place or character can be created with no photo and given a made picture in the same dialog, also from "Thêm bối cảnh" at the staging stop; in the picker a place without a picture shows "Thêm ảnh", which opens it.
- **Channel**: `pictures:make` (kind, text, name, model, ratio, change, reference; paid through `orderPaid`, purpose `asset-picture`, counted as library spending, logged with `assetKind`, `pictureModel`, `shape`, `fromReference`, `change`). Fixture mode: every model waits four seconds and returns the reference, or a plain grey picture at the ratio; the cost is the estimate. `places:suggest` and its suggestion chips were removed.
- **Not verified**: nothing has been paid for. Only the two edit endpoints already used for video stills (GPT Image 2.6, Nano Banana Pro) have ever run, and only at 9:16. The billed units of every text-to-image endpoint, of the new edit endpoints and of GPT Image 2.6 at 1:1 and 16:9 are unmeasured.

## Series page layout

First agreed with the owner after mocking the page with two months of data (about 30 sessions, 6 products). That mock concluded that direction and assets change rarely, so they sat in a "Sửa series" dialog. On 9 December 2026 the owner said that when he opens a series again he edits something about 80% of the time (the length, a product). So the dialog is gone: every series setting is on the page and is saved as soon as it changes.

The page as built: the name is edited in place in the title (saved on leaving the field or on Enter; an empty name goes back to the saved one), and the "…" menu holds only "Xóa". Below the title, on a wide page, two columns: the prompt box, "Gần đây" / "Tư liệu" and "Ghi nhớ" on the left, a settings panel ("Thiết lập series") on the right. On a narrow page, one column: the prompt box, then the panel, then the sessions. The panel has three groups. "Thành phần": characters, products and places. "Video": "Độ dài", "Sản phẩm" (only when the series has products), "Mô hình", "Intro" and "Outro". "Định hướng": one field per direction line that has text; "Thêm mục" adds one of the empty lines. There is no "Lưu" or "Hủy". Choices are saved when picked; a text field is saved when the operator leaves it, and also when the page closes while the field is still in use. Each save sends only the field that changed. Session rows show date, script titles and the state that needs the operator; only those rows stand out. Asset kinds are told apart by thumbnail shape (round character, square product, wide place) and, in forms, by labelled rows. Video states ("Đang tạo", "N video mới") are meant to join the row; generation exists but the rows do not show them yet.

## What the direction should eventually cover

From the earlier setup concept; still the target for AI-written direction. Staff describe intent in ordinary language and judge concrete examples; no professional directing fields.

- Characters: appearance, outfit, personality, voice and forms of address.
- World/style: setting, atmosphere, lighting and permitted variation.
- Writing: hooks, humour, natural dialogue, pacing and product promotion.
- Dàn dựng: recurring camera, performance and transition guidance.
- Brand rules: approved assets and product/logo accuracy.

## Products

Shared library, reusable across series; product name and original photos are enough. Bulk import with AI grouping and naming is built. No structured specs; spreadsheet/catalogue extraction is deferred. Scripts use only confirmed names, photos and label text, never unsupported claims. Unseen package sides stay plain rather than generated.

## Intro and outro — 27 November 2026

A series can have an intro clip and an outro clip, set on the series page ("Intro", "Outro", "Thêm video"). Every video of the series is delivered with them: they are joined when the video is saved ("Tải xuống", one or many), not when it is made, so the video in the app stays the body only and a changed outro applies to videos already made without remaking them. The tempo ("Tốc độ") speeds up the body only, never the intro or outro; the saved length shown is body at tempo plus intro and outro.

When a clip is picked, the app converts it once to the video format (720×1280, 30 fps): fitted inside the frame with black bars, never cropped, so a logo is not cut off; its sound is levelled to the same loudness as the videos, and a clip without sound gets silence. Clips longer than 60 seconds are refused. A picked clip is saved at once, and removing a clip is saved at once. Sharing a setup carries the clips with the series. If a saved clip is missing on disk, saving that video fails rather than delivering it without the clip.

Not yet: switching the intro or outro off for one video, a preview of the joined video in the app, and setting them when the series is created.

## Open

- Whether a sample video is required before the first real batch.
- Per-series staging references (seated, opposite side, from behind).
- Which product each script features when a series has several: built, see [product per video](SCRIPT_BOARD_DECISIONS.md#product-per-video).
- How character voices relate to a series. Voices belong to the character as a text, with suggestions and a sample to listen to in the character dialog ([voices](VOICE_DECISIONS.md)).
- "Series" versus "Chuỗi video" in the UI; avoid "lô".

## Workspace shell, steps and appearance

Accepted by the owner; pilot-client staff have not used it yet.

- **Icon rail** on the left: Tạo video and Thư viện; balance and Cài đặt at the bottom. Each area returns to the last place visited in it.
- **Section sidebar** beside the rail, resizable (180–420 px, double-click resets). Under Tạo video (since 8 December 2026) the sidebar lists sessions, not series: "Tạo series", then "Đã ghim" (pinned sessions), then every other session by last work, newest first ("Gần đây" when something is pinned), 30 rows at a time with more loaded on scroll. Last work is the later of a session's creation and the last time it was worked on (`lastWorkedAt`, written only when it changes the order). A series without any session shows as its own row, placed by its creation, so it stays reachable. A row shows one line: a name the operator typed, otherwise the script titles ("Ấm trà nhạt +1"), otherwise the first line of the request. Hover shows only ⋯; ⋯ and right-click offer Mở series, Đổi tên, Ghim, Xong, Lưu trữ and Xóa. "Xong" (`doneAt` on the session) unpins it and moves it, with archived sessions, behind the "Đã xong N" button fixed at the bottom of the sidebar; that button swaps the list for the done sessions and then reads "Quay lại". Nothing is deleted by "Xong". Work in the session brings it back by itself, as does "Mở lại"; opening it does not. The title bar shows the series name, which links to the series page, then the session's label. Under Thư viện: the asset kinds (characters, products, Bối cảnh). "Tạo video" in a series' menu opens the series page with its prompt box focused; a session exists once a request is sent.
- **Content** sits in a bordered card with a breadcrumb naming the parent.
- **Series page** (`/series/$id`): the name edited in place, a prompt box that starts a session, session rows, and a settings panel with the series' assets, the video settings and the direction, each saved as it changes (see [series page layout](#series-page-layout)). No setup conversation.
- **Session** (`/sessions/$id`): two numbered steps, Kịch bản then Video (the "Thiết lập" tab was removed on 16 November). Kịch bản is the [script board](SCRIPT_BOARD_DECISIONS.md) with the session chat on the right. Video (open once scripts are approved) holds a card per video ([video generation](VIDEO_GENERATION_DECISIONS.md), [reviewing and fixing](VIDEO_REVIEW_DECISIONS.md)).

Flow rules (built 16 November 2026):

- **A setting sits beside the button it changes.** The one setting for making videos is the series' "Mô hình" chip on the series page's prompt box (since 25 November 2026; it replaced "Chất lượng"). Products need no setting: they are shared across new scripts automatically and `@` in a prompt box names one.
- **No inheritance.** "Mô hình" belongs to the series only, on the series form and the series page's chip; a video takes it when its first paid request is sent ([scripts to videos](VIDEO_COMMIT_DECISIONS.md), "Models, named").
- **The header's right corner names the next thing to do.** On Kịch bản: "Duyệt N kịch bản" while scripts are unsent (approving sends them to the Video step and spends nothing), then an outline link to the Video step, "Xem video". On Video: the batch hold button.
- Each step shows a count (scripts on the board; videos done out of sent). Kịch bản shows a check once every finished script is sent. Video shows a dot while a sent video waits on the operator (not started, at "Nghe và xem cảnh chính", stopped or failed). Logic: `src/shared/session-steps.ts`.
- A sent script's mark on the board says where its video really stands: "Chờ tạo" until it is started, "Lên cảnh quay" while it is planned, then as before.

Shell principles: panel controls stay at consistent edges; breadcrumbs show location; the primary action names the outcome; task actions stay distinct from shell controls; no large branding areas, repeated metadata, stacked toolbars or persistent footers; collapsing the chat returns width to the content. Leaving a screen is not cancellation: drafts, references and order survive navigation ([design lessons](DESIGN_LESSONS.md), "No dead ends").

Appearance: a T3-derived light and dark theme. Roles: navigation background, a continuous canvas for header, board and chat, slightly raised cards and composer, restrained selection and hover; background differences must communicate a purpose. Blue marks primary actions and focus; at most two primary-coloured actions per screen ([design lessons](DESIGN_LESSONS.md), "Primary colour"). Tokens live in `src/renderer/src/styles.css`.

Still open: planning every video automatically after approval (the plan takes about a minute of the user's own AI per video; re-planning stays never automatic). To test with staff: finding daily work without instructions, recovering failures, understanding count changes and paid actions, and, later, continuing another staff member's work (multi-staff sharing is deferred by the single-machine MVP, [technology decisions](TECH_STACK_AND_SKILLS.md)).
