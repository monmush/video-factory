# Budget per video

Built 9 December 2026 on branch `t3/budget-first`, checked in fixture mode only. No budgeted video has been made with real providers.

The operator sets how much one video may cost. The app picks the model and the length that fit. Each price shown before a video is made comes from what finished videos really cost. While a video is made, it never spends past its ceiling by itself.

## The price before dàn dựng

`src/shared/cost/before-staging.ts`.

- **Before dàn dựng**, the price of a video is the price per promised second × the script's length. The price per second is the sum of four parts, each learned on its own (`usdPerSec`, `MadeBefore`):
  - pictures, by the picture model;
  - speaking clips (with the voice steps), by the speaking model;
  - moving clips, by the motion model;
  - sounds, by the sound model.

  Each part is learned, in this order:
  1. from the series' own finished videos made with that part's model;
  2. from every finished video in the data folder made with that part's model;
  3. only when neither has any, from the typical shape for that part.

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

- **`series.budget = { usd, model, auto }`** in the saved series (`src/shared/cost/budget.ts`, validated by `seriesBudget`). There is no budget field on a session or a video. Old series have none and behave as before.
- **`model` is Tự động's pick**: the best model in `BUDGET_MODEL_ORDER` whose price at the series length fits the budget:
  1. Happy Wan
  2. MiniMax H3 Max Turbo
  3. Veo 3.1 Lite
  4. Gemini Omni Flash

  When none fits, it takes the cheapest. Main computes the pick with learned prices (`autoModel`) and saves it. It is picked again when the series length or its models change (`repickBudgetModel`).
- **Or the operator's pick** (`auto: false`, since 9 December evening): in the budget panel the operator picks Tự động or one model that fits the amount at the series length. A model that does not fit cannot be picked. Under a budget the speaking model is chosen only there: in the "Mô hình" menu, "Video nhân vật nói" has no list and opens the budget panel. The chips name the model really used. `read_prices` and the tools say whether the model is Tự động's or picked.
- **`seriesPickedModels(series)`** is what the app makes with. Under a budget the speaking model is always the budget's model; the motion model is the series' own pick, or the budget's model when there is none. The other kinds keep the series' picks.
- **A new series can have its budget from the start.** The home "Series mới" form has "Ngân sách" beside the models, empty by default, with the same panel as the series page (`NewSeriesBudgetChip` and `BudgetPanel` in `budget-chip.tsx`). Its prices come from the same estimate without series videos (`newSeriesBudgetPrices`). With a budget, the models chip shows Tự động with the budget's model. The draft survives leaving the screen like the other fields.
  - Creating the series checks the amount and the length with the same rule and refusal text as `setBudget` (`assertBudgetFits`, `budgetAt`), and saves the series with the budget and Tự động's model at once (`saveNewSeries` in `series-actions.ts`).
  - The length is saved by `setBudget` itself, once the direction has been drafted (`budgetOnceDrafted`), because writing a length earlier would stop the drafting. A length the operator picked in the panel wins; without one, `setBudget` keeps the drafted length when it fits, otherwise the longest that fits. If the operator changes the budget in the meantime, this step is skipped.
  - From outside, `create_series` takes `budget_usd` (with `target_seconds` as its length) through the same path.
- **Setting a budget sets the length too.** The series length is kept when it fits the budget; otherwise it becomes the longest length that fits (`lengthForBudget`). The operator can pick another length in the panel. A budget below the shortest video (15 s on the cheapest model) is refused with `Video ngắn nhất 15 giây cần khoảng $X`.
- **A budget belongs to the series.** `set_budget` and `read_prices` work with a series id alone, from outside and in the chat (`series`, otherwise the session's series). Without a session, `read_prices` gives only the budget and the price per model and length. Tools that offer this have `withoutSession` in `src/main/chat/tools.ts`; outside, their `session` argument is then optional.
- **The lengths** are the series "Độ dài" choices (`GUIDE_LENGTH_CHOICES` and `lengthChoices`: 15, 20, 30, 45 s, then 1 min to 3 min 30), one list for the series page, the home form and the budget panel. 20 s was added on 9 December: operators make 20-second videos, and with about $2.50 a video the gap between 15 and 30 s hid the length that fits. "Dài nhất" never says more than 3 min 30.
- **Activity log:** `budget-set` records the amount, the length, the model and the price per video.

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

- **With a budget**, the director is told how many pictures and how many moving seconds fit (`limitsFromBudget`, `src/shared/cost/director-limits.ts`). This text is added to the motion rule of the shot-list prompt. It comes first.
- **"Đưa về ngân sách"** stages the video again, with tighter limits (`tighterLimits`):
  - moving seconds are cut first, then pictures;
  - at least one picture is kept.
- **In fixture mode** the shot list comes from rules, not from the director, so the limits have no visible effect there.

## What the operator sees

All copy is Vietnamese. Prices use `formatCost` ("$2.00").

- **Series settings**, Video section: the row "Ngân sách". The chip shows "Không" or the amount. Its panel has:
  - "Mỗi video" with a "$" field, and the too-small line;
  - the length buttons "{N} giây"; a length that cannot fit is disabled;
  - one row per model: "Tự động chọn", "dài nhất N giây", and the price at the chosen length; a model that does not fit is dimmed, with its price;
  - "Bỏ ngân sách" (outline) and "Lưu" (primary).

  The models chip shows the model Tự động follows.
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
  - the budget and the ceiling;
  - each script's price, marked as the exact price after dàn dựng or an estimate from its length;
  - for each script, whether it is over budget or kept, whether it waits for a choice (and whether it was already brought toward the budget), for a started video, what was spent, what is underway and what is still to make, its ceiling, and whether it waits at the ceiling;
  - the batch total of the scripts sent to Video, as the Video toolbar counts it (spent, underway, still to make, total against the cap), and the total of the scripts not sent yet, as the Kịch bản toolbar counts it;
  - the price of one video for every model at each length.

  With `amount`, it also gives the longest length each model reaches for that amount.
- **`set_budget`** (free, chat and outside): `usd` (null clears the budget), an optional `seconds` and an optional `series`; no session is needed. A length no model can make for that amount is refused with the longest one that fits. It waits for a series direction still being drafted. `update_series_direction` saves a new length through the same path as the app, so Tự động picks its model again. It answers with Tự động's model, the price per video and the ceiling.
  - Without `model`, a series that had no budget gets Tự động; a series speaking model chosen before the budget is not a pick (`choiceAfterBudget`). A budget whose model was picked keeps the pick when it still fits the new amount and length; otherwise it goes back to Tự động and the answer says so. The same rule holds for the app's panel (which opens on Tự động for a series without a budget) and for every caller of `setBudget`.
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
- **Chat rules and the server instructions** say to read prices first, offer 2–3 priced choices with `offer_choices`, and use `set_budget` when one is picked. The assistant never says it cannot see the price.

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

## Not done

- On the home form the panel's length list starts from the series' default length; a length stated in the description is only known after drafting, so it is kept only when the operator did not pick one.
- A video started before the budget that is over it can only be kept, not brought back to the budget.
- In fixture mode with the fixture text AI, "Rút gọn" reports a script as shortened without making it shorter, and director limits have no visible effect, so `fit_to_budget` leaves the price as it was. With the operator's own Claude both work (above).
- A script's mark that it was brought to the budget is kept when the budget amount changes.
- "Nhân bản" and the other hand-made versions are still put right after their original, so later cards change number; and "Nhân bản" of a staged script starts a dàn dựng of the copy by itself. Only assistant edits add versions at the end.
- A script shortened under a stack (not on top) is shortened without being seen; only outside agents and the chat can name such a script.
- The ceiling counts the app's estimates of each step, not the provider's bill.
