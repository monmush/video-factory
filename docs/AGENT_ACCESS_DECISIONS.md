# Outside agents

Owns how an AI agent outside the app (Claude Desktop first) reads and edits the operator's work: what it is offered, what it may never do, how it connects and how its changes reach the app.

**Status.** Built 7 December 2026 and driven in the built app in fixture mode on a copy of a test profile, through the stdio bridge as packed in the bundle; the review fixes of the same day were driven the same way. Not yet installed in Claude Desktop or used by an operator.

Code: `src/main/agent/` (`server.ts` the MCP server, `outside-dispatch.ts` what is registered and how a call is answered, `outside-work.ts` the outside-work context and the paid guard, `request-guard.ts` who may knock, `outside-policy.ts` the paid rule and what results may show, `outside-tools.ts` reads that need no session, `outside-turn.ts` how a session tool runs from outside, `connection.ts` the connection file, `claude-bundle.ts` the Claude Desktop bundle), `src/agent-bridge/` (the bridge and the proof), the `cost`, `reach` and `destructive` of each tool in `src/main/chat/tools.ts`, `src/main/text-route.ts` (which text AI a request may use), `src/main/turn-record.ts`, `src/main/recorded-edits.ts`, `src/shared/turn-changes.ts` and `src/main/workspace-undo.ts` (undo outside the scripts), `src/main/paid-submit.ts` (the one place a paid request is sent), `src/main/chat/one-at-a-time.ts`, `src/main/video/staging-waits.ts`, `src/main/video/latest.ts`, `src/main/agent/folder-claim.ts`.

## What is offered

One tool list serves the in-app chat and outside agents. Each tool declares:

- `cost`: `free`, `own-ai` (runs on the operator's own text AI, like Dàn dựng or writing scripts from a topic) or `spends` (pictures, voice, video, fixes).
- `reach`: `chat` (default), `chat-and-outside` or `outside`.

Outside agents get every tool whose reach includes outside and whose cost is not `spends`, plus the reads in `outside-tools.ts` that need no session: series, sessions, Thư viện items and their pictures, the picture of a scene. Today that is: read series, sessions, Thư viện and notes; read and write scripts (edit, add a script written by the agent, copy, length, products, delete); read the video plan; Dàn dựng (`stage_scripts`, `direct_video`); save and remove notes; change the series direction.

Not offered: `offer_choices` and `propose_video_fix` (buttons for the operator inside the chat), and any tool marked `spends`. `own-ai` tools are refused with a plain sentence unless text work is set to the operator's own Claude in Cài đặt, because outside work must not run on paid text.

Hints are truthful per tool: reads are read-only; tools that replace or remove the operator's work (editing, deleting, product changes, dàn dựng, notes, the series direction) are destructive; adding and copying scripts are not.

**Every new or changed feature gets its outside tools in the same piece of work** (see `AGENTS.md`).

## The paid rule

No outside tool may start or confirm a paid step. Two layers hold it:

- **What is offered.** `offeredOutside` drops every `spends` tool whatever its reach; the server registers only offered tools, and a call to anything else is answered "not found".
- **Where money is spent.** Every outside call runs in an outside-work context (Node `AsyncLocalStorage`) that follows the work it starts, including dàn dựng that runs after the call returns. `submitPaid`, through which every paid request is sent (`falCall` and `falSubmit` alike), refuses inside it, so a tool labelled free by mistake still cannot spend; the refusal is logged by name. Text work in that context chooses its provider on every request and refuses paid text, so switching the setting from the operator's own Claude to paid text while an outside dàn dựng is between planning and correction stops it with the plain sentence instead of paying. The video scheduler always runs as the operator's own work, so videos the operator started keep running whatever an outside call touched.

`outside-dispatch.test.ts` checks the registration and dispatch path with paid clients that fail on use (now and in deferred work, and for a tool mislabelled as free); `paid-submit.test.ts` checks the refusal at `submitPaid` with a fake queue, now and in deferred work, and fails if any other file sends a paid request itself; `text-route.test.ts` checks the provider switch. The real tool list cannot be loaded in Vitest without Electron, so those tests use stand-in tools on the real path.

Starting a video, making pictures or voice, and fixing a video stay buttons the operator presses in the app; the server instructions tell the agent to say which scripts are ready and what to press.

## What a result may show

Results pass through `outsideText`: the home, temporary, application and data folders, any other absolute path (to the end of its line, spaces included), stack lines, provider names and anything shaped like a key are removed; model names stay. Errors pass through `outsideError`: only a first line in Vietnamese with nothing internal in it (system error codes, English error words, brackets, file names, paths, provider names) goes through; anything else becomes one plain sentence. Invalid arguments are answered by the app, not the MCP library: "Tham số chưa đúng: <fields>." A product change that fails inside `assign_products` reports the same filtered sentence. Outside results also leave out the automatic still checks and the internal picture prompts of a shot. No tool takes a file path; pictures are found by item and number and resolved inside the app's own folders, then sent shrunk as JPEG.

## Security

- The server listens on 127.0.0.1 on a port the system picks.
- Every request needs `Authorization: Bearer <token>`; the token is 32 random bytes made at each start and compared in constant time.
- A request carrying a browser header (`Origin`, `Referer`, `Sec-Fetch-*`) is refused, and so is a `Host` other than `127.0.0.1:<port>` or `localhost:<port>`, so a web page cannot reach the server even by DNS rebinding. The app's own check of its tool list therefore uses `node:http`: `fetch` sends `Sec-Fetch-Mode`.
- Only `/mcp`, stateless (a new MCP server per request, JSON answers), plus `GET /hello?nonce=…` (see the bridge).
- **Accepted limit:** any program running as the same macOS user can read the connection file, and so the token. Such a program can already read the data folder itself, so the token keeps out web pages and other users, not programs of the same user. No check of which program is calling is built.

## Sessions, Dàn dựng and undo

- **One change at a time.** Tools that change a session run one at a time per session, from the in-app chat and from outside alike, so two calls at once (Claude Desktop calls tools in parallel) cannot both read a script and erase each other's edit. Reads run at once. A change still waiting its turn when the operator presses Stop does not run.
- **Session tools take a `session` argument**, the session id from `list_sessions`. The agent starts from `list_series`, then `list_sessions`; scripts keep their board numbers `#1`, `#2`.
- **A change shows in the session chat.** A tool that changes something adds a chat message in that session with the tool's label and "(ngoài ứng dụng)", marked done or failed. Reads add nothing.
- **Undo.** The change is recorded on that message the same way as an in-app chat turn, so "Hoàn tác" restores the scripts it changed and removes the ones it added. Everything else a turn changes is recorded by the store change itself, inside the same write, as it happens: a product added to the series (only the ones this change added), a note added or removed, one part of the series direction, the session's product mix, the dàn dựng wish of a script. Two sessions or two calls at once therefore each record only their own part. "Hoàn tác" first checks every part still holds what the turn left and refuses otherwise, so it never overwrites a newer change; then restores them; only when every part is restored is the turn marked undone. If a newer change lands in between, the parts it touched stay, the operator is told in one plain sentence that only part was undone, and the turn can be undone again. A restored wish restages the script. In-app chat turns record the same. Scripts changed from outside are also reported to the in-app chat at its next turn, as hand edits are.
- **Dàn dựng.** In the app chat, staging waits until the chat answer is finished. An outside call holds staging for the session only while the tool runs, so staging starts as soon as the call returns, and the result says so ("ngay bây giờ"). A staging asked while an earlier one for the same script is still running or cleaning up (as after a new wish, which stops the running one) waits and runs once it settles, with the latest direction. When the staged result is put in place, it replaces the job only if no newer direction arrived meanwhile; otherwise it is prepared again from the latest. Requests grouped together count as outside work only if every one of them came from outside.

## Connection and bundle

- **Connection file.** At start the app writes `connection.json` (port, token) and `tools.json` (instructions and the tool list) to `M5 Studio Agent` in the system's application data folder: folder 0700, files 0600, written atomically. A development run uses `M5 Studio Agent (dev)` instead, so it never takes the connection of an installed build. The folder does not follow the data folder or test profiles.
- **Who holds it.** A copy starting up takes a claim file in the folder (created exclusively; a claim older than 30 seconds is stale), then asks the recorded port for the proof below. If a live copy answers, it opens no server; otherwise it opens its own and writes the file. A claim left by a crash blocks for at most 30 seconds: the new copy keeps trying every 2 seconds until it takes the claim or a live copy answers. So two copies of the same kind on different profiles cannot both hold it, and a dead copy's process id never blocks a new one. On quit the file is removed if it still holds this copy's token.
- **Proof.** Before every request the bridge sends `GET /hello?nonce=<random>` with no token and no body; the app answers an HMAC-SHA256 of the nonce keyed by its token. Only when that matches does the bridge send the token and the request. A failed proof counts as "app closed", so after a crash another program on the old port receives neither.
- **Bridge.** Claude Desktop speaks MCP over stdio. `src/agent-bridge/` is a small Node script built to `out/main/agent-bridge.js` in a build of its own (`electron.vite.config.ts`), so it never shares a chunk with the app and the bundle can carry that one file: it reads the connection file at each request, proves the listener and forwards the JSON-RPC message to the server. It holds no app logic. When the app is closed it still answers: `initialize` and `tools/list` from `tools.json`, a tool call with "Hãy mở M5 Studio rồi thử lại.". When the app is back it tells the client the tool list changed. Lines that are not a JSON-RPC object are answered with a JSON-RPC error and ignored; every request with an id gets an answer. When the app goes away during a call that changes something, or answers without a reply, the answer is that the outcome is unknown and the operator should look in M5 Studio before trying again.
- **Bundle.** "Kết nối với Claude" in Cài đặt writes `M5 Studio.mcpb` (or `M5 Studio (dev).mcpb`) to the same folder (manifest, icon, bridge, nothing else) and opens it with the system, which hands it to Claude Desktop to install. The manifest passes the connection folder with `${HOME}` in place of the home folder and names the development bundle apart (`m5-studio-dev`), so both can be installed side by side.

## Known limits

Accepted, not fixed:

- The proof checks one connection; the token goes on the next one. If the port changes hands in between, the token can reach another listener. Only a program of the same macOS user can do that, which is the limit already accepted above.
- Claim timing: a copy paused for more than 30 seconds while holding the claim, or a live server that misses the two-second proof, can let a second copy open its own server. Two copies of one kind run at once only with test profiles.
- A long outside call (writing scripts) holds its session's queue, so the operator's chat changes in that session wait for it.
- A malformed MCP message gets the MCP library's own protocol error text.
- The bridge sets no time limit on a call, and exits at once when its input closes.

## Left for later

- Full Dàn dựng editing shot by shot from outside (today: notes for a shot or the whole video, then a new staging).
- Creating and editing series and Thư viện items from outside.
- Instructions for outside agents that carry directing guidance.
- Other clients than Claude Desktop (any MCP client that can run the bridge or speak Streamable HTTP with the token works in principle; untried).
