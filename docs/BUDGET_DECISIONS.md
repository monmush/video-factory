# Budget per video

Built 9 December 2026 on branch `t3/budget-first`, checked in fixture mode only. No budgeted video has been made with real providers.

The operator sets how much one video may cost and how long it is. Models are chosen in "Mô hình", with or without a budget; under a budget, kinds left on Tự động take the best models the amount affords. Each price shown before a video is made comes from what finished videos really cost. While a video is made, it never spends past its ceiling by itself.

## The price before dàn dựng

`src/shared/cost/before-staging.ts`.

- **Before dàn dựng**, the price of a video is the price per promised second × the script's length. The price per second is the sum of the parts the series' format makes, each learned on its own (`kindUsdPerSec`, `readingUsdPerSec`, `MadeBefore`):
  - pictures, by the picture model;
  - talking clips (with their replaced voice), by the talking-video model, only for formats whose speaker is seen;
  - moving clips, by the motion model;
  - sounds, by the sound model;
  - the voice-over read by a voice model ("Lồng tiếng": the narrator's lines and character voice samples), whatever the models. The voice is chosen on the character, so it has no model in "Mô hình".

  Which parts a format makes is `kindsMade` (`src/shared/cost/before-staging.ts`): "Kể chuyện có giọng đọc" and "Video không lộ mặt" (`speakerUnseen`) make pictures, moving clips, sound and the voice-over, never a talking clip; the other formats and a series without a format make all four model kinds. Videos made the other way (`job.speechReadOnly` differs) are never learned from, so dialogue videos do not teach a narrated series.

  Each part is learned, in this order:
  1. from the series' own finished videos made with that part's model;
  2. from every finished video in the data folder made with that part's model;
  3. only when neither has any, from the typical shape for that part. The voice-over's typical price is 16 characters a second at the dearest voice model's rate; it is 0 for formats whose speaker is seen. No narrated or faceless video has been finished yet, so their first estimate uses the dialogue shape for pictures, moving clips and sounds; it is not measured.

  Before 9 December evening a video counted only when all four models matched. Finished Omni Flash videos had an older motion model than Tự động picks now, so none matched, and the panel showed Omni Flash about twice too high.
- **Which videos count**: only finished videos (`done`) with recorded charges and a known length. Failed, stopped and unstarted videos are left out. Each part takes the **median** over the videos, so one odd video does not pull it.
- **The typical shape** is `TYPICAL_SHAPE_PER_PLANNED_SEC`: 0.42 pictures, 1.3 speaking-clip seconds, 0.55 moving-clip seconds and 0.16 sounds. It was measured on finished videos on 9 December. Before, it was 0.38 pictures, 2.7 speaking seconds and 1.0 moving seconds. Real videos never paid for that many speaking or moving seconds.
- **What a finished video counts** is its first pass (`firstPassByKind`): the first charge of each step, grouped by kind. Redos and fixes are left out.
- **The voice replacement** costs the clip seconds sent × $0.01 (`voiceSwapUsd`). Fifteen billed dubbings showed that the bill counts the clip only. The sample and the result are not billed.
- **Measured** on real finished videos, compared with what each video's first pass really cost:

| Video | Real first pass | Before | Typical shape | Learned |
|---|---|---|---|---|
| Omni 19.4 s | $1.31 | $3.95 (+202%) | $2.64 (+102%) | $1.41 (+8%) |
| Omni 20.0 s | $1.46 | $4.07 (+180%) | $2.72 (+87%) | $1.35 (−7%) |
| Wan 3.0 19.8 s | $4.62 | $7.92 (+71%) | $4.31 (−7%) | $4.09 (−11%) |
| Wan 3.0 35.0 s | $7.39 | $13.99 (+89%) | $7.62 (+3%) | $7.25 (−2%) |
| Wan 3.0 44.0 s | $9.17 | $17.61 (+92%) | $9.59 (+5%) | $9.13 (0%) |
| Wan 3.0 36.1 s | $7.91 | $14.45 (+83%) | $7.87 (0%) | $7.85 (−1%) |

- **Known limit.** One typical shape cannot be close for every series. Moving seconds per promised second range from 0 to 1.37, depending on how a series is staged. So a series' first video, in a data folder that has no video on its models, may still be 30–100% off. Learning closes the gap after one finished video.
- **After dàn dựng**, the price is still the exact `costToFinishUsd` of the plan.

## Where the budget lives

Rebuilt 9 December 2026, late, on branch `t3/format-aware-model-budget`. Before, the budget held the talking-video model and the panel listed four models to pick from, while "Mô hình" offered fourteen for the same kind and opened the budget panel instead; a narrated series was offered talking-video models it never uses. Then: **the budget panel is how much and how long; "Mô hình" is which models.** Since 9 December, night (see "One question per field" below), the budget is only how much; "Độ dài" is how long.

- **`series.budget = { usd, autoModels }`** (`src/shared/cost/budget.ts`, validated by `seriesBudget`). `usd` is the amount for one video. `autoModels` is what Tự động follows under that amount for the kinds the operator left on Tự động; main computes it (`autoUnderBudget`) and saves it, and picks it again when the amount, the length, the picks or the learned prices change (`setBudget`, `budgetChecked`, `repickAutoModels`, and `repickAllAutoModels` at start). Models picked by hand live in `series.models`, per kind, as before the budget existed.
- **`seriesPickedModels(series)`**, the one rule: a kind picked by hand uses its pick; a kind on Tự động uses the budget's `autoModels` when there is a budget, otherwise the default.
- **Saved series are moved on load** (`withoutOldSeriesFields`): an old budget `{ usd, model, auto: false }` becomes the amount plus `speech: model` picked in the series' models; `auto: true` leaves nothing picked. Both start with `autoModels` on the old model until they are picked again at start.
- **Tự động under a budget** works on the kinds the format makes. Each kind has its own order of steps (`AUTO_STEPS_UNDER_BUDGET`):
  - talking clips: Happy Wan, Veo 3.1 Lite, HeyGen Video;
  - moving clips: Happy Wan, HeyGen Video, Veo 3.1 Lite;
  - since 10 December 2026. Before, both kinds stepped Happy Wan, MiniMax H3 Max Turbo, Veo 3.1 Lite, Gemini Omni Flash 1.2. MiniMax H3 Max Turbo left because the owner heard it speak Vietnamese worst; Gemini Omni Flash 1.2 left because, since its price was corrected, it costs more than Veo 3.1 Lite and so is never the cheaper step. Talking clips try Veo 3.1 Lite before HeyGen Video; moving clips the other way round, so each step is cheaper than the one before;
  - pictures and sound: no agreed order, so Tự động keeps the default (GPT Image 2.6, Sound Effects v3).

  It keeps the best quality the amount affords at the series length, stepping down first in the kind that costs most for this series (measured at the top model of each kind), and only when that kind reaches the end of its order does the next kind step down. Kinds picked by hand stay as picked. When nothing fits, it takes the cheapest combination by its computed price, wherever it sits in the order. The order does not have to fall in price: a series' learned prices can make a later step dearer (HeyGen Video is paid for at least 5 seconds a clip, Veo 3.1 Lite for 4, 6 or 8), and such a step is then simply never the one that fits. The prices per second come from the typical shape until a series has finished videos, so these minimum lengths are only counted once videos on that model have been paid for.

  Computed 10 December 2026 from the code, with no finished videos (the typical shape), GPT Image 2.6 and Sound Effects v3:

  | Budget, length, format | Tự động picks | Price |
  |---|---|---|
  | $3.00, 20 s, dialogue | Veo 3.1 Lite talking, Happy Wan moving | $2.91 |
  | $2.50, 20 s, dialogue | HeyGen Video talking, Happy Wan moving | $2.42 |
  | $1.50, 20 s, dialogue | HeyGen Video talking, Veo 3.1 Lite moving (nothing fits; the cheapest) | $1.76 |
  | $2.50, 20 s, dialogue, Gemini Omni Flash 1.2 picked | Omni Flash talking (picked), Veo 3.1 Lite moving | $2.98, over |
  | $1.50, 45 s, narrated | HeyGen Video moving | $1.48 |

  Measured before 10 December 2026 on the series measured below, with the old order: $2.50 at 20 s picked MiniMax H3 Max Turbo talking and Happy Wan moving ($2.39); $3.00 Happy Wan for both ($2.61); Gemini Omni Flash 1.2 picked, Happy Wan moving ($1.45).

- **A length fits** when Tự động on every kind can fit it (`lengthFitsBudget`). The models in effect at a length are the picks plus Tự động (`modelsInEffect`, `priceInEffect`).
- **Picks that break the budget are never silent.** Saving an amount never changes the length or a pick; when the video is then over the amount, the "Giá mỗi video" row says so (below). Picking a model, or changing the length, that would put the video over the budget is refused (`budgetChecked`, `assertLengthFits`) with `Video N giây khoảng $P, trên ngân sách $B` followed by `vì mô hình đã chọn (X). Dùng Tự động hoặc chọn mô hình khác ở Mô hình` when Tự động would fit, otherwise `Dài nhất vừa ngân sách: M giây` or `Không độ dài nào vừa ngân sách này`. Setting a kind back to Tự động is never refused.
- **A new series can have its budget from the start.** The home "Series mới" form has "Ngân sách", "Độ dài", "Mô hình" and "Giá mỗi video", as on the series page; its prices come from `newSeriesBudgetPrices(format)` (no series videos). Creating the series saves the budget with Tự động's models at once (`saveNewSeries`) and refuses a length picked over the budget with the same sentence.
  - A length the operator picked is saved once the direction has been drafted (`budgetOnceDrafted` through `setBudget`, or `lengthOnceDrafted` without a budget), because writing a length earlier would stop the drafting. It wins over a length stated in the description; without one, the drafted length stays, even over the budget. If the operator changes the budget in the meantime, the budget step is skipped.
  - From outside, `create_series` takes `budget_usd` (with `target_seconds` as its length) through the same path.
- **Any amount above zero is accepted.** Until 9 December, night, an amount below the shortest video on the cheapest models was refused (`budgetTooSmall`). Nothing downstream needs that refusal: Tự động takes the cheapest combination, the director gets its floor, and every video waits for a choice or at its ceiling. The "Giá mỗi video" row shows the red price with no action, so the operator raises the amount.
- **A budget belongs to the series.** `set_budget`, `set_models` and `read_prices` work with a series id alone, from outside and in the chat. Tools that offer this have `withoutSession` in `src/main/chat/tools.ts`; outside, their `session` argument is then optional.
- **The lengths** are the series "Độ dài" choices (`GUIDE_LENGTH_CHOICES` and `lengthChoices`), one list for the series page and the home form.
- **Activity log:** `budget-set` records the amount, the length, the models in effect and the price per video.
- **A floor under the director limits** (9 December, night). Under a budget the estimate assumed the director gets only the pictures and moving seconds the amount leaves (`limitsFromBudget`), so for a format without talking clips every length "fit": at $1.50 a narrated video of 3 min 30 was priced $1.50 with about seven pictures, not a usable video. Now the limits never go below `SHARE_OF_FULL_VIDEO_KEPT_UNDER_BUDGET` (half) of what the same video gets without a budget: pictures and moving seconds of the typical shape in the limits given to the director, and the picture and moving parts of the learned price in the estimate (`priceBeforeStagingUsd`). The moving-second floor is set aside before the pictures are counted. A length that needs less than that is over the budget, shown with its floor price. Brand-neutral: the same share for every format and series.

## A video's ceiling

`src/shared/cost/ceiling.ts`; the runner in `src/main/video/runner.ts`.

- **Fixed once, when spending starts or goes on**, and stored as `job.ceilingUsd`. One decision for every start (`startUnderBudget`, `src/shared/cost/budget-start.ts`; the runner's `spendingStarts` for the hold button, "Giữ để tạo hết", orders, `make_videos` and the assistant):
  - normally, the budget × 1.3 (`ceilingOfBudget`, the same 30% room as the batch maximum);
  - for a video kept over budget (`keptOverBudget`), the larger of the budget and its price, × 1.3 (`startingCeilingUsd`).

  The price counts what the video already spent (`priceWithSpentUsd`: spent, in flight and still to make). Changing the budget later does not move the ceiling of a video that has one.
- **A video started before its series had a budget** (9 December evening) has no ceiling until it goes on. When it is started again or continued (failed, stopped or paused for review), it gets one by the same rule. If what it spent plus what it still needs is over the budget and it was not kept, it waits for the operator like a staged video over budget. It cannot be staged again without losing what it made, so its card shows only "Giữ nguyên", and the refusal says `Video bắt đầu trước khi có ngân sách và vượt: đã chi $A, tổng khoảng $X trên $Y. Chọn Giữ nguyên để tạo tiếp.` A video the app goes on making after a relaunch also gets its ceiling then (`ceilingOnRelaunch`); the runner holds it there like any other. Finished videos and series without a budget are untouched; fixes by hand keep their own rule.
- **A video stopped at its ceiling stays held.** A video that has a ceiling, is not being made, and whose spent plus cost to finish passes its ceiling (`cannotGoOnUnderCeiling`) is not counted or started by "Giữ để tạo hết" or `runAll`. Starting it alone holds it again with the price to go on (`heldBeforeGoingOn`, never $0), so its card shows Tiếp tục. From outside, `list_videos` and `read_prices` show it as waiting at its ceiling (`ceilingWait`), and `continue_video` works on it.
- **The runner holds what would pass it.** Each paid step's price is added to what is spent, in flight, and still being sent (`withinCeiling`; without the last, a fixture run sent all speaking clips at once and passed the ceiling). A step that would pass the ceiling is held; the other steps go on.
  - The comparison has no rounding room: $1.299 spent and a $0.004 step pass a $1.30 ceiling only if they fit exactly (`mayPayUnderCeiling` allows floating-point error only).
  - When only held steps are left, and nothing is busy or in flight, the video stops with `atCeiling = { neededUsd, at }` (`stuckAtCeiling`, `heldAtCeiling`).
  - `neededUsd` is the larger of what is spent and in flight plus the cost to finish, minus the ceiling, and what the cheapest held step needs, rounded up to the cent. It is never 0.
- **A send whose answer was lost keeps its money.** When the app sends a paid step, it saves the step's price with its attempt mark (`job.reservedUsd`, `withSending`). Until the app learns whether the provider got it, that price counts as spent (`committedUsd`), also after a restart. The step is let through to ask the provider even when no room is left. When the answer is "not sent", the mark and its price are dropped (`withoutSending`) and the step is priced again.
- **A step that may be free goes first.** A picture that may be reused (from Tư liệu, another video or the character's look) and a moving clip replayed from Tư liệu are priced at 0 until the paid send is needed. At that point the runner checks the ceiling again, with the other sends underway (`mayStartSend`, in `markSending`). If it does not fit, nothing is sent; the picture is marked `paidNeeded` and the step is held at its full price from then on.
  - Other videos keep going.
- **Automatic redos at the ceiling.** The lettering check and the longer attempt for a cut-off speaking clip decide in the same update that discards the clip whether the replacement, at its real length, fits with the sends underway (`redoFits`, `heardWithinCeiling`). When it does not, the clip is kept.
- **Fixes by hand are not blocked.** A fix, or a retry of one scene, raises the ceiling by its own price (`raisedForWorkByHand`).
- **Tiếp tục** (`continueAtCeiling`) raises the ceiling by `neededUsd` and resumes the video. The price shown on the button must still be the price, checked again inside the job update; otherwise it is refused with `Giá đã đổi, xem giá mới rồi giữ lại` (and an outside agent's daily allowance is given back). **Dừng** (`stopAtCeiling`) clears the wait; the video stays stopped. Only Tiếp tục resumes it: `resumeJob` leaves a waiting video as it is, "Giữ để tạo hết" and `runAll` leave it out, and `start` refuses it. A fix by hand clears the wait.
- **The status** of a video waiting at its ceiling is `stopped` with `atCeiling` set. `review` was not used, because it means the test-video pause in many places. Its plain "Giữ để tạo tiếp" is hidden while it waits.
- **Activity log:**
  - `video-over-budget` is recorded after dàn dựng when the exact price is over the budget, and for every staged video over it when the budget is set or Tự động's model changes, once per video for each budget amount (`overBudgetNotedUsd`);
  - `video-kept-over-budget` when the operator chooses Giữ nguyên;
  - `video-ceiling` (`waiting`, `continued`, `stopped`) records the amount needed, the ceiling and what was spent.

## A staged video over its budget does not start

`waitsForBudgetChoice` (`src/shared/cost/budget-batch.ts`): a video that is staged, not started, not kept, and whose exact price is over the budget.

- **It waits for the operator.** Its card at Dàn dựng and at Video shows its price in red with "Đưa về ngân sách" and "Giữ nguyên" in place of the start button.
- **Every start path holds it back:**
  - `start` refuses it with `Video vượt ngân sách: $X trên $Y. Chọn Đưa về ngân sách hoặc Giữ nguyên.`;
  - "Giữ để tạo hết N video" (`runAll`) skips it; the budget meter's count includes it;
  - an order leaves it out (`over-budget`), and its quote counts it (`OrderQuote.overBudget`).
- **Giữ nguyên** sets `keptOverBudget`. After that the normal start button appears, and the ceiling is the video's own price × 1.3.

## Đưa về ngân sách

`fitToBudget` (`src/main/budget.ts`).

1. **A script longer than the series length** (`lengthFit` says long) is shortened first, on the operator's own Claude, with the same instruction as "Rút gọn". It is rewritten in place even when sent to Video, because its video has not spent anything (`agentRewrite`'s `openToEdit`).
2. **Then it is staged again.** A shortened script is staged with the normal budget limits for its new length. A script that was not long is staged with tighter limits.
3. **The result is reported, not chased.** A script the writer could not shorten is not staged again; the panel says "N kịch bản chưa rút gọn được". A video still over budget after this shows "Vẫn vượt, $X" with the same two choices (`fitToBudget` on the job). Nothing runs again by itself. The mark `fitToBudget` is dropped when the video's models change, because the fit was measured on the old models; otherwise the card would say "Vẫn vượt" for a fit that worked.

## Director limits

- **With a budget**, the director is told how many pictures and how many moving seconds fit (`limitsFromBudget`, `src/shared/cost/director-limits.ts`), never fewer than half of a video without a budget (see the floor above). This text is added to the motion rule of the shot-list prompt. It comes first.
- **"Đưa về ngân sách"** stages the video again, with tighter limits (`tighterLimits`):
  - moving seconds are cut first, then pictures;
  - at least one picture is kept.
- **In fixture mode** the shot list comes from rules, not from the director, so the limits have no visible effect there.

## What the operator sees

All copy is Vietnamese. Prices use `formatCost` ("$2.00").

- **Series settings**, Video section, one question per row: "Ngân sách", "Độ dài", "Mô hình", "Giá mỗi video", then "Nhắc sản phẩm", Intro, Outro. The same four rows on the home form. See "One question per field" below.
- **"Mô hình"** (series page, home form, the Video page's chip) is the only place models are chosen, with its full list per kind, and shows only the kinds the format makes (a narrated series has no "Video nhân vật nói"). Every row shows the model's own unit price (see [model decisions](MODEL_DECISIONS.md), "What a model row shows"), with or without a budget. With a budget, a model that would put the video over it (the price of one video at the series length with that model, the other kinds as they would then be, Tự động picking again) is dimmed, cannot be picked, and shows "$P / $B" instead: the only whole-video number in the list. The model picked now stays selected even when over. Tự động is always there and names the model it follows, with that model's unit price. The whole-video price is shown once, in the "Giá mỗi video" row, and changes as soon as a model is picked. The chip names the models really used: those picked and those Tự động moved off the default.
- Before 9 December late, the panel listed four talking-video models with "dài nhất N giây", and under a budget "Video nhân vật nói" in "Mô hình" opened the panel.
- **The budget meter** (`BudgetMeter` in `budget-bar.tsx`) is the only budget item in the toolbar of Kịch bản, Dàn dựng and Video, in the same place: "$X / $Y" over a thin bar, muted within the budget and red over it. In a narrow column the "/ $Y" part is hidden. A red count sits beside it when videos are over the budget or waiting at their ceiling. Without a budget there is no meter and the toolbar is as before.
- **Tapping the meter** opens the exceptions. First one sentence on what the number is made of, leaving out parts that are zero. Then one row per exception (number, title, red price and that step's actions), and the "all" action once at the top when there are two or more. Focus stays on the meter unless the popover was opened from the keyboard, so Enter cannot stop or restage a video by accident. The list scrolls when long.
  - **Kịch bản**: "Ước tính N kịch bản chưa gửi làm video" (or "Giá" when all are staged), counted by `batchTotal`. An unstaged script over the budget: "Khoảng $X" with "Rút gọn"; "Rút gọn cả N" at the top. "Rút gọn" rewrites on the operator's own Claude to fit the series length, keeping the main idea and the closing line. With paid text chosen in Settings, it and "Đưa về ngân sách" refuse with `Rút gọn cần Claude của bạn: chọn Claude ở Cài đặt → AI viết văn bản`; they never pay for text. A staged script over the budget shows the Dàn dựng actions.
  - **Dàn dựng**: "Giá N video chưa bắt đầu tạo". A video over the budget: its price, "Đưa về ngân sách", "Giữ nguyên"; "Đưa cả N về ngân sách" at the top.
  - **Video**: spent, underway and still to make from `batchSpending` (see "The batch total" below), then "N video xong, M trong ngân sách" once the batch is settled, and how many videos started before the budget are not counted. Videos waiting at their ceiling come first ("Cần thêm $X", "Dừng", hold "Tiếp tục $X"), then videos over the budget ("Giữ nguyên" only for one already started).
- **Cards mark only the exception.** A script card at Kịch bản, and a card at Dàn dựng and Video, shows its price in red when it is over the budget, with the card's own actions. A card within the budget shows nothing about the budget. A card at its ceiling keeps "Cần thêm", "Dừng" and "Tiếp tục".
- **Buttons**: each toolbar keeps its step actions, at most one filled and one outline button. When the column is too narrow for one line, the toolbar wraps to a second line rather than cutting the meter off.

## The batch total

`batchSpending` (`src/shared/cost/batch-spending.ts`) is the one count used by the Video toolbar and by `read_prices` for the scripts sent to Video. The same state gives the same number in both.

- **Which videos count:** those made under a budget (they have `ceilingUsd`) and those not started yet. A video started before the series had a budget is left out until it gets a ceiling; `read_prices` says how many were left out. The cap is the number counted × the budget.
- **Spent** is what the video was charged (`spentUsd`).
- **Underway** is what was sent and not answered yet: `committedUsd` − spent (steps in flight and sends whose answer was lost).
- **Still to make** is the cost to finish (`costToFinishUsd`) of a video that goes on: running, waiting, paused for review, or waiting at its ceiling. A finished, failed or stopped video adds nothing. A video not started adds its price: the exact price after dàn dựng, otherwise the estimate from its length.
- **The total** is spent + underway + still to make. Once every video is finished or stopped, it is what was spent.
- **Scripts not sent to Video** are counted like the Kịch bản and Dàn dựng toolbars (`batchTotal`, the price of each against count × budget); `read_prices` reports them on their own line.

Before 9 December evening the toolbar showed only what was spent ("Đã chi"), while `read_prices` added every script, those made before the budget too, against every script × budget.

## Chat and outside agents

- **`read_prices`** (free, chat and outside) gives:
  - the budget and the ceiling, and whether the format has talking clips;
  - the models in effect per kind, Tự động or picked;
  - the price per video as the "Giá mỗi video" row shows it, against the budget, and when over, the same one fix the row offers (Tự động for named kinds, or the length to shorten to), or that only a larger amount fits;
  - each script's price, marked as the exact price after dàn dựng or an estimate from its length;
  - for each script, whether it is over budget or kept, whether it waits for a choice (and whether it was already brought toward the budget), for a started video, what was spent, what is underway and what is still to make, its ceiling, and whether it waits at the ceiling;
  - the batch total of the scripts sent to Video, as the Video toolbar counts it, and the total of the scripts not sent yet, as the Kịch bản toolbar counts it;
  - the price of one video at each length with the models in effect;
  - for each kind the format makes, the price of one video at the series length with each model, marked "(vượt)" when it would break the budget.

  With `amount`, it also gives the longest length that amount reaches and the models Tự động would use.
- **`set_budget`** (free, chat and outside): `usd` (null clears the budget) and an optional `series`; no session is needed, no model. It never changes the length or a hand-picked model; an amount below the current price is saved and the answer says the video is over and to read the fix with `read_prices`. `seconds` is still accepted so old habits keep working: it is checked and saved like the length tool's. Its description says the length belongs to `target_seconds` (`update_series_direction` in the chat, `update_series` outside). It waits for a series direction still being drafted. It answers with the length, the models in effect, the price per video and the ceiling.
- **The length tools** (`update_series_direction`, `update_series`, `create_series` with `target_seconds`) go through `budgetChecked` and refuse a length over the budget with its price and the budget.
- **`set_models`** (free, chat and outside): `kind` (image, speech, motion, sound), `model` (`auto` or a model id) and an optional `series`; the "Mô hình" menu's choice, through the same save as the app (`saveSeriesChange`). It refuses a kind the format does not make and, under a budget, a model that breaks it, naming its price and the budget.
- **`fit_to_budget`** (own AI, chat and outside): "Đưa về ngân sách" for the numbers given. It answers what was shortened, what could not be, and what is being staged again; the new price is read with `read_prices`.
- **`keep_over_budget`** (free, chat and outside): "Giữ nguyên" for one video, only when the operator says so. It also works for a video started before the budget that is over it.
- **`shorten_scripts`** (own AI, chat and outside): the Kịch bản toolbar's "Rút gọn" for unstaged scripts whose estimate is over the budget (all of them when no numbers are given).
- **`create_series`** (outside) takes `budget_usd`, checked and saved as on the home form.
- **Starting an over-budget video that was not kept is refused** in `make_videos` (and left out of an order) with the price, the budget and these two tools. `list_videos` says the same.
- **`continue_video`** (paid, outside): the card's Tiếp tục. It is quoted at `neededUsd` and started only with the quote, within the daily limit.
  - `list_videos` names a video waiting at its ceiling with its ceiling, what it spent and the amount it needs; its quote names the new ceiling.
  - `make_videos` refuses it and points to `continue_video`.
  - `stop_video` on it (or without a number) is the card's Dừng.
- **The ceiling applies to outside agents too.** It belongs to the video, not to whoever started it. `make_videos` says so.
- **Chat rules and the server instructions** say to read prices first, offer 2–3 priced choices with `offer_choices`, and use `set_budget` for an amount, the series' `target_seconds` for a length and `set_models` for a model. The assistant never says it cannot see the price.

## Tried with a real Claude (9 December evening)

Fixture providers, the operator's own Claude for text and the director, a clone of a real data folder ("Hy An – Vợ Tươi Chồng Ghen"), budget $2.50 at 20 s (Gemini Omni Flash 1.2).

| Script | Action | Before | After | Time |
|---|---|---|---|---|
| #1, 63 s, 16 lines | Rút gọn | ~$7.40 | ~$2.35, 20 s, 8 lines | 57 s for both |
| #2, 58 s, 14 lines | Rút gọn | ~$6.81 | ~$2.35, 20 s, 7 lines | |
| Copy of a 31 s script | `shorten_scripts` | ~$3.64 | ~$2.35, 20 s, 8 lines | 32 s |
| #3, 52 s, staged | Đưa về ngân sách (shorten, restage) | $3.13 | $1.25, 20 s, 5 lines | 39 s + dàn dựng |
| #10, 20 s, staged | Đưa về ngân sách (restage only) | $2.92 | $2.38 | dàn dựng |
| 24 s, staged, Happy Wan picked by hand | `fit_to_budget` (restage only) | $3.68 | $3.25, "Vẫn vượt, $3.25" | dàn dựng |

- Shortened scripts keep the product line and the closing call to the shopping cart. They keep the turn of the story but lose texture: lines get clipped ("Sửa mặt à?"), and in #3 the husband drops out and Hy An speaks only the closing line.
- The series direction asks for "8 to 10 lines, 28 to 35 seconds". At a 20 s budget length the writer follows the length, so the direction and the budget disagree; the operator is not told.
- The director respected the limits it was given (one picture, no moving shot for the 52 s script).
- **Estimates before dàn dựng were high for this series:** a 24 s script was estimated at $2.82 and staged at $1.90; a 31 s script at $3.64, staged at $2.18. So "Rút gọn" offered to cut scripts that would fit once staged. Fixed the same evening (see below).

## The estimate after learning the series' shape (9 December evening)

Two changes in `before-staging.ts` and `director-limits.ts`:

- **A part with no series video on its model** learns the series' shape from its videos on any model (`shapeUsdPerSecOf`): how many pictures, speaking and moving seconds per promised second, priced at the new model's unit prices. Only then does it fall back to all videos on that model and to the typical shape.
- **Under a budget** the estimate caps pictures and moving seconds at the director limits the budget gives (`priceBeforeStagingUsd`).

Measured on the series of the tries above with Gemini Omni Flash (data of 9 December, 13:22); finished 20 s Omni Flash videos cost $1.31 and $1.46:

| Script | Before | After, no budget | After, $2.00 budget | Staged |
|---|---|---|---|---|
| 20 s | $2.35 | $1.45 | $1.45 | |
| 24 s | $2.82 | $1.74 | $1.74 | $1.90 |
| 31 s | $3.64 | $2.24 | $1.89 | $2.18 |

The series' Omni videos had no moving shots, so the learned moving part is $0.
- While "Rút gọn" runs, the scripts leave the toolbar count and total until they come back.

## Rút gọn on the cards (9 December 2026, evening)

The owner pressed "Rút gọn" on a full board and could not tell which card was being worked on, saw "Đang dàn dựng" on another card and saw cards change numbers. Reproduced on a copy of the 13:22 data with the real Claude:

- **The button itself** edited the unsent scripts in place, kept their order and numbers and started no dàn dựng. But the card only dimmed: the staging label and the price disappeared and nothing said why. The popover stayed open over the board. There was no undo.
- **Numbers that moved** came from new versions put right after their original (`copyScript`), which pushes every later card down one number. "Nhân bản" does this, and so did every assistant edit of a script sent to video, `shorten_scripts` among them.
- **A dàn dựng starting by itself** came from "Nhân bản" of a staged script: the copy is staged again from the original (`carryToCopy`). Shortening never starts one. The pill and the step tab both read the job's `planning`, which is cleared when the dàn dựng ends or fails.
- **`shorten_scripts` made a copy of every sent script**, even when its video had spent nothing, and then reported the original as "chưa rút gọn được".

What it does now (`shortened` in `src/main/budget.ts`, `agentRewrite` with `shortening`):

- **The card says what is happening.** While a script is shortened, its card keeps its place and shows "Đang rút gọn" with a spinner where the staging label sits (`changing: "length"`). On Dàn dựng the card stays, with "Đang rút gọn", then "Đang dàn dựng" when "Đưa về ngân sách" stages it again. When it fails or the writer finds nothing shorter, the old text stays and the card says "Chưa rút gọn được" (`notShortened`, cleared with the other marks).
- **In place unless a video was made.** A script with no video, or whose video has spent nothing (`editsInPlace`), is edited in place. A script whose video started or finished keeps its text; the shortened text becomes a new version of the same card ("bản N", "N/N"), added at the end of the board (`appendVersion`), so no other card changes number. The stack stays where it was; its top is the new version, with its own number.
- **Rút gọn only shortens.** A staged script then shows "Dàn dựng cũ"; "Dàn dựng N kịch bản" covers it.
- **Undo.** From the button, a toast "Đã rút gọn N kịch bản" offers "Hoàn tác" (`changeUndo` on each card, which also brings back the title and the length). From the chat it is the turn's undo.
- The popover closes when "Rút gọn" or "Đưa về ngân sách" starts; a refusal (for example paid text AI) shows in the board's toast.
- `shorten_scripts` passes the chat turn, says which scripts were shortened in place and which on a new version (with its number), and that nothing is staged again.

Checked on the copy (fixture media, real Claude): a staged unsent script by the button, a sent script with nothing spent and a finished video's script by the same function; numbers #1 to #16 unchanged, the finished one got #17 as bản 6 of its stack, the toast's undo and `board:undo-change` restored all three, and a cut Claude call left "Chưa rút gọn được". "Đưa về ngân sách" with the two phases was not run again; it uses the same path.

## Clicked in the built app (9 December, late)

Fixture providers, the operator's own Claude, a clone of the 13:22 data, budget $1.50 at 20 s. Each action below updated the meter number, the count badge and the open popover without a reload; acting in the Video popover updated the Dàn dựng popover and the cards (both read the same board and jobs).

- Mouse opens the popover with focus on the meter; Enter on the meter puts focus on the first action.
- Kịch bản: "Rút gọn" took a 63 s copy from 16 to 8 lines, within the budget.
- Dàn dựng: "Giữ nguyên" removed the row; "Đưa về ngân sách" on a 29 s script shortened it to 20 s and restaged it within the budget; "Đưa cả 2 về ngân sách" brought one in ($1.46) and left one at "Vẫn vượt, $1.54".
- Video: a running video whose ceiling was lowered while the app was stopped waited at it after relaunch ("Cần thêm $2.58"). "Dừng" cleared the wait; starting it alone held it again; "Tiếp tục" raised the ceiling to $2.93 and it finished.
- "Hoàn tác" in the folded assistant log answered "Đã hoàn tác."

## Clicked in the built app (9 December, late, models out of the budget)

Fixture providers, a clone of the 13:22 data, the dialogue series "Vợ Tươi Chồng Ghen" and a narrated series made on the home form.

- Dialogue, $2.50 at 20 s (before 10 December 2026, with the old order that stepped through MiniMax H3 Max Turbo): one line "Khoảng $2.39"; "Mô hình" shows Tự động on MiniMax H3 Max Turbo for talking clips; the talking list shows all thirteen models with the price of one video: Gemini Omni Flash 1.2 $1.45 (finished 20 s videos cost $1.31 and $1.46), Happy Wan $2.61 dimmed, Seedance 2.5 $11.89 dimmed.
- Happy Wan picked under $3.00, then $2.50 typed in the panel: "Khoảng $2.61" in red with "Dùng Tự động", "Lưu" disabled; "Dùng Tự động" brought it to $2.39. `series:update`, `set_budget` and `set_models` refused the same pick with the same sentence.
- Narrated, $1.50 on the home form: no "Video nhân vật nói" in "Mô hình"; 45 s about $1.48, built from pictures $1.26 (18 pictures, the director's limit), sound $0.14, the voice-over $0.07 and no moving seconds left; no talking clip. Without a budget the same video is estimated at $4.00.
- The first try showed every cheap moving-clip model a cent over $1.50: the director's limits left no room for the voice-over. They now count it (`limitsFromBudget`).

## One question per field (9 December 2026, night)

The owner, as an operator: choosing "Ngân sách" asked for the video length, and right after, "Độ dài" asked for the length again. A greyed model did not say why. Branch `t3/separate-video-budget-fields`.

- **"Ngân sách" is only the amount.** The chip shows the amount or "Không". Its popover has "Mỗi video" with a "$" field, "Lưu", and "Bỏ ngân sách" when one is set. Enter saves, Escape closes. Saving keeps the length and every hand pick; kinds on Tự động pick again (`setBudget`).
- **"Độ dài" is the only place for the length.** Without a budget its list is as before. With a budget each length shows the price of one video with the models in effect (Tự động picked again for that length, hand picks kept; `lengthRows`). A length that cannot fit is dimmed, cannot be picked, and shows "$P / $B", the toolbar meter's form. The saved length stays selected even when over.
- **"Mô hình"** shows "$P / $B" on a model it will not take (above).
- **"Giá mỗi video"** always shows the estimate for the length, format and models in effect: "Khoảng $X" without a budget (the series' price is shown without a budget for the first time), "Khoảng $X / $B" with one, muted within and red over. When over, one action beside it, in this order (`budgetFix`): "Dùng Tự động" when putting the kinds that break it back on Tự động brings it within; otherwise "Rút còn N giây", the longest length that fits with the hand picks kept; otherwise nothing, the amount must go up.
- **The floor** under the director limits (see "Where the budget lives") makes the long narrated lengths honest. A narrated series with no finished videos, $1.50, Tự động picked again per length ("After the floor" recomputed on 10 December 2026 with the new order of steps; "Before the floor" is as measured on 9 December with the old order):

  | Length | No budget | Before the floor | After the floor |
  |---|---|---|---|
  | 15 s | $1.34 | $1.34 | $1.34 |
  | 20 s | $1.78 | $1.38 | $1.38 |
  | 30 s | $2.68 | $1.43, 13 pictures, 4 s moving | $1.45, 13 pictures, 12 s moving |
  | 45 s | $4.01 | $1.48, 18 pictures, 0 s | $1.48, 11 pictures, 14 s |
  | 1 min | $5.35 | $1.48, 17 pictures, 0 s | $1.71, over |
  | 1 min 30 | $8.03 | $1.48, 15 pictures | $2.51, over |
  | 2 min | $10.70 | $1.49, 13 pictures | $3.39, over |
  | 3 min 30 | $18.73 | $1.50, 7 pictures | $5.90, over |

- **Checked in the built app** (before 10 December 2026, with the old order of steps) on a copy of the 13:22 data, fixture providers. Dialogue series "Vợ Tươi Chồng Ghen": no budget "Khoảng $4.48" at 30 s; $3.00 saved by Enter kept 30 s and moved Tự động to Veo 3.1 Lite, "Khoảng $2.80 / $3.00"; lengths from 1 min dimmed with "$3.90 / $3.00" and up; talking models over shown "$4.29 / $3.00" and so on. Wan 3.0 picked, then $2.50: red "Khoảng $2.87 / $2.50" with "Dùng Tự động", which brought Gemini Omni Flash 1.2 at $1.98. $1.50: red "$1.98 / $1.50" with "Rút còn 20 giây", which set 20 s at $1.35; 30 s stayed ticked in the list while over. Narrated "Chuyện Tiệm Bánh Nhỏ": $1.50 at 45 s fits at $1.48, 1 min and longer dimmed; $0.30 shows only the red price. The home form with "Kể chuyện có giọng đọc" and $1.00 offered "Rút còn 30 giây". The outside agent's `set_budget`, `read_prices` and `update_series` answered as above.
- **Not done:** when hand picks break the budget at every length and Tự động fits only at a shorter length, no single action fixes it; the row shows only the red price. Under a budget a shorter length can cost more than a longer one, because Tự động affords a better model at the shorter length.

## Not done

- On the home form "Độ dài" starts from the format's default length; a length stated in the description is only known after drafting, so it is kept only when the operator did not pick one.
- A video started before the budget that is over it can only be kept, not brought back to the budget.
- In fixture mode with the fixture text AI, "Rút gọn" reports a script as shortened without making it shorter, and director limits have no visible effect, so `fit_to_budget` leaves the price as it was. With the operator's own Claude both work (above).
- A script's mark that it was brought to the budget is kept when the budget amount changes.
- A script shortened under a stack (not on top) is shortened without being seen; only outside agents and the chat can name such a script.
- The ceiling counts the app's estimates of each step, not the provider's bill.
