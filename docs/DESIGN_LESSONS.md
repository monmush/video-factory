# What we learned from the owner's feedback

Updated 10 December 2026. These principles are inferred from repeated, explicit feedback. They guide future design; they are not research findings about all users. Validate them with the pilot client's staff.

Feedback to 19 November 2026 showed that staff want many acceptable videos with little effort: judge flows by the number of interventions and accepted output, ask for intent and show concrete samples instead of directing fields, reuse shared assets, open the working area directly, keep shell positions stable and use natural Vietnamese outcome labels. Cost is measured and shown before every paid action; since 9 December 2026 a series can also set a budget per video, and a video never spends past its ceiling by itself ([budget](BUDGET_DECISIONS.md)).

## What this changes in our working method

1. Establish the task and state being explored before changing a screen.
2. Carry accepted interactions forward through the integration checklist. Archive superseded proposals instead of leaving conflicting current instructions.
3. For a requested review, walk through concrete actions and list proposed changes before editing. That was explicitly requested in the latest flow review; it is not a new blanket approval rule for every small fix.
4. Use realistic long content, multiple outputs, partial failure and correction paths. Small polished happy-path examples can conceal the actual workload.
5. Distinguish the owner's concept acceptance, prototype checks, staff usability evidence and real generation quality. None substitutes for the others.
6. Keep design discussions proportional to the pilot. Record future concerns without designing all of them immediately.

## Still hypotheses

Staff may share the owner's preference for free-form prompting, selective review and this navigation model; that has not been observed directly. Natural Vietnamese quality may require more operator intervention than the concept assumes. Timestamp feedback may improve communication without enabling local-only regeneration. Exact branding and character consistency remain unproven. The next feasibility work should expose these limits instead of hiding them behind the prototype.

## Lessons from real media experiments

Experiments to 19 November 2026 showed that voices must be judged together, that a convincing product edit can still change lettering and props, and that approved inputs should be saved before paying to make equivalents. Since 19 November quality comes before cost, and prices still show.

## No dead ends (12 Nov 2026)

The owner, mid-way through creating a series, followed "Mở thư viện" from the empty product picker to create a product and lost the way back and the draft. Rules:

- **Create prerequisites in place.** When a form needs something that does not exist yet (a character, a product), offer creation inside the current flow, on top of it, and select the result. Never link away from unsaved work to make it.
- **Leaving never loses work.** Unsent drafts survive navigating to another screen and back (`useDraft` in `src/renderer/src/lib/drafts.ts`; in memory, so not across app restarts).
- **Every screen has a way back** to where the user came from: the rail returns to the last place in each area, and breadcrumbs name the parent.

## Primary colour (12 Nov 2026)

At most two primary-coloured actions on screen at once. Selected states, badges and secondary actions use neutral tones (foreground/accent), so the primary colour always marks where to act next.

On the Video tab (16 Nov 2026): the batch button at the top is the only primary action; every per-card action is an outline button.

## Prices (16 Nov 2026)

The owner could not tell which price on a video card was already paid and which was a guess (status line, hold button, plan table, all different numbers). One rule everywhere:

- **"~" means the app calculated the number; no "~" means the provider reported it.** Revised 21 November 2026: until then every "spent" figure was the app's own calculation shown without "~", and it was up to 5.6 times too low. A paid figure now carries "~" unless the provider reported the billed units for it.
- **A price before Dàn dựng is an estimate from what finished videos cost** (since 9 December 2026, [budget](BUDGET_DECISIONS.md)). Model menus show each model's unit price ("/giây", "/ảnh", "/đoạn"), never a whole-video price, except a budget's "$P / $B" ([AI models](MODEL_DECISIONS.md)).
- **A button's price is what that press will spend** on a first pass, and nothing else. A hold never covers a video whose price is unknown; videos still being staged are named beside the batch button and join the next press. Revised 9 December 2026 (the owner): the hold on Kịch bản may cover scripts not yet staged, but only as a maximum ("tối đa ~$X", the estimate plus 30%), and the real prices from the Dàn dựng must fit under it; a video that does not fit waits for a normal hold ([video commit](VIDEO_COMMIT_DECISIONS.md#one-hold-from-scripts-to-finished-videos-agreed-with-the-owner-and-built-9-december-2026)).
- **The cost panel has two columns, "Dự tính" and "Đã chi".** The estimate is frozen when the user first holds; paid amounts fill in beside it. Money paid for a result no longer in use (automatic redo, fix) is its own row, "Làm lại ×n", never folded into a planned row. Before a video starts the panel says "Chưa gồm cảnh phải làm lại".
- **Every paid action is a hold with its price.** Nothing in the interface spends on a plain click; the hold shows what it will spend. The cost breakdown ("Chi phí") is visible before, during and after a video.
- **Say what stopping or leaving costs, truthfully.** "Dừng" keeps everything made and names only what may still be billed ("vẫn trả tối đa ~$X"); quitting or deleting with paid work in flight asks first and says what keeps billing.
- **Names describe what a thing does.** No provider names in the interface. Operators picked a Quality level, not a model, until 25 November 2026: the test user found the levels vague and saw no gain from paying more, so a series now names its picture and video model ("Mô hình", "Tự động" by default).
