# Agent Console

> ## 🎥 Chaos-mode walkthrough
> **[▶ Watch the recording](REPLACE_WITH_VIDEO_LINK)**
>
> <!-- paste your unlisted YouTube / Loom / mp4 link in the line above -->

A Next.js front end for the streaming agent. Our approach in two sentences: we
treat the stream as **a distributed-systems problem with a render loop
attached**, so a **React-free protocol layer** (a `seq` reorder/dedup buffer +
a pure reducer feeding two external stores) sits behind a thin projection
layer. That wall is what lets the UI freeze cleanly on a mid-stream tool call
and recover state on reconnect — driven by an explicit state machine, not
`useEffect`.

**The full reasoning and the protocol failure mode we found — is in
[DECISIONS.md](./DECISIONS.md).**

## How it's put together

```
WebSocketClient ─▶ OrderingBuffer ─▶ reducer ─▶ AgentStore ─▶ React (projection)
  (socket +         (seq reorder      (pure fold  (source of      (useSyncExternalStore)
   backoff)          + dedup)          per event)  truth)
                                            └─▶ TraceStore (raw wire view, separate store)
```

The one idea worth calling out: the same `ServerMessage` goes **two places at
once** — raw into the trace in *arrival* order (so chaos is visible), and
through the ordering buffer into the chat in *committed* order. Every hard
problem (reorder, dedup, resume, freeze-on-tool-call) lives in that React-free
middle; React only ever renders committed state.

**Decisions we'd flag** (depth in [DECISIONS.md](./DECISIONS.md)):

- `seq` is **per-turn, not global** — the server resets it on every message, so the buffer resets each turn and dedup is turn-scoped.
- `RESUME` reports the highest **committed** seq (what the DOM consumed), not what the socket received — so we recover exactly the gap, with no loss and no duplicates.
- A message body is a **segment list, not a string** — text runs and tool cards interleave, so a mid-stream tool call causes **zero reflow**.
- **`STREAM_END` isn't guaranteed** (chaos can swallow it), so "done" is decided by quiescence; a drop finalizes as `interrupted` + retry, because the server can't resume generation after a drop.
- The **`TOOL_ACK` timeout is a race in the protocol itself** — the server's 5s timer starts before chaos has even delivered the tool call. Observed in one chaos run: `79 ok / 4 violation / 4 unexpected`, every violation paired with a late ack for the *same* `call_id`.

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

## Running

```bash
# 1. backend (provided, unmodified) — built once, then run
docker build -t agent-server ./agent-server
docker run -p 4747:4747 agent-server --mode chaos     # or: --mode normal

# 2. this app
cd alchemyst-chat-ui
npm install && npm run build && npm run start          # http://localhost:3000
```
