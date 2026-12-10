# M5 Studio

Read `local/docs/USERS_AND_GOALS.md` first (private, local): who the users are, the product goals in order and the current project goal. Every design or product decision is checked against it. Then `local/PROJECT_CONTEXT.md` (a private local file, not in the repository) for the pilot's terms and constraints, `docs/README.md` for the product reference and `docs/TECH_STACK_AND_SKILLS.md` for agreed technology choices. Everything under `local/` (task list, private docs, archive, client assets, experiments, prototypes, private references) is ignored by git and stays on this machine; never publish or copy its content into tracked files. Research recommendations are not automatically agreed decisions.

Keep the solo workflow lean. Do not introduce a full CI, review orchestration, or project-management framework by default. Use checks appropriate to the actual change. The provider (fal.ai; ElevenLabs models only through fal since 25 November 2026) and the MVP architecture (Electron, macOS first, single machine, no backend or database) are agreed. Detailed screen design, job execution and deployment details remain open; do not settle them during unrelated work.

Ask the user only one question at a time, including during grilling sessions. Continue with the next question after their answer.

## Project tracking

Work is tracked in `local/TODO.md` (a private local file). Read it at the start of a task. When you finish, start or change a piece of work, update it (move items to Done with the date). Keep it a short list; detail belongs in `docs/`.

## App development

- `pnpm dev` runs the app (fixture mode, keys from `.env.local`). It restarts the app when main-process or preload code changes (`--watch`); renderer changes hot-reload. Use `HYAN_DATA_DIR=<tmp folder>` to avoid touching real data.
- Test profiles (dev, or a packaged build launched with `HYAN_DEV=1`): Settings → "Hồ sơ thử nghiệm" creates empty data folders and restarts into one. `HYAN_PROFILES_ROOT=<tmp folder>` moves the default and test profiles there; `HYAN_DATA_DIR` turns profiles off.
- `HYAN_AGENT_DIR=<tmp folder>` (development only) moves the outside-agent connection folder, so a test app does not take the connection of a running `pnpm dev`; pass the same folder to the bridge (`node out/main/agent-bridge.js <folder>`).
- `pnpm dev:fresh` starts with a new empty data folder (first-run onboarding). `HYAN_FAKE_CLAUDE=missing` or `signed-out` fakes the Claude install/login state in development; install and login then advance it without touching the real Claude. `HYAN_FAKE_PRODUCT_KEY=missing` ignores `FAL_KEY` from `.env.local`, so the product key step in onboarding and Settings can be tried; the key check stays real (it is free).
- A finished video's folder loses the files nothing reads any more (raw speaking clips, clips set aside by the checks), also in development, 15 seconds after start. `HYAN_KEEP_WORK_FILES=1` keeps them when you need to look at raw clips. Copy files inside the data folder with `shareFile` (`src/main/share-file.ts`), never `copyFile`. See `docs/STORAGE_DECISIONS.md`.
- Run `pnpm check` (typecheck, Biome, comment check, Vitest, build) before handing work back. `pnpm format` fixes formatting.
- No comments in code. The code is the single source of truth: carry intent in names, small functions, types and tests. `pnpm check` fails on any comment (`pnpm check:comments [paths]`).
- No workaround explained by a comment. Implement it the correct way, even when that is more effort.
- Tests sit beside pure, Electron-free modules (`*.test.ts`). Each test must catch a real regression in behaviour that matters; never restate constants, test the language or cover dead code.
- Every paid fal call goes through `falSubmit` (`src/main/fal.ts`) or `orderPaid` (`src/main/paid-order.ts`), which post it once through `submitPaid` (`src/main/paid-submit.ts`) after writing its attempt file; provider clients refuse to exist in fixture mode. From outside, `submitPaid` allows only work started through a redeemed quote.
- A new or changed feature also gets its tools for outside agents in the same piece of work. Tools live in `src/main/chat/tools/`, listed in `src/main/chat/tools.ts` (`reach: "chat-and-outside"` or `"outside"`), `src/main/agent/outside-tools.ts` and `src/main/agent/library-tools.ts` (tools that need no session); the MCP server offers only those. A paid step from outside is a `cost: "spends"` tool with a `price` computed by the same estimate the app shows, starting through the same function as the app's button: it is quoted first and started only with that quote, within the operator's daily limit. A `spends` tool without a `price` is never offered. See `docs/AGENT_ACCESS_DECISIONS.md`.
- Renderer code never imports Node or Electron. Add a channel to `src/shared/ipc.ts`, handle it in `src/main/ipc.ts`; the preload allow-list comes from the same file.
- Use the semantic tokens in `src/renderer/src/styles.css` and the `components/ui` primitives; port further primitives from `references/t3code/` rather than restyling ad hoc. UI copy is Vietnamese.
- A change an operator can see or feel gets one line in `nextBuildChanges` in `src/shared/changelog.ts` (shown under the "Tính năng mới" icon): Vietnamese, one short plain sentence, no technical or provider words. Never add a line to an entry that already has a version; that build has gone out.
- A build for users is a version. When Minh asks for a new build for users: raise `version` in `package.json` (the middle number, `0.2.0` to `0.3.0`; the last number when the build only fixes things), move the `nextBuildChanges` lines into a new entry with that version and today's date, with the five lines that matter most to an operator first (the dialog shows only those five until the operator asks for the rest, and folds older builds), run `pnpm check`, commit as "Release <version>", tag `v<version>`, then `pnpm package:mac`. The DMGs land in `dist/`. Builds made only to try something keep the current version and get no entry.
- `<Placeholder` marks reserved screen regions still to build. Interaction references: `local/prototypes/` and the not-yet-built video-stage concepts listed in `local/TODO.md`.
- Never make a paid fal call (ElevenLabs models included) without Minh's explicit approval of model, scope and estimate.

## Project-local skills

- `.agents/skills/grilling/SKILL.md`: clarify requirements or stress-test a decision. For this pilot, use small rounds with recommendations; stop at the scope the user asks to resolve. Record unsettled assumptions rather than interviewing every possible future feature. Existing authorization still applies.
- `.agents/skills/user-flow/SKILL.md`: map an agreed task from the operator's perspective, including recovery states.
- `.agents/skills/prototype/SKILL.md`: resolve a specific interaction or state uncertainty with a disposable prototype. Keep the experiment focused. Local files are sufficient unless the user asks for issue tracking or a branch workflow; do not adopt that skill's branch/issue archival convention automatically.
- `.agents/skills/make-interfaces-feel-better/SKILL.md`: interface craft. Preserve the agreed T3-derived primitives, tokens and visual direction; its general styling suggestions do not override that direction. Use motion only when it serves the interaction and the performance budget.

Read the relevant skill when its task arises, rather than running all skills on every request. These skills do not authorize implementation, purchases, publishing or contacting others beyond the user's requested scope.
