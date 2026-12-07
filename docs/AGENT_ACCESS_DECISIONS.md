# Outside agents

Owns how an AI agent outside the app (Claude Desktop first) reads and edits the operator's work: what it is offered, what it may never do, how it connects and how its changes reach the app.

**Status.** Built 7 December 2026 and driven in the built app in fixture mode on a copy of a test profile, through the stdio bridge taken from the generated bundle. Not yet installed in Claude Desktop or used by an operator.

Code: `src/main/agent/` (`server.ts` the MCP server, `request-guard.ts` who may knock, `outside-policy.ts` the paid rule and what results may show, `outside-tools.ts` reads that need no session, `outside-turn.ts` how a session tool runs from outside, `connection.ts` the connection file, `claude-bundle.ts` the Claude Desktop bundle), `src/agent-bridge/` (the bridge), the `cost` and `reach` of each tool in `src/main/chat/tools.ts`.

## What is offered

One tool list serves the in-app chat and outside agents. Each tool declares:

- `cost`: `free`, `own-ai` (runs on the operator's own text AI, like Dàn dựng or writing scripts from a topic) or `spends` (pictures, voice, video, fixes).
- `reach`: `chat` (default), `chat-and-outside` or `outside`.

Outside agents get every tool whose reach includes outside and whose cost is not `spends`, plus the reads in `outside-tools.ts` that need no session: series, sessions, Thư viện items and their pictures, the picture of a scene. Today that is: read series, sessions, Thư viện and notes; read and write scripts (edit, add a script written by the agent, copy, length, products, delete); read the video plan; Dàn dựng (`stage_scripts`, `direct_video`); save and remove notes; change the series direction.

Not offered: `offer_choices` and `propose_video_fix` (buttons for the operator inside the chat), and any tool marked `spends`. `own-ai` tools are refused with a plain sentence unless text work is set to the operator's own Claude in Cài đặt, because outside work must not run on a shared key.

**Every new or changed feature gets its outside tools in the same piece of work** (see `AGENTS.md`).

## The paid rule

No outside tool may start or confirm a paid step. This is structural: `offeredOutside` drops every `spends` tool whatever its reach, the server registers only offered tools, and a call to anything else is answered "not found". `outside-policy.test.ts` holds the rule. Starting a video, making pictures or voice, and fixing a video stay buttons the operator presses in the app; the server instructions tell the agent to say which scripts are ready and what to press.

## What a result may show

Results pass through `outsideText`: absolute paths, provider names and anything shaped like a key become neutral words; model names stay. Errors pass through `outsideError`: the app's own one-line Vietnamese sentences go through, anything that looks internal (stack lines, system error codes, JSON, paths, provider names) becomes one plain sentence. Outside results also leave out the automatic still checks and the internal picture prompts of a shot. No tool takes a file path; pictures are found by item and number and resolved inside the app's own folders, then sent shrunk as JPEG.

## Security

- The server listens on 127.0.0.1 on a port the system picks.
- Every request needs `Authorization: Bearer <token>`; the token is 32 random bytes made at each start and compared in constant time.
- A request carrying a browser header (`Origin`, `Referer`, `Sec-Fetch-*`) is refused, and so is a `Host` other than `127.0.0.1:<port>` or `localhost:<port>`, so a web page cannot reach the server even by DNS rebinding. The app's own check of its tool list therefore uses `node:http`: `fetch` sends `Sec-Fetch-Mode`.
- Only `/mcp`, stateless (a new MCP server per request, JSON answers).

## Sessions, Dàn dựng and undo

- **Session tools take a `session` argument**, the session id from `list_sessions`. The agent starts from `list_series`, then `list_sessions`; scripts keep their board numbers `#1`, `#2`.
- **A change shows in the session chat.** A tool that changes something adds a chat message in that session with the tool's label and "(ngoài ứng dụng)", marked done or failed. Reads add nothing.
- **Undo.** The change is recorded on that message the same way as an in-app chat turn, so "Hoàn tác" restores the scripts it changed and removes the ones it added. Scripts changed from outside are also reported to the in-app chat at its next turn, as hand edits are.
- **Dàn dựng.** In the app chat, staging waits until the chat answer is finished. An outside call holds staging for the session only while the tool runs, so staging starts as soon as the call returns, and the result says so ("ngay bây giờ").

## Connection and bundle

- **Connection file.** At start the app writes `connection.json` (port, token, process id) and `tools.json` (instructions and the tool list) to `M5 Studio Agent` in the system's application data folder: folder 0700, files 0600, written atomically. A development run uses `M5 Studio Agent (dev)` instead, so it never takes the connection of an installed build. The folder does not follow the data folder or test profiles. If another live copy of the same kind already holds the file, the second copy opens no server. On quit the file is removed if it still holds this copy's token.
- **Bridge.** Claude Desktop speaks MCP over stdio. `src/agent-bridge/` is a small Node script built to `out/main/agent-bridge.js`: it reads the connection file at each request and forwards the JSON-RPC message to the server. It holds no app logic. When the app is closed it still answers: `initialize` and `tools/list` from `tools.json`, a tool call with "Hãy mở M5 Studio rồi thử lại.". When the app is back it tells the client the tool list changed.
- **Bundle.** "Kết nối với Claude" in Cài đặt writes `M5 Studio.mcpb` (or `M5 Studio (dev).mcpb`) to the same folder (manifest, icon, bridge, nothing else) and opens it with the system, which hands it to Claude Desktop to install. The manifest passes the connection folder with `${HOME}` in place of the home folder and names the development bundle apart (`m5-studio-dev`), so both can be installed side by side.

## Left for later

- Full Dàn dựng editing shot by shot from outside (today: notes for a shot or the whole video, then a new staging).
- Creating and editing series and Thư viện items from outside.
- Instructions for outside agents that carry directing guidance.
- Other clients than Claude Desktop (any MCP client that can run the bridge or speak Streamable HTTP with the token works in principle; untried).
