# Budget per video

Built 9 December 2026 on branch `t3/budget-first`, checked in fixture mode only. No budgeted video has been made with real providers.

The operator sets how much one video may cost. The app picks the model and the length that fit. Each price shown before a video is made comes from what finished videos really cost. While a video is made, it never spends past its ceiling by itself.

## The price before dàn dựng

`src/shared/cost/before-staging.ts`.

- **Before dàn dựng**, the price of a video is the price per promised second × the script's length. The price per second is learned, in this order:
  1. from the series' own finished videos;
  2. from every finished video in the data folder made with the same models (`usdPerSec`, `MadeBefore`);
  3. only when neither has any, from a typical shape per promised second.
- **The typical shape** is `TYPICAL_SHAPE_PER_PLANNED_SEC`: 0.42 pictures, 1.3 speaking-clip seconds, 0.55 moving-clip seconds and 0.16 sounds. It was measured on finished videos on 9 December. Before, it was 0.38 pictures, 2.7 speaking seconds and 1.0 moving seconds. Real videos never paid for that many speaking or moving seconds.
- **What a finished video counts** is its first pass (`firstPassPaidUsd`): the first charge of each step. Redos and fixes are left out.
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

- **`series.budget = { usd, model }`** in the saved series (`src/shared/cost/budget.ts`, validated by `seriesBudget`). There is no budget field on a session or a video. Old series have none and behave as before.
- **`model` is Tự động's pick**: the best model in `BUDGET_MODEL_ORDER` whose price at the series length fits the budget:
  1. Happy Wan
  2. MiniMax H3 Max Turbo
  3. Veo 3.1 Lite
  4. Gemini Omni Flash

  When none fits, it takes the cheapest. Main computes the pick with learned prices (`autoModel`) and saves it. It is picked again when the series length or its models change (`repickBudgetModel`).
- **`seriesPickedModels(series)`** is what the app makes with. It is the series' hand-picked models, with the budget's model for speech and motion where nothing was picked by hand. A speaking model picked by hand is kept even under a budget.
- **Setting a budget sets the length too.** The series length is kept when it fits the budget; otherwise it becomes the longest length that fits (`lengthForBudget`). The operator can pick another length in the panel. A budget below the shortest video (15 s on the cheapest model) is refused with `Video ngắn nhất 15 giây cần khoảng $X`.
- **Activity log:** `budget-set` records the amount, the length, the model and the price per video.

## A video's ceiling

`src/shared/cost/ceiling.ts`; the runner in `src/main/video/runner.ts`.

- **Fixed once, when spending starts** (`spendingStarts`), and stored as `job.ceilingUsd`:
  - normally, the budget × 1.3 (`ceilingOfBudget`, the same 30% room as the batch maximum);
  - for a video kept over budget (`keptOverBudget`), the larger of the budget and its exact price, × 1.3 (`startingCeilingUsd`).

  Changing the budget later does not move the ceiling of a video already started. A video started before its series had a budget has no ceiling.
- **The runner holds what would pass it.** Each paid step's price is added to what is spent, in flight, and still being sent (`withinCeiling`; without the last, a fixture run sent all speaking clips at once and passed the ceiling). A step that would pass the ceiling is held; the other steps go on.
  - When only held steps are left, and nothing is busy or in flight, the video stops with `atCeiling = { neededUsd, at }` (`heldAtCeiling`).
  - `neededUsd` is what is spent and in flight plus the cost to finish, minus the ceiling.
  - Other videos keep going.
- **Automatic redos at the ceiling.** When there is no room for a redo, a clip set aside by a check (or by the lettering check) is kept instead of made again.
- **Fixes by hand are not blocked.** A fix, or a retry of one scene, raises the ceiling by its own price (`raisedForWorkByHand`).
- **Tiếp tục** (`continueAtCeiling`) raises the ceiling by `neededUsd` and resumes the video. The price shown on the button must still be the price; otherwise it is refused with `Giá đã đổi, xem giá mới rồi giữ lại`. **Dừng** (`stopAtCeiling`) clears the wait; the video stays stopped.
- **The status** of a video waiting at its ceiling is `stopped` with `atCeiling` set. `review` was not used, because it means the test-video pause in many places. Its plain "Giữ để tạo tiếp" is hidden while it waits.
- **Activity log:**
  - `video-over-budget` is recorded after dàn dựng when the exact price is over the budget;
  - `video-kept-over-budget` when the operator chooses Giữ nguyên;
  - `video-ceiling` (`waiting`, `continued`, `stopped`) records the amount needed, the ceiling and what was spent.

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
  - one row per model: "Tự động chọn", "dài nhất N giây" or "không đủ", and the price at the chosen length;
  - "Bỏ ngân sách" and "Lưu", both outline buttons.

  The models chip shows the model Tự động follows.
- **Kịch bản**, in the toolbar:
  - "N kịch bản vượt ngân sách" with "Rút gọn". It rewrites them on the operator's own Claude to fit the series length, keeping the main idea and the closing line.
  - "Khoảng $X trên $Y" with a thin bar.

  Script cards show no price and no warning.
- **Dàn dựng**:
  - in the toolbar, "N video vượt ngân sách" with "Đưa cả N về ngân sách", and "Tổng $X trên $Y";
  - on each card over budget, its price in red, with "Đưa về ngân sách" and "Giữ nguyên".
- **Video**:
  - on a card at its ceiling, "Cần thêm $X để xong", then "Dừng" and the hold "Tiếp tục" with the price;
  - in the toolbar, "Đã chi $X trên $Y";
  - once every started video has settled, "N video xong, M video trong ngân sách".

## Chat and outside agents

- **`read_prices`** (free, chat and outside) gives:
  - the budget and the ceiling;
  - each script's price, marked as the exact price after dàn dựng or an estimate from its length;
  - for each script, whether it is over budget or kept, what was spent, its ceiling, and whether it waits at the ceiling;
  - the batch total against count × budget;
  - the price of one video for every model at each length.

  With `amount`, it also gives the longest length each model reaches for that amount.
- **`set_budget`** (free, chat and outside): `usd` (null clears the budget) and an optional `seconds`. It answers with Tự động's model, the price per video and the ceiling.
- **`continue_video`** (paid, outside): the card's Tiếp tục. It is quoted at `neededUsd` and started only with the quote, within the daily limit.
  - `list_videos` names a video waiting at its ceiling and the amount it needs.
  - `make_videos` refuses it and points to `continue_video`.
- **The ceiling applies to outside agents too.** It belongs to the video, not to whoever started it. `make_videos` says so.
- **Chat rules and the server instructions** say to read prices first, offer 2–3 priced choices with `offer_choices`, and use `set_budget` when one is picked. The assistant never says it cannot see the price.

## Not done

- The home "Series mới" form has no budget. It has no length field, and setting the series direction at creation would block the drafting of the direction. The budget is set on the series page.
- The prototype shows "Lưu" in the primary colour. It is an outline button here, so the screen keeps at most two primary actions.
- The ceiling counts the app's estimates of each step, not the provider's bill.
