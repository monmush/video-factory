# M5 Studio

A macOS desktop app (Electron) for producing short AI-generated storytelling videos in batches: series setup, a script board with an AI chat agent, a character/product/environment library, and generation through fal.ai (picture, video, voice and sound models). Work in progress.

Start with [docs/README.md](docs/README.md) for the product reference and decisions. Business context, research and the task list are kept in `local/`, which is not published.

## Develop

Requires Node 22.12+ and pnpm 10 (`corepack enable`). macOS is the primary target.

```sh
pnpm install
pnpm dev            # app with hot reload; reads keys from .env.local; fixture mode
pnpm check          # typecheck, lint, comment check, tests, build
pnpm package:mac    # downloads FFmpeg, then unsigned .dmg files in dist/ with FFmpeg inside: arm64 (Apple silicon) and x64 (Intel)
```

`HYAN_DATA_DIR=/some/folder pnpm dev` points the app at a disposable data folder. Fixture mode makes no paid calls; `HYAN_PROVIDER_MODE=live` allows real fal.ai requests, which cost money. The packaged app is always live.

## Layout

- `src/main`: Electron main process (storage, providers, chat agent, IPC handlers)
- `src/preload`: preload bridge
- `src/agent-bridge`: the stdio bridge that connects outside agents (Claude Desktop) to the app
- `src/shared`: types and the IPC contract shared by main and renderer
- `src/renderer`: React UI
- `resources`: sample media for fixture mode, starter characters and places, and the FFmpeg binaries
- `scripts`: build helpers (FFmpeg download, comment check)
- `references/t3code`: MIT-licensed design references from [T3 Code](https://github.com/pingdotgg/t3code)
