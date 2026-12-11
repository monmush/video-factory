# AI models: which ones, where they are chosen, how a video says what it used

Decided 4 December 2026 on the owner's request; updated 10 December 2026: offer the top models the provider hosts, starting from the list on the marketing page; let them be chosen for a series, for one video and for one scene; and always show which model made what. It replaces "Models, named" and extends "Another take" in [scripts to videos](VIDEO_COMMIT_DECISIONS.md), and the model tables in [video generation](VIDEO_GENERATION_DECISIONS.md).

**Status:** built 4 December 2026, on `main` since the same day, driven in fixture mode on a copy of real data, reviewed once. Every new request was compared field by field with the provider's published schemas on that day and matches. Before 10 December only Wan 3.0, MiniMax H3 Max, GPT Image 2.6, Nano Banana Pro and Sound Effects v3 had been paid for. Paid tests on 10 December 2026 also ran FLUX 3.1 Fast, Muse Image, MAI-Image 2.7 and its Flash version, HeyGen Video, Veo 3.1 Lite, Gemini Omni Flash 1.2, Happy Wan, MiniMax H3 Max Turbo and the voice replacement (below). None of these has yet been used in a real video.

## Who chooses, and why it stays simple

The operator is not a video or AI expert. "Tự động" is the default for every kind, and a person who never opens the menu gets Happy Wan for video (Wan 3.0 until 9 December 2026), GPT Image 2.6 for pictures and Sound Effects v3 for sound. A named model is for someone who knows what they want or is comparing. Every row in a menu shows a price, so a model that costs five times more is never picked blind.

## Four kinds of work

| Kind | What it makes | Tự động |
| --- | --- | --- |
| Hình ảnh | every picture a scene starts from | GPT Image 2.6 |
| Video nhân vật nói | a clip where a character says a line in their own voice | Happy Wan |
| Video cảnh quay | a clip where nobody speaks | Happy Wan |
| Hiệu ứng âm thanh | the room sound and the spot sounds | Sound Effects v3 |

The earlier single "Video" kind is split in two because the two jobs need different abilities, and most video models can do only the second. A choice saved under "Video" before the split counts for both.

A character's voice is chosen on the character, not here ([voices](VOICE_DECISIONS.md)); a video only reports which model made the voice it used. There is no music in a video yet, so there is no kind for it.

## The catalogue

Checked against the provider's live catalogue on 4 December 2026. Prices are list prices at 720p (768P for MiniMax) and are estimates until a paid run measures them.

**Video nhân vật nói.** A speaking clip is one request with the scene's picture, the character's voice sample and the line. Only models that accept a voice sample are offered, because a character whose voice changes from clip to clip was the main quality defect before 25 November.

| Model | Clip length | About, per second |
| --- | --- | --- |
| Wan 3.0 | 2–30 s | $0.10 |
| Wan 3.0 Prime | 2–30 s | $0.14 |
| Happy Wan (Tự động) | 2–45 s | $0.10 |
| Happy Wan Prime | 2–45 s | $0.14 |
| MiniMax H3 Max | 1–15 s | $0.08 |
| MiniMax H3 Max Turbo | 1–15 s | $0.08 |
| Seedance 2.5 | 4–30 s | $0.47 |
| Seedance 2.5 Flash | 4–30 s | $0.30 |
| Vidu Q4 | 3–16 s | $0.10 |
| Veo 3.1 | 4, 6 or 8 s | $0.41 |
| Veo 3.1 Fast | 4, 6 or 8 s | $0.16 |
| Veo 3.1 Lite | 4, 6 or 8 s | $0.06 |
| Gemini Omni Flash 1.2 | 4–15 s | $0.09 |
| HeyGen Video | 5–30 s | $0.045 |

Since 7 December 2026 the four Veo and Gemini models speak in a voice of their own and the voice is then replaced by the character's ("Thay giọng", [video generation](VIDEO_GENERATION_DECISIONS.md)). Their price is the clip with sound (list prices read 7 December 2026: $0.40, $0.15, $0.05 and, since 10 December 2026, $0.0819 a second at 720p) plus $0.01 a second for the replacement (`VOICE_SWAP_USD_PER_CLIP_SEC`, measured on 15 billed replacements on 9 December 2026; it was estimated at $0.03 before). They are never asked for less than 4 seconds, the shortest video the replacement takes. HeyGen Video, added 10 December 2026, speaks the same way: $0.035 a second for the clip (billed), at least 5 seconds a clip. The default model and the fallback models do not change; for "Tự động" under a budget see the 10 December 2026 section below.

**Video cảnh quay.** The nine above (MiniMax H3 Max Turbo costs $0.04 here), and:

| Model | Clip length | About, per second |
| --- | --- | --- |
| Kling 4.0 | 3–30 s | $0.16 |
| Kling 2.5 Turbo | 5 or 10 s | $0.07 |
| Veo 3.1 | 4, 6 or 8 s | $0.20 |
| Veo 3.1 Fast | 4, 6 or 8 s | $0.10 |
| Veo 3.1 Lite | 4, 6 or 8 s | $0.03 |
| Gemini Omni Flash 1.2 | 3–15 s | $0.08 |
| FLUX 3 Video | 5–20 s | $0.17 |
| PixVerse V6 | 1–15 s | $0.05 |
| Grok Imagine Video 1.5 | 1–15 s | $0.14 |
| HeyGen Video | 5–30 s | $0.035 |

Veo 3.1 Lite, Gemini Omni Flash 1.2 and Nano Banana Pro were named by the pilot's operator on 4 December 2026 as models that gave him good results in his own tools. All three are hosted; Veo 3.1 Lite was added on his word. Its price was the provider's base price until 10 December 2026; the provider now lists a silent clip at $0.03 a second, which the app uses for scenes without speech.

**Hình ảnh.** Since 10 December 2026 in two groups. "Tiêu chuẩn": GPT Image 2.6 (Tự động, "Đề xuất"), Nano Banana 3, Seedream 5.5, FLUX 3.1. "Tiết kiệm": FLUX 3.1 Fast ("Đề xuất"), Muse Image. All take up to 8 reference photos, which a scene with two people in a place needs. Since 7 December 2026 a picture that shows a product also gets up to four of the product's photos, and the eight are shared between the people, the product and the scene ([directing rules](DIRECTING_RULES.md), "Products drawn in the scene"). The background removal model used for product cut-outs (Bria Guided Remove Background) is no longer called.

**Added 9 December 2026.** The owner approved three changes. Every request was checked against the provider's live schemas that day.

- **Happy Wan** ($0.10 a second) and **Happy Wan Prime** ($0.14 a second), for both kinds of video. They take the same request as Wan 3.0, 2–45 s a clip, and a voice sample of 2–45 s.
- **FLUX 3.1 replaces FLUX 3** for pictures: $0.03 a picture for a video's scenes (1K), $0.06 in the library (2K). A series, video or scene saved on FLUX 3 now uses FLUX 3.1. A picture FLUX 3 already made is still listed as FLUX 3.
- **Nano Banana 3** for pictures: about $0.07 a picture, in a video (1K) and in the library (2K). It is billed by tokens, like Nano Banana 2.1.

None of them had run on 9 December; the only paid call that day was one Nano Banana 3 price check outside the app, with 8 references at 1K, and it worked. Happy Wan was paid-tested on 10 December (below). On the same day the owner made Happy Wan the "Tự động" model for both kinds of video, without a paid test first, because it costs the same as Wan 3.0 and is newer. A video already paying keeps the model it started with. The fallbacks stay Wan 3.0 then MiniMax H3 Max, the two models that have run live, so a scene Happy Wan refuses is still made. Whether Happy Wan speaks Vietnamese well and keeps the voice of the sample is not yet known.

**Changed 10 December 2026.** On the owner's request:

- **Nano Banana Pro and Nano Banana 2.1 are retired into Nano Banana 3**, in a video's pictures and in the library, the same way FLUX 3 went to FLUX 3.1: a series, video, scene or library choice saved on either now uses Nano Banana 3, and outside agents that name either get Nano Banana 3. A picture they already made keeps their name, and a request still under way is polled and cancelled at its own endpoint; their list prices stay in `LIST_UNIT_PRICE_USD` for that.
- **Groups.** Every picture menu (series, "Series mới", the Video page chip, one video's "Mô hình", a scene's redo bar, the library's "Mô hình") lists "Tự động" (and "Theo series" where it exists) first, then "Tiêu chuẩn" and "Tiết kiệm", each with one model marked "Đề xuất" in muted text. Sound menus are not grouped; video menus are since later the same day (below). Outside agents read the group and the recommendation in the model ids of `set_series_model`, in `read_prices` and in `make_library_picture`.
- **New cheaper pictures for a video's scenes.** FLUX 3.1 Fast (`blackforestlabs/flux-3.1/fast/edit-image`, 1K, $0.015 a picture) and Muse Image (`meta/muse-image/edit`, $0.01 a picture; it renders about 2.5 MP whatever the ratio). Both take up to 10 references; the app sends up to 8.
- **New pictures for the library** (below, and [series setup](SERIES_SETUP_DECISIONS.md)): MAI-Image 2.7, MAI-Image 2.7 Flash and Muse Image. MAI-Image takes at most 5 references, so it is offered only for library pictures, which send one.
- The budget models were chosen from the public Arena and Artificial Analysis leaderboards. The provider's request estimate does not cover any of them, so on the same day the owner approved one paid test of the exact requests the app sends (12 pictures, $0.49 at list price, 10 December 2026). The billed price matched the price the app shows for FLUX 3.1 Fast ($0.015), Muse Image ($0.01) and MAI-Image 2.7 and its Flash version (within a cent), while a GPT Image 2.6 scene picture with 8 references was billed $0.1147 against the $0.07 shown.

  A scene picture on GPT Image 2.6 was then kept counted at $0.07; since 11 December 2026 it is priced by its references (below). Its reference photos are billed by size (about $0.011 each at 1536 px), so the test's eight-reference pictures cost $0.115, but most scenes send about three: the 499 scene pictures billed on this Mac up to 10 December 2026 average $0.059 (median $0.056, nine in ten under $0.09, highest $0.124). The price was raised to $0.115 for an hour on the test alone and put back after review. FLUX 3.1 Fast and Muse Image cost the same with any number of references. All three scene models kept both faces, the place and the product's box. FLUX 3.1 Fast at 1K returns 768×1360 and Muse 1152×2048; GPT Image 2.6's `portrait_16_9` returns 608×1088, below the 720p video, which is not changed here.
- **Two prices corrected.** Gemini Omni Flash 1.2 speaking was counted at $0.0273 a second, the provider's 360p price; the app asks for 720p, listed at $0.0819 a second, so a speaking second now shows about $0.09 with the voice replacement. Veo 3.1 Lite scenes without speech ask for no sound and are now counted at $0.03 a second instead of $0.05. With the correction Gemini Omni Flash 1.2 speaks for more a second than Veo 3.1 Lite; since later the same day it is no longer a step of "Tự động" under a budget (below).

**Video menus grouped, HeyGen Video added (10 December 2026).** On the owner's request:

- **Groups.** Every video menu (both kinds, and "Tạo bản khác") is grouped like the picture menus. "Tiêu chuẩn": Happy Wan ("Đề xuất"), Happy Wan Prime, Wan 3.0, Wan 3.0 Prime, Seedance 2.5, Seedance 2.5 Flash, Vidu Q4, Kling 4.0, Kling 2.5 Turbo, Veo 3.1, Veo 3.1 Fast, Gemini Omni Flash 1.2, FLUX 3 Video, Grok Imagine Video 1.5, MiniMax H3 Max. "Tiết kiệm": HeyGen Video ("Đề xuất"), Veo 3.1 Lite, PixVerse V6, MiniMax H3 Max Turbo. MiniMax H3 Max and H3 Max Turbo are listed last in their groups because their Vietnamese speech is the weakest we have heard; they stay for videos in other languages. The default model (Happy Wan) and the fallback models do not change.
- **"Tự động" under a budget** no longer steps down to MiniMax H3 Max Turbo, because the owner heard it speak Vietnamese worst, nor to Gemini Omni Flash 1.2, which since its price was corrected costs more than Veo 3.1 Lite. Talking clips step Happy Wan, Veo 3.1 Lite, HeyGen Video; moving clips Happy Wan, HeyGen Video, Veo 3.1 Lite ([budget](BUDGET_DECISIONS.md)). Outside agents read the group and the recommendation as they do for pictures.
- **HeyGen Video** (`heygen/heygen-video/image-to-video`), for both kinds of video: 5–30 s a clip, 768p (768×1344, the shape follows the picture), $0.035 a second with or without speech. It takes no voice sample, so it speaks in its own voice and the voice is then replaced, like Veo 3.1 Lite.
- **Paid test, 10 December 2026.** On real vertical scenes the bills per second were: Happy Wan $0.05 (a provider discount until 14 December 2026; since 11 December 2026 the estimate follows the recent bills, see "What a model row shows", so it shows the discounted price until bills at the new price replace them), MiniMax H3 Max Turbo $0.08 speaking and $0.04 silent, HeyGen Video $0.035 (at least 5 s a clip), Veo 3.1 Lite $0.05 with sound and $0.03 silent, Gemini Omni Flash 1.2 $0.084 with sound, and the voice replacement about $0.01 per second of clip.
- **What was heard.** Veo 3.1 Lite and HeyGen Video, with the voice replaced, say the Vietnamese lines with correct tones. Happy Wan and H3 Max Turbo were the weakest on tones in this test (Happy Wan does better in real videos, the owner reports). H3 Max Turbo also spoke part of the voice description after the line in both clips; this is not fixed.

**Hiệu ứng âm thanh.** Sound Effects v3 (Tự động, $0.002 a second) and Stable Audio 2.5 ($0.20 a clip).

### Names on the marketing page that are not offered, and why

- **Kling Video v3, OmniHuman 1.5 for speaking.** Kling Video v3 speaks Chinese and English only and translates other languages into English. OmniHuman only moves a face to a finished recording, which is the way of making videos removed on 25 November. Neither is offered. (Veo 3.1 was in this list until 7 December 2026; it now speaks with its voice replaced.)
- **Kling 4.0 for speaking.** It can use a voice, but through an extra paid call that registers the voice first, and it may turn Vietnamese into English as version 3 does. Offered for scenes without speech; speaking waits for a paid test.
- **Nano Banana 2, GPT Image 2.5, GPT Image 2.** The provider marks the first two as replaced by 2.1 and 2.6; GPT Image 2 costs about four times GPT Image 2.6 for the same picture.
- **FLUX.2 Pro for a video's pictures.** It limits all reference photos together to 9 megapixels and bills by megapixel, which does not fit eight references. It stays in the library, where a picture has one reference.
- **Music models.** No music in a video yet.

Looked at and left out: Happy Horse 1.1, LTX 2.5 and Luma Ray 3.2 (prices not confirmed). Sora 2 and Hunyuan Video are retired at the provider; Runway is not hosted there.

## Where a model is chosen

1. **The series.** With or without a budget, models are chosen only in "Mô hình"; the budget panel sets the amount and the length ([budget](BUDGET_DECISIONS.md), since 9 December 2026). The menu lists only the kinds the series' format makes: a format whose speaker is never seen has no "Video nhân vật nói". Each row shows the model's own unit price (below); under a budget a model that breaks the budget is dimmed, cannot be picked and shows "$P / $B" instead. "Series mới", the "Mô hình" chip in the series page's settings panel (no longer on the prompt box) and the "Mô hình" chip beside "Phụ đề" on the Video page all change the same setting. A video follows its series until its first paid request, then keeps what it was made with. So a change applies to every video made after it and never to a video already made. The Video-page chip edits the series, not one batch: a choice that silently went back to the default in the next batch would make paid videos on a model the operator did not want.
2. **One video**, before it starts paying: "Mô hình" on its card, per kind "Theo series" or a model, each with its unit price. The video's own price ("Giữ để tạo video", "Chi phí dự kiến") changes as soon as a model is picked.
3. **Another take**: "Tạo bản khác" lists the speaking models, in the same groups as the other menus, and makes a copy of the script on the chosen one, beside the first video.
4. **One scene**: the redo bar chooses what to make again, "Video" (the clip, from the same picture) or "Hình ảnh" (the picture and what is made from it), and a model for it, each with its unit price; the price of that redo is on its hold button. A failed scene's "Thử lại" goes through the same bar. The choice is for that scene only and never changes the video's models. Since 7 December 2026 the bar starts with the muted word "Làm lại", and a scene whose line is read by a voice model offers "Giọng" first: it reads the line again with the character's voice, with no model choice and no wish field; a failed reading's "Thử lại" has neither either. A scene whose voice was replaced offers "Giọng" too: it replaces the voice again from the clip the model made, without making the clip again; "Video" makes the clip and then its replacement again.

A speaking clip of a finished video can be made again since this change; before, anything that touched speech was refused. Only that clip is paid. The rest of the video is kept, the dialogue track is rebuilt around the new clip, and "Bản trước" switches back.

## What a model row shows

Since 10 December 2026 every list of models (series page, "Series mới", the Video page chip, one video's "Mô hình", a scene's redo bar) shows next to each model its own price, in the unit of its kind, the same number the estimate charges (`unitPrice` in `src/shared/models.ts`, read by `unitUsdOf` and pinned against the estimate by `unit-price.test.ts`):

- Video models (speaking and moving scenes): per second of clip asked for, "$0.05/giây". A speaking model whose voice is then replaced includes the replacement's price per second. Since 11 December 2026 a video model's price per second is measured from its recent bills: per endpoint, the median of billed dollars per asked second over its 5 most recently billed clips across all loaded videos (`measuredClipRates`, `src/shared/cost/clip-rates.ts`; the bills are read from the jobs by `clipBills`, `src/shared/cost/clip-bills.ts`). Only clips whose charge came from the provider count; the voice replacement is billed and estimated on its own. An endpoint with no such bill keeps the hand table price. The same rate is used by every clip estimate: the row, the plan, redo prices, ceilings and budgets, and the prices given to outside agents. Hover on the price says "Theo hóa đơn gần đây." when measured and "Giá niêm yết, chưa có hóa đơn." when not. A frozen first estimate keeps the prices it was made with.
- Pictures: per picture, "$0.04/ảnh", at the size the app asks for. A model whose price grows with its reference pictures (GPT Image 2.6) shows its price with one reference, "từ $0.0318/ảnh", and on hover the rule: $0.0195 a picture plus $0.0123 for each reference picture (people, place, products), and that pictures with fewer people and fewer product photos cost less. Budget sums use its price at 4 references (about $0.069).

**Scene pictures priced by their references (11 December 2026).** 370 real bills of GPT Image 2.6 edits (the app's settings, references sent at most 1536 px) cost $0.0318 with 1 reference, $0.0441 with 2, $0.0563 with 3, $0.0686 with 4, $0.0808 with 5, $0.1067 with 7 and $0.1238 with 8: $0.0195 a picture plus $0.0123 a reference (`STILL_PRICE` in `src/shared/cost/rates.ts`, `perReference` on the model, `picturePrice` in `src/shared/image-models.ts`). The estimate of a scene picture counts the references its request sends: a picture drawn from its plan keyframe sends that keyframe's references, at most the model's 8 (`frameReferences` in `src/shared/cost/estimate.ts`); a picture whose references are not in the job (a product picture, a simpler redraw) counts 4. In the cost panel such a row shows "1 ảnh, 7 ảnh tham chiếu" and on hover the sum; the group line shows the rule. Once a video starts, its first estimate is frozen together with each picture's sum (`pictures` on `firstPass`), and the hover of a frozen row reads that sum, so it always adds up to the frozen number beside it even after a model or reference change. A first estimate frozen before 11 December 2026 kept no sum, so its rows show none. The plan's rates, the series' recipe and `read_prices` state the same two parts to the director and to outside agents. Other picture models stay flat until measured.
- Sound effects: Sound Effects v3 per second, Stable Audio 2.5 per sound ("/đoạn"), because it is priced per call whatever the length.

Before this the rows showed the price of the whole video with that model. Most of that number does not change with the choice, so the rows looked nearly the same and the operator had to subtract; on the series page no video is staged, so it was a guess, sometimes the same for every row. The unit price is stable and matches other tools. The whole-video price is shown once per screen, where it already was, and changes right after a pick. The one exception is a budget: a model that would put the video over it is dimmed and shows "$P / $B" (that video's price against the budget), so the two kinds of number never look alike: the unit price always carries "/giây", "/ảnh" or "/đoạn". `read_prices` gives both numbers to agents.

## What a video shows

- Its card names its speaking model, its scene model when that differs, and its picture model.
- Clicking that line lists every model the video really used, per kind, including the voice model; a voice model that read a line is listed under "Giọng nói" too (HeyGen Voice when it read an uploaded voice).
- The operator never picks how a line is voiced: a line whose speaker is on screen is spoken by the video model, a line whose speaker is off screen is read by the voice model of the character's voice ("Lồng tiếng" on its scenes), see [video generation](VIDEO_GENERATION_DECISIONS.md).
- A video whose voices were replaced lists "Thay giọng" with Seed Audio 1.5.
- A scene made by a model other than the video's own carries that model's name on its tile.

## When a model cannot take a request

One rule for speaking and moving clips. The scene's model is tried first. If it cannot make the clip, Wan 3.0 is tried, then MiniMax H3 Max, and no other: the two models that have run live. Wan 3.0 costs more a second than the cheapest models in the list, so the price shown before paying is worked out with the same rule and already names the model that will make the scene. The scene's note names the model that was passed over and the scene shows the model that made it.

A model is passed over when the line or the shot is longer than it accepts, when the prompt is over its limit, when the character's voice sample is shorter than it accepts (a longer sample is cut to fit instead; this one is only known when the request is sent), or when its speaking clip came back with added lettering. A moving shot longer than all three accept is asked at the longest length of the first of them and its last picture is held. Prompt limits rarely matter: the 261 scene prompts saved on this Mac on 4 December 2026 are 55 to 588 characters long, and the smallest limit in the list is 2,048 bytes. A moving clip with added lettering is made again on the same model, as before this change. "Thử lại" on a failed scene starts again from the scene's own model.

A model with a minimum clip length is paid for that minimum on a shorter scene (Kling 2.5 Turbo, FLUX 3 Video and Seedance 2.5 need 4 to 5 seconds), and the price shown before paying counts it.

## Prices corrected on 4 December 2026

From the provider's pages: a silent Wan 3.0 clip at 720p is $0.10 a second (the app counted $0.05), and MiniMax H3 Max at 768P is $0.08 a second for both kinds of clip (the app counted $0.04 and $0.05). Estimates made before this date were too low by that much.

## Other video formats later (direction discussed 4 December 2026, not decided)

The marketing page lists formats beyond the two built ones (a dialogue skit, one person to camera): a story with a narrator, a product advert with a voice-over, an AI host, episodes, videos without a face, animation. Since 8 December 2026 the narrator story and the video without a face are built on the per-line reading by a voice model ("Lồng tiếng"), with no new kind: see [video generation](VIDEO_GENERATION_DECISIONS.md#formats-whose-speaker-is-never-seen-8-december-2026-built-fixture-mode-only). They differ in who makes the voice, and there are three ways:

1. **The video model speaks**, clip by clip, with the character's voice sample. Built; right for people seen talking in short lines.
2. **A voice model reads the whole script** as one recording, and the pictures are cut to it. Right for a narrator, a voice-over and videos without a face: one even voice, cheaper, and any scene model can be used because none has to speak.
3. **A voice model reads, then a model moves a face to the recording.** Right for a host who talks for a long time.

What this change does so that none of the three is closed off:

- **A kind is a role in a format's recipe, not a fixed list of four.** The menus, the video's "what was used" list and the saved choices all read from one list of kinds. A format that uses a narrator adds "Giọng nói" and drops "Video nhân vật nói"; music adds "Nhạc nền". Saved choices are a set by kind, so a new kind is an addition, never a rewrite.
- **A video model says what it can do**, and the list can grow: today "speaks with a voice sample" and "moves a picture"; later "moves a face to a recording" and "speaks in its own voice".
- **Every made thing records its maker and can carry its own choice**: pictures, clips, speaking clips, sounds, the voice. A narration track is one more such thing, so "make this again on another model" and "Bản trước" apply to it unchanged.
- **A saved voice already records the model and the preset that made it**, so the same voice can read any text later. An uploaded voice has only a recording and would need a model that copies a voice.

### Letting a model speak that takes no voice sample (looked up 4 December 2026; "Voice after" built 7 December 2026 for Veo 3.1, Veo 3.1 Fast, Veo 3.1 Lite and Gemini Omni Flash 1.2, and on 10 December 2026 for HeyGen Video)

Before 7 December 2026 "Video nhân vật nói" listed only models that take the voice sample; since then the models below that take no sample are offered through "Voice after". A scene without speech needs no sound from its model (the clip's own sound is dropped; room and spot sounds come from the sound model). To offer more models for speaking, the step "make a speaking clip" gets more than one way to do its job. The operator still only picks a model; the app knows which way that model needs, prices the extra call, and lists both models under what the video used. Every way hands back the same thing, a clip in which the character says the line in their voice, so nothing after that step changes.

| Way | For which models | Extra call, found at the provider |
| --- | --- | --- |
| Voice sample in the request (built) | the nine models that take a voice sample | none |
| **Voice after**: the model speaks in a voice of its own, then a voice model performs the lines again in the characters' voices, timed to the picture | models that speak but take no sample. Built for Veo 3.1, Veo 3.1 Fast, Veo 3.1 Lite, Gemini Omni Flash 1.2 and HeyGen Video; only possible, not built, for Kling 4.0, Grok Imagine Video and PixVerse V6 | `bytedance/seed-audio-1.5/video-dubbing`: a video of 4 to 360 seconds, the full spoken text, up to 6 voice samples; $0.60 a minute. Long enough to take a whole finished video in one call. |
| **Voice first**: a voice model reads the line in the character's voice, then a model moves the face to that recording | models that only move a face: OmniHuman v2 ($0.105 a second, recording of at least 4 s), MiniMax H3 Max lip-sync (at least 5 s), Kling AI Avatar ($0.115 a second) | `heygen/heygen-voice` copies a voice from a sample ($0.03 per 1000 characters); it is already one of the app's voice models |

A model with no sound and no face-moving input (Kling 2.5 Turbo) stays a scene model.

Unknown until a paid test: whether the dubbing model speaks Vietnamese, whether its voice stays on the lips, and whether either way beats Wan 3.0 with a voice sample.

What it does not do: the second and third ways need the timeline built from a recording instead of from speaking clips. That way of making a video was removed on 25 November 2026 and would come back as a second recipe. It is pipeline work for the first format that needs it, not something the model choice blocks.

## Series material and the model (open, found in review 4 December 2026)

A picture or moving clip that the series already keeps ([series material](SERIES_MATERIAL_DECISIONS.md)) is reused by a later video whatever model made it, free and marked as reused. So a video set to another picture or scene model still takes the series' saved pictures and clips for the shared scene. Two videos being made at the same time share work only when they use the same model. Whether saved material should be matched by its maker is not decided.

## Not proven

- No new model has been used in a real video: request shapes, clip lengths, real prices (except those measured on 10 December) and whether a model accepts our pictures (Seedance refused one for "likeness of a real person" on an earlier version).
- No model documents Vietnamese speech. Wan 3.0 and MiniMax H3 Max are known from our own videos; the other speaking models are not.
- How well each speaking model keeps the voice from the sample, and each picture model keeps a face across eight references.
- How exactly each picture model keeps a product's label and small lettering from its photos, and whether the moving models keep it steady.

## Not built

A model for one scene chosen from the chat (the chat can ask for a speaking clip again with a note, on the model the scene has); Kling 4.0 speaking (see above); a speaking model without a voice sample, with the voice described in words (Veo 3.1 would then speak, with a voice that drifts); models that move a face to a recording; a music kind; prices read live from the provider instead of this table; "Tự động" choosing a model per scene, which the marketing page describes and which today always means the three defaults.
