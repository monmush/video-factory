# M5 Studio — docs

Updated 10 December 2026. The Electron app under `src/` covers series (with formats, a budget per video and places chosen per script), the shared library with AI-made pictures and voices, the script board with a session chat agent, a staged plan per script ("Dàn dựng"), video generation (pictures, speaking and moving clips, voices read or replaced, local assembly with subtitles, several videos at once, fixes in place), downloads, disk-space care and access for outside AI agents. Five videos were finished live the earlier way, two on 13 November and three on 21 November, when a future operator went from first launch to a finished video in 27 minutes. Library pictures ran live on 4 December, one paid fix with new words ran on 7 December, and the new picture and video models and the voice replacement had a small paid test on 10 December; most parts built since 25 November, including budgets, outside agents and the narrated formats, have run in fixture mode only. No video has been accepted by the pilot client, and repeatable economics are not validated.

These documents are the lasting product reference and are tracked in git. Private material (business context, client observations, expenses, research) is kept in `local/`, which git ignores and is never published.

**Start here:** read [video generation](VIDEO_GENERATION_DECISIONS.md) for how a script becomes a video, then the document for the area you are changing. Agreed technology: [stack and skills](TECH_STACK_AND_SKILLS.md).

## Documents

| Document | Owns | Status |
| --- | --- | --- |
| [Stack and skills](TECH_STACK_AND_SKILLS.md) | Stack, MVP architecture, data folder, bring-your-own-AI rules, code rules, project skills | Agreed |
| [Series setup and workspace](SERIES_SETUP_DECISIONS.md) | Series as a saved record, the direction drafted from a rough description, library references, clean place photos, pictures of a place or character made by AI, series page, the shell (rail, sidebar, steps, appearance) | Built; direction tried with real AI on scripts only; library pictures run live on 4 December; place photo check fixture only |
| [Script board](SCRIPT_BOARD_DECISIONS.md) | From a series request to approved scripts: cards, references, variants, session chat agent, Dàn dựng, product per video | Built; fixture mode for the newest parts |
| [AI models](MODEL_DECISIONS.md) | The four kinds of model, the catalogue and why each model is or is not offered, where a model is chosen (series, video, one scene), what a video shows about its models, the rule when a model cannot take a request, other video formats later | Built 4 December, updated 10 December; the newer models and their prices checked by a small paid test on 10 December, none yet used in a real video |
| [Scripts to videos](VIDEO_COMMIT_DECISIONS.md) | Ready check, all-in price, the decision to name models ("Mô hình"), "one video first", moving between Kịch bản and Video, batch button | Built |
| [Budget per video](BUDGET_DECISIONS.md) | The price before dàn dựng learned from finished videos, the series budget ("Ngân sách") and the model and length it allows, director limits, a video's ceiling while it is made ("Cần thêm $X để xong"), the price tools | Built 9–10 December; fixture mode only |
| [Video generation](VIDEO_GENERATION_DECISIONS.md) | Recipe, shot list and build, pipeline (the video model speaks), video models, subtitles, several videos at once, a batch left running, stop and resume, never pay twice | Built; five videos finished live the earlier way (13 and 21 November), most later parts fixture mode only |
| [Directing rules](DIRECTING_RULES.md) | Rules that turn a script into a shot plan, prompt building, still checks, products drawn in the scene, failure table, flexible direction | Built; the directing pass ran live on 13 November, the rules added since (19 November, 7 December) fixture mode only |
| [Reviewing and fixing videos](VIDEO_REVIEW_DECISIONS.md) | Fixes in place, the pause, series look, learned preferences ("Ghi nhớ"), videos made the old way, step 4 "Tải xuống" (watch, select, save) | Built, fixture mode only, except one paid fix with new words on 7 December |
| [Series material](SERIES_MATERIAL_DECISIONS.md) | What a series keeps from its videos ("Tư liệu"), the shared scene, when a later video reuses a picture or a moving clip, the operator's controls | Built 25 November; fixture mode and one real staging |
| [Voices](VOICE_DECISIONS.md) | A character's voice as text, default and suggestions, the voice sample by content, the voices step, unverified points | Built 25 November to 7 December; Gemini 3.8 Flash TTS run live, the other voice models fixture mode only |
| [Disk space](STORAGE_DECISIONS.md) | What the app keeps on the Mac and what it deletes: shared copies, what a finished video gives up, the pass every six hours, room before paid work, "Dung lượng" in Cài đặt, archiving a batch (pictures and clips deleted 14 days later) | Built 4 December, fixture mode on a copy of real data, reviewed once; not yet run on the data folder in use |
| [Outside agents](AGENT_ACCESS_DECISIONS.md) | What an AI agent outside the app (Claude Desktop) may read and edit, the paid rule, the local server's security, the connection file, the bridge and the bundle | Built 7–8 December, paid steps included; fixture mode only, not yet installed in Claude Desktop |
| [Design lessons](DESIGN_LESSONS.md) | What repeated feedback teaches: no dead ends, primary colour, prices, holds | Current rules |

## Reading rules

- **Agreed requirement:** explicit owner direction. **Tested result:** an actual artifact and a recorded judgment; one good sample does not establish reliability.
- **Estimate:** not a final charge; unknown cost is not zero. Prices and limits of AI models are snapshots (catalogue 4 December, prices 10 December 2026); recheck them before new paid work.
- More recent explicit feedback takes precedence. Update the owning document instead of appending conflicting instructions across files.
- Production retry concepts do not authorize paid experimental retries. Never make a paid fal call (ElevenLabs is reached only through fal) without the owner's approval of model, scope and estimate.

## Local only (`local/`, not published)

- `local/docs/`: users and goals (read first: who we build for, the product goals in order, the current project goal), the product brief, feasibility results, the two user sessions at the pilot client and the observation guide, the pilot's script reference and the expense log.
- `local/archive/`: finished one-time material, by date (`2026-11-19/README.md` says what each item was and where its content went).
- `local/PROJECT_CONTEXT.md` (the pilot's terms and constraints), `local/TODO.md` (the task list), `local/assets/`, `local/experiments/`, `local/prototypes/`, `local/references/hyan/`, `local/references/ui-patterns/`.
- Tracked reference: [T3 Code reference pack](../references/t3code/README.md), the source of the ported UI primitives.
