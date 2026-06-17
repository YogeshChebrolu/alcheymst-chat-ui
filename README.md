# Agent Console

A Next.js + TypeScript front-end for a context-aware AI agent that streams over
WebSocket. It treats the agent stream as **a distributed-systems problem with a
render loop attached**: a React-free protocol layer (a `seq` reorder/dedup
buffer + a pure reducer feeding two external stores) sits behind a thin
projection layer, so the UI renders token-by-token, **freezes cleanly** when a
tool call interrupts mid-sentence, **survives chaos mode** (drops, reordering,
duplication, latency spikes, corrupt heartbeats), and **recovers state** on
reconnect via `RESUME` — driven by an explicit state machine, not `useEffect`.

Design rationale lives in **[DECISIONS.md](./DECISIONS.md)**.

---

## What it does

| Task | Feature | Where |
|---|---|---|
| 1 | Token-by-token streaming; tool calls freeze the text and resume with no reflow | `components/chat/*`, `lib/state/reducer.ts` |
| 2 | Agent trace timeline — every protocol event, token-batched, filter + search, bidirectional highlight with the chat | `components/trace/*`, `lib/state/TraceStore.ts` |
| 3 | Context inspector — syntax-highlighted tree, snapshot diff (added/removed/changed), history scrubber; lazy so 550 KB stays interactive | `components/context/*`, `lib/context/diff.ts` |
| 4 | Reconnection with state recovery — exponential backoff, `RESUME`-first, dedup/stitch on replay, heartbeat compliance | `lib/transport/WebSocketClient.ts`, `lib/session/AgentSession.ts` |
| 5 | Chaos survival — verified clean (`/log`: protocol-compliant through repeated drops) | see [Verifying compliance](#verifying-protocol-compliance) |
| — | Stop streaming + Retry an interrupted/stopped turn | `components/chat/Composer.tsx`, `AssistantMessage.tsx` |

## Architecture

Three layers, hard wall between protocol and render (details in `DECISIONS.md`):

```
WebSocketClient ──▶ OrderingBuffer ──▶ reducer ──▶ AgentStore ──▶ React (projection)
  (dumb socket,      (seq reorder       (pure fold   (single source   (useSyncExternalStore)
   backoff)           + dedup)           per event)   of truth)
                                              └──▶ TraceStore (raw wire view, separate store)
```

The same `ServerMessage` goes **two places at once**: recorded raw into the
trace in *arrival* order (so chaos is visible), and pushed through the ordering
buffer for the chat in *committed* order. The gap between them is where the
buffer corrects reordering, dedup, and gaps.

## State machines

**Connection lifecycle** (`WebSocketClient` + `AgentSession`):

```mermaid
stateDiagram-v2
    [*] --> connecting
    connecting --> connected: socket open
    connecting --> reconnecting: open failed
    connected --> reconnecting: socket closed (1006, no frame)
    reconnecting --> reconnecting: backoff 0.5s→1s→2s→4s→8s→10s (cap)
    reconnecting --> connected: open + RESUME(last_seq) as FIRST frame
    connected --> closed: dispose() / intentional close
    closed --> [*]
```

**Per-turn stream phase** (drives the cursor and the message state):

```mermaid
stateDiagram-v2
    [*] --> streaming: USER_MESSAGE sent (seq resets to 1)
    streaming --> tool_call_pending: TOOL_CALL committed (text freezes)
    tool_call_pending --> streaming: TOOL_RESULT committed (text resumes)
    streaming --> complete: STREAM_END, or quiescence (no drop)
    streaming --> interrupted: drop + RESUME drained, no STREAM_END
    tool_call_pending --> interrupted: drop mid-tool-call
    streaming --> stopped: user clicks Stop
    tool_call_pending --> stopped: user clicks Stop
    complete --> [*]
    interrupted --> [*]: Retry → new turn
    stopped --> [*]: Retry → new turn
```

## Running it

**Prerequisites:** Node 20+, and Docker (for the provided `agent-server`).

### 1. Start the agent-server

```bash
# Docker (provided, unmodified)
docker build -t agent-server ./agent-server
docker run -p 4747:4747 agent-server                 # normal mode
docker run -p 4747:4747 agent-server --mode chaos    # chaos mode

# or locally
cd agent-server && npm install && npm run build
npm start                    # normal mode
npm start -- --mode chaos    # chaos mode
```

### 2. Run the Agent Console

```bash
cd chat-ui
npm install
npm run build
npm run start        # production (http://localhost:3000)
# or: npm run dev    # development
```

Open **http://localhost:3000**. No environment variables are required — the
WebSocket URL defaults to `ws://localhost:4747/ws`. Override if needed:

```bash
NEXT_PUBLIC_AGENT_WS_URL=ws://localhost:4747/ws
```

**Try:** `summarize the Q3 report` (tool call mid-stream), `analyze the
correlation` (two tool calls), `look up the SLA docs` (tool call before any
tokens), `schema` (550 KB context → open the **Context** tab), `long detailed
document` (long stream). Toggle the inspector panel with the header icon.

## Verifying protocol compliance

The server records every client frame at `GET /log` with a `verdict`. After a
session:

```bash
# verdict + type breakdown
curl -s http://localhost:4747/log | python3 -m json.tool
```

```powershell
# PowerShell
$l = Invoke-RestMethod http://localhost:4747/log
$l | Group-Object verdict | Format-Table Name, Count -AutoSize
```

Expect the overwhelming majority `ok` (PONGs including empty-challenge corrupt
pings, TOOL_ACKs, RESUMEs). The one non-`ok` that can appear despite a correct
client is `TOOL_ACK_TIMEOUT` — a **protocol race**, documented in
[DECISIONS.md §6](./DECISIONS.md).

## Chaos mode

Each connection rolls a random chaos profile; `dropAfterMessages` is `null`
~50% of the time (no drop). To exercise reconnection + `RESUME` recovery:
refresh until the server console prints a non-null `dropAfterMessages`, then
send `long detailed document` (longest script → guaranteed mid-stream drop).
The reconnection banner appears, the trace shows `→ RESUME last_seq N`, and the
gap is replayed before the turn finalizes as `interrupted` (the server does not
resume the script — see DECISIONS.md §3/§6).

## Tech & constraints

- **Next.js 16** (App Router) · **React 19** · **TypeScript strict** (zero `any`) · **Tailwind v4** · **Geist** Sans/Mono · `lucide-react` icons.
- **No AI chat / streaming libraries** — the streaming renderer, reorder buffer, and diff engine are built from scratch.
- Production-buildable with `npm install && npm run build && npm run start`; no manual steps, no required env vars.

## Tests

```bash
npm test        # vitest run
```

23 tests covering the two pure engines: the `OrderingBuffer` (empty, single,
reversed, gap-fill, duplicates, chaotic stream, per-turn reset) and the JSON
`diff` engine (deep-equal, added/removed/changed, arrays, summaries).

## Screenshots

> Captured in **normal mode**. _(Add images under `chat-ui/screenshots/`.)_

| Streamed response with a tool call | Trace timeline | Context inspector (diff) |
|---|---|---|
| ![Streaming with tool call](./screenshots/streaming.png) | ![Trace timeline](./screenshots/trace.png) | ![Context diff](./screenshots/context-diff.png) |
