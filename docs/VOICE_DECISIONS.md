# Character voices

Updated 10 December 2026. Owns how a character gets its voice, the voice sample the video model hears, and what is still unverified. How a speech clip is requested: [video generation](VIDEO_GENERATION_DECISIONS.md), "The video model speaks". Code: `src/shared/voices.ts` (voice text, default rule, region, migration), `src/shared/voice-step.ts` (the job's voices step), `src/shared/voice-request.ts` (style instructions, Gemini presets, the default sentence), `src/shared/voice-models.ts` (the voice models, their requests, prices and sample identity), `src/shared/voice-takes.ts` (versions and the one in use), `src/main/voice-maker.ts` (making a sample), `src/main/voice-upload.ts` (an uploaded voice), `src/main/voice-suggestions.ts`, `src/renderer/src/components/voice-field.tsx`, `voice-takes-list.tsx`, `model-picker.tsx`.

## Models and versions (3 December 2026)

A character's voice is described, then made with a chosen model as many times as wanted; every result is kept as a version and exactly one version is in use.

- **Models** (`VOICE_MODELS`; all documented by fal as speaking Vietnamese; list prices read 3 December 2026, USD per 1000 characters of the spoken sentence, kept in `LIST_UNIT_PRICE_USD`):

  | Model | Endpoint | $/1000 chars | Kind |
  |---|---|---|---|
  | Gemini 3.8 Flash TTS (default, "Tự động") | `google/gemini-3.8-flash-tts` | 0.045 | described |
  | Gemini 3.8 Flash Lite TTS | `google/gemini-3.8-flash-lite-tts` | 0.03 | described |
  | Eleven v4 | `elevenlabs/tts/eleven-v4` | 0.08 | preset |
  | Eleven v4 Turbo | `elevenlabs/tts/eleven-v4-turbo` | 0.04 | preset |
  | MiniMax Speech 2.8 HD | `fal-ai/minimax/speech-2.8-hd` | 0.10 | preset |
  | MiniMax Speech 2.8 Turbo | `fal-ai/minimax/speech-2.8-turbo` | 0.06 | preset |
  | xAI TTS | `xai/tts/v1` | 0.015 | preset |
  | HeyGen Voice | `heygen/heygen-voice` | 0.03 | preset |
  | HeyGen Voice Turbo | `heygen/heygen-voice/turbo` | 0.004 | preset |

- **Described** models follow the description: they get the English style instructions built from the voice text (see "The voice sample"). **Preset** models read with a stock voice of the right gender; the description only decides the gender (`spokenTraits`). Request per family: Gemini `{ prompt, voice, style_instructions }`; Eleven `{ text, voice, language_code: "vi" }`; MiniMax `{ prompt, voice_setting: { voice_id }, language_boost: "Vietnamese", output_format: "url" }`; xAI and HeyGen `{ text, voice, language: "vi" }`. Every result has `audio.url`.
- **Presets**: each family has a female and a male pool (Gemini: Google's list; Eleven, MiniMax, xAI and HeyGen: by name). The preset is `pool[(stable hash of the normalised voice text + variant) % pool length]`. Variant 0 is the one earlier versions used; each new version of a model takes the next variant (`nextVariant`: the highest variant of that model among the versions + 1, 0 when there is none), so making again walks through the pool.
- **Spoken sentence** ("Câu đọc mẫu"): the default `VOICE_PREVIEW_TEXT`, or one the user types for the next version: cleaned (NFC, spaces collapsed, trimmed), at most 200 characters; fewer than 20 falls back to the default. It is not saved; the dialog opens on the sentence of the version in use.
- **Price** before the call: `characters of the spoken sentence / 1000 × unit price` (`voiceSampleUsd`), shown on the hold button and beside each model in the picker, following the model and the sentence live. Measured on a real bill 26 November: Gemini billed 0.158 units for the 158-character default sentence, so only the spoken sentence is billed, not the style instructions. `VOICE_SAMPLE_USD` (default model, default sentence) stays the price of a sample a video makes.
- **A version made in the dialog gets a file of its own** (`<sha256 of the identity and a random id>.mp3`), so a make never replaces a recording another character or a running video uses. Only the automatic sample is stored by content. Removing the last version is remembered (an empty list is saved), so the earlier automatic sample is not listed again. A version in use whose file is gone is saved as none in use.
- **Identity and automatic file**: `voices/<sha256 of the identity>.mp3`; the identity is the endpoint, the preset and the style instructions, then the spoken sentence when it is not the default and `variant N` when N > 0. For the default model, variant 0 and the default sentence it is byte-identical to before, so samples on disk stay found (pinned by a test).
- **Versions** (`Asset.voiceTakes`, newest first): the file, made or upload, and for a made one the model, preset, variant, the description it came from, the sentence when not the default, what it cost (`costUsd`; `costBilled` when it came from the provider's billed units) and when. `Asset.voiceSample` is now the version in use, made or uploaded. Saving refuses an in-use name that is not a sample on disk ("Không tìm thấy giọng đã chọn") and drops versions whose file is gone. An upload saved before versions existed shows as an upload version. Only characters carry them; setup sharing carries them and cleans them on import (`cleanTakes`).
- **In use is pinned**: it changes only when the user picks another version, makes or uploads one (the new one is put in use and plays), or removes the one in use (then the newest left by time, or none). Editing the description never changes it.
- **Automatic making** happens only while a character has nothing in use (or its file is gone): a video then makes the default model's variant 0 with the default sentence, as before. A character with a version in use speaks with that file in every new video, never made or priced. A made version keeps the "described as" sentence with the description it was made from; an upload leaves it out.
- **Old samples**: when the dialog opens on a character with no versions and nothing in use, it asks once (`voices:default-take`) whether the automatic sample of its saved description exists; if so it is listed and in use.
- **Files are never deleted**, also not when a version is removed.
- **Dialog** (since 4 December 2026 the character dialog's "Giọng nói" tab): "Giọng", the versions, one row each (choose, listen, model and preset, cost, remove), shown only when at least one exists; then "Mô tả giọng", a prompt box like the picture one: the description, suggestion chips at its top, "Tải giọng lên" and the model picker ("Mô hình": "Tự động", then "Theo mô tả" and "Giọng có sẵn", each with its price) under the text, and the paid hold "Giữ để tạo giọng" on the right (since 7 December 2026 the picker lists Gemini 3.8 Flash TTS and Eleven v4 first, each marked "Đề xuất"); "Câu đọc mẫu" below it (one line; "Sửa" opens it). While a voice is being made the dialog cannot close or save ("Đang tạo giọng…"); versions made and not saved ask before closing ("Ảnh hoặc giọng AI vừa tạo chưa được lưu. Đóng sẽ bỏ."). A failure shows "Không tạo được giọng" and the reason. The chosen model is not saved.
- **Channels**: `voices:urls`, `voices:default-take`, `voices:make` (paid through `orderPaid`, purpose `character-voice`, the model id logged as `voiceModel`), `voices:pick-upload`. Fixture mode: every model waits and uses the fixture audio; the version's cost is the estimate.

## An uploaded voice (28 November 2026)

Asked by the owner 28 November: a character can speak with a real voice instead of the made sample.

- **Data**: a file in `voices/`, `upload-<sha256 of the treated file>.mp3` (`isUploadedSample`), kept as a version and put in use (see "Models and versions"). The voice text stays and keeps its role: the writer's accent rules and the dialog's text field. Sample files are never deleted. It travels in setup sharing with the asset and the `voices/` folder.
- **Upload** (`voices:pick-upload`, free, the same in fixture mode): a file picker for audio or video (mp3, wav, m4a, aac, ogg, flac, mp4, mov, m4v, webm). A file without sound: "Tệp này không có âm thanh". It gets the same treatment as a made sample (mono, the first 12 s, −18 LUFS, mp3); shorter than 2 s: "Giọng mẫu cần dài ít nhất 2 giây".
- **Character dialog**: "Tải giọng lên" in the voice box (its tooltip says the first 12 seconds are used); the picked file becomes a version, in use, and plays. The two-way choice "AI tạo" / "Tải lên" of 30 November is gone since 3 December: made and uploaded voices are versions in one list. A version whose file is missing is not listed; if it is the one in use it stays so unless the user changes it.
- **In a video**: a character with an upload in use on disk gets it as its sample, ready, never made or priced; a missing file falls back to the automatic sample. A staged video follows an upload added or removed; a started video keeps what it recorded, as for any voice.
- **Speech prompt**: with an uploaded voice the sentence `That voice is described as: "…"` is left out, because the text may be only the guessed default and contradict the recording; the binding to Audio 1 stays.
- **Ready check**: characters with a version in use (made or uploaded) are compared by file, the others by voice text; so the same text with different files gives no warning, and one file shared by two characters does.

## Why the voice-making model changed (26 November 2026)

MiniMax Voice Design cost $3 a sample, of which the app used only the preview clip, and on the first live sample it gave a Southern accent for "miền Bắc". On 26 November the owner compared by ear Eleven v4, MiniMax Speech 2.8 HD and Gemini 3.8 Flash TTS; Gemini held the instructed accent. The owner's note: not quite studio quality, accepted.

## Why it changed (25 November 2026)

When the video model speaks, each clip invented a new voice from a fixed English sentence, so a character changed voice and accent between clips. The ten catalogue voices (and their ElevenLabs ids and sample clips) could not cover characters of other regions or nations and are removed, with the separately configured ElevenLabs key. Everything now goes through fal.

## Decisions (agreed with the owner)

- **A character's voice is a text**: `Asset.voice`, free Vietnamese, at most 200 characters (gender, age, region or accent, timbre, pace, attitude). It replaces `voiceId`. Saved characters with a catalogue voice got a text built from its row, for example `mai` → "Giọng nữ trẻ, miền Bắc, tươi sáng, tự nhiên", `tuan-anh` → "Giọng nam lớn tuổi, miền Bắc, trầm ấm, kể chuyện" (`withVoiceTexts`, run when the workspace is read).
- **Every character always has a voice; nothing blocks.** A character saved with an empty voice gets the default in the main process.
- **Default** (`defaultVoiceText`): "Giọng {nữ|nam} {trẻ|trung niên|lớn tuổi}, {region}, {timbre, pace}". Gender and age band come from `guessVoiceTraits` (unknown gender: female; unknown age: middle). Three variants per gender and age band; the first one no other character already uses is taken, so two characters never get the same default. Region: "miền Bắc" unless the name or description names another place first (Huế, Đà Nẵng, xứ Nghệ… → "miền Trung"; Sài Gòn, miền Tây, Cần Thơ… → "miền Nam") or a nationality ("người Hàn Quốc nói tiếng Việt").
- **Character dialog**, row "Giọng nói" under "Mô tả": a two-line field. Until the user types in it or picks a suggestion it shows the default and follows the name and description; after that it never changes by itself; emptying it returns to the default. No region chooser: region and accent are part of the text.
- **Suggestions**: three chips under the field, the same interaction as "Định hướng" (the label on the chip, the full text on hover, one click fills the field). The user's own text AI is asked from the name and description when the dialog opens and about a second after the description stops changing; stale answers are dropped. While waiting nothing is shown (the shimmer line "Đang gợi ý giọng…" was removed 30 November); on failure, or when the text AI is not the user's own, nothing. Fixture mode returns the three default variants.
- **Listen**: replaced on 3 December by versions (see "Models and versions"): every version row under "Giọng" plays, and the paid hold "Giữ để tạo giọng" always makes a new version. Saving never needs a sample.
- **Words follow the voice** (writer and series direction): each character is listed with its voice text; the accent for the writing rules is read from that text (`accentOfVoice`: Bắc or Hà Nội → North, Trung, Huế, Đà Nẵng, xứ Nghệ → Central, miền Nam, Sài Gòn, miền Tây → South; anything else gets no accent rule).
- **Ready check**: two characters who speak in the videos with the same voice text (compared trimmed, case-insensitive, spaces collapsed) give the warning "{A, B} cùng giọng" with "Đổi giọng". A warning, never a block.

## The voice sample

- The automatic sample is made by `google/gemini-3.8-flash-tts` through the queue (video) or `orderPaid` (dialog, as the default model), purpose `character-voice`, recorded in usage. Input (`voicePlan`): `prompt` = "Xin chào! Đây là giọng nói của tôi. Hôm nay trời đẹp quá, mình ngồi xuống đây một lát rồi kể cho nhau nghe một câu chuyện nhỏ nhé. Bạn có muốn nghe thử không?" (brand-neutral, about 12 s); `voice` = a base voice; `style_instructions` = English sentences: who and accent ("A young Vietnamese woman, a native speaker with a Northern Vietnamese (Hanoi) accent."; Central: Huế, Southern: Saigon; no region found, for example a foreign speaker: "A young woman speaking Vietnamese with exactly the accent the description names."), then `The voice is described in Vietnamese as: "<voice text>".`, then "Speaking naturally, as in everyday conversation. Clean, dry, close-microphone studio recording with no background sound and no music." The output `audio.url` (WAV) is kept.
- **Gender and age** (`spokenTraits`): what the voice text states (`voiceTextTraits`: lowercase "giọng nam" is a male voice, "giọng Nam" or "miền Nam" the South); for what it leaves out, the character's name and description (`guessVoiceTraits`); then female for gender, and no age named. So a typed "trầm ấm, chậm rãi" on "Ông lão" speaks as an elderly man. The dialog uses its current, possibly unsaved, name and description.
- **Base voice**: Gemini's preset names are split into a female and a male pool from Google's published list; the preset is picked within the gender's pool by a stable hash of the normalised voice text (plus the variant for later versions).
- Treated with FFmpeg: mono, at most 12 s (`VOICE_SAMPLE` in `src/main/video/ffmpeg.ts`; every speaking model and the voice replacement accept a sample of that length), −18 LUFS, true peak −1.5, mp3. Shorter than 2 s is a failure.
- **Stored by content**: `<data folder>/voices/<sha256 of the request's identity>.mp3`, the identity being the endpoint, the preset and the style instructions, plus the sentence and variant when they are not the default (`voicePlan`). Any change to the model or to how the request is built makes new samples instead of reusing stale ones; earlier samples become unfindable and are made again on demand, and samples are never deleted automatically. Two characters with the same text and the same resolved gender and age share a sample; editing the text, or a character change that the text leaves to the character, points at another file. The dialog's address of a sample (`voices:urls`) carries the file's modification time, so a remade sample is never played from a cached copy.
- Price, list read 26 November 2026: $0.045 per 1000 characters; the preview text's 158 characters make about $0.007 (`VOICE_SAMPLE_USD`). The style instructions' characters are not billed (bill of 26 November: 0.158 units).
- Fixture mode: no network; the fixture dialogue gets the same treatment after a short wait.

## In a video: the voices step

- When a video starts (after the first hold) it records, per character who still has lines to speak, the voice text, the character's gender and age band at that moment and the sample file it uses (the request is rebuilt from these, so later edits never reach it; a video saved before 26 November has no recorded character and is treated as text only), and keeps them: editing a character later changes the next videos, never one already started. Until then a staged video follows the characters (and the price follows which samples exist). Old videos without recorded voices take them on resume.
- Missing samples are made alongside the stills, through the same marks, restart attachment, stop and resume as other paid steps; one automatic retry, then the video fails with the usual "Giữ để tạo tiếp". No speech segment of a character is sent before its sample exists.
- **Reading lines** (7 December 2026): the voice in use also reads the lines whose speaker is not on screen ([video generation](VIDEO_GENERATION_DECISIONS.md), "Lines read by a voice model"). A video's voice records the preset of the version in use (made versions with a recorded model; the automatic sample's preset), so the reading uses the same model, preset and description; an upload is read by HeyGen Voice from the sample. A version made before models were recorded cannot read. The sample in use is also the reference voice when a speaking model's own voice is replaced (cut to its first 30 seconds; under 2 seconds that model is passed over), see "Voice replaced after the clip" in [video generation](VIDEO_GENERATION_DECISIONS.md).
- Cost: the group "Giọng nhân vật", listing only samples the video had to make; it is part of the first hold's price. A batch counts a sample shared by several videos once. The progress list shows "Tạo giọng nhân vật" only when something had to be made.

## Not verified

- The Central accent and foreign-speaker texts with the new model (only Northern was heard).
- Whether two characters on the same preset sound distinct enough.
- The gender of Gemini presets other than Leda (female) and Charon (male), which were heard. The genders of the Eleven, MiniMax, xAI and HeyGen presets are taken from their names.
- Every model except Gemini 3.8 Flash TTS is unheard through the app; its request shape is taken from fal's schema only.
- The billed characters of the eight models added 3 December are unmeasured; the price assumes, as Gemini's bill showed, that only the spoken sentence is billed.
- Whether the speaking models (Happy Wan by default; Wan 3.0 and MiniMax H3 Max as fallbacks) hold the voice and accent from the reference sample across clips (fal does not document what the audio references do).
- Wan 3.0 reference-to-video has no start frame: the still is only a reference, so its first frame may differ from the picture.
- The billed units of both reference-to-video endpoints.
- Whether the video models hold an uploaded real voice across clips.
- Only the first 12 s of an uploaded file are used; whether a later part would be a better sample is not judged.

## Sounds without words — 13 November 2026

A line may end with one sound in square brackets when the story calls for it: `[cười]`, `[cười khẽ]` or `[thở dài]` (`src/shared/cues.ts`). The writer may use it at most twice per script. The speech prompt describes it after the quoted words ("then they laugh softly"); subtitles skip it; it is not counted as a word in lengths and prices.
