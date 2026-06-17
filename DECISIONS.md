# DECISIONS

Why the Agent Console is built the way it is. The guiding idea: a real-time
agent stream is **a distributed-systems problem with a render loop attached**,
so there is a hard wall between protocol handling and rendering.

```
lib/transport/WebSocketClient.ts   Layer 1 — dumb socket + reconnection/backoff
lib/protocol/orderingBuffer.ts     Layer 2 — seq reorder + dedup (React-free)
lib/state/reducer.ts               Layer 2 — pure fold of one committed event → state
lib/state/{AgentStore,TraceStore}  Layer 2/3 — external stores (single source of truth)
lib/session/AgentSession.ts        orchestrator — protocol obligations live here
components/**                       Layer 3 — projection only; never touches the socket
```

The socket never writes React state directly. The DOM is a *projection* of
committed state, never the state itself.

---

## 1. `seq` ordering & deduplication — data structure and why

`OrderingBuffer` (`lib/protocol/orderingBuffer.ts`) holds two things:

- `nextExpectedSeq: number`
- `parked: Map<number, ServerMessage>`

Rules:

- **Commit strictly contiguously** — only release `seq === nextExpectedSeq`, then increment. Out-of-order messages are parked in the `Map`; each push drains the longest now-contiguous run.
- **Dedup is free.** Any `seq < nextExpectedSeq` was already committed, so it is dropped. Because we only ever commit contiguously, "already seen" is exactly "below the watermark" — no unbounded `Set` of seen ids is needed.
- **Why a `Map`** (not a heap or sorted array): O(1) park / dedup / delete, we always pull by exact key so iteration order is irrelevant, and the chaos reorder window is tiny (≤ 4), so the parked set is only ever a handful of entries.
- **Gaps stall; they do not skip.** A missing `seq` is a hole we refuse to render past. A latency spike is *not* a gap (the seq is in flight, just late), so we wait it out; a genuinely lost seq is healed by `RESUME` (§3), never guessed.
- **Per-turn scope.** The server resets `seq` to `0` on every `USER_MESSAGE`, so seqs are per-*turn*, not per-session — the spec's "globally ordered" holds only within one turn. We `buffer.reset()` at each turn boundary (`AgentSession.sendUserMessage`), which also scopes dedup to the turn so a fresh turn's `seq: 1` is never mistaken for a stale duplicate.

Covered by `lib/protocol/orderingBuffer.test.ts`: empty, single, in-order, fully reversed, gap-then-fill, duplicate (committed and uncommitted), a mixed chaotic stream (`[1,3,2,2,5,4] → [1,2,3,4,5]`), and per-turn reset.

## 2. Preventing layout shift during tool-call interruptions

A message body is an **ordered `Segment[]`** (text runs interleaved with tool
cards), never a single string (`lib/state/types.ts`, `lib/state/reducer.ts`):

- `TOKEN` appends to the trailing text run. `TOOL_CALL` pushes a new tool segment, which **closes** the current text run. `TOOL_RESULT` finds that segment by `call_id` and flips it to *done*. The next `TOKEN` opens a fresh text run *after* the card.
- **Why this removes reflow:** a closed text run is immutable, so React only ever mounts new nodes *below* it — frozen text physically cannot reflow. A single-string model has no slot for a card mid-text; the card can only sit before/after the whole string, and every token re-renders the entire text node (flicker + reflow).
- **Structural sharing:** the reducer rebuilds only the active assistant message (all others keep their reference), so `React.memo` repaints only the streaming bubble per token.
- **CSS:** cards are block elements between inline `whitespace-pre-wrap` text runs; the card grows *downward* (result appended below args) and the next text run sits after it, so `pending → done` never pushes earlier text; no absolute positioning or transforms; segment keys are append-only (never reordered), so nothing remounts.

## 3. Reconnection state recovery — DOM-consumed vs socket-received

- `highestProcessedSeq` is the highest seq **committed to the store** (folded into state/DOM) — *not* what arrived off the socket. Events still parked in the reorder buffer do **not** count.
- `RESUME` reports `highestProcessedSeq`, so the server replays exactly the gap the DOM has not consumed. Reporting "received" would skip events still parked and lose them forever.
- **`RESUME` is the first frame** on the new socket: the transport fires `onOpen` *before* flushing its outbox (`WebSocketClient`), and the orchestrator sends `RESUME` via `sendNow` there. Any queued `USER_MESSAGE` waits — otherwise it would reset the server's `seq`/history and erase the replay before we asked for it.
- Replayed events flow back through the **same** `OrderingBuffer`: ones already committed (seq < watermark) are deduped, the rest stitch in seq order — no jumps, no duplicates. Replay is itself clean (the server replays via `rawSend`, bypassing chaos), so the gap heals in order.
- **"Done" is quiescence, not `STREAM_END`** (which is not guaranteed — §6). A finalize timer resets on every commit: with no drop it waits 12 s (longer than the ≤ 8 s latency spikes) then marks `complete`; with a drop (`turnHadDrop`) it waits 4 s then marks `interrupted`, because the server does not resume the script after a drop.
- After `RESUME`, a short window suppresses PONGs to the replayed (fossil) PINGs so their stale challenges don't pollute `/log`.

## 4. What I'd change for 50 concurrent agent streams (ops dashboard)

- One `OrderingBuffer` + `highestProcessedSeq` **per stream**, keyed by `stream_id`/connection; the orchestrator becomes a registry of per-stream state machines.
- Move parsing + ordering into a **Web Worker** — 50 × ~30 tok/s ≈ 1,500 msg/s would saturate the main thread; the worker posts committed batches out.
- **Coalesce commits to animation frames** (one store flush per rAF, not per token) and give each stream its own store slice with selector subscriptions, so a token on stream 7 never re-renders the other 49.
- **Virtualize** the transcript and trace lists (windowing) — batching/lazy-expansion suffices for one stream, not 50 at once. UI becomes a virtualized grid of compact stream cards; expand one for full detail.
- Bound memory with a per-stream ring buffer on the trace.

## 5. What I'd change for 100× longer responses (document generation)

- The trailing text run grows unbounded today; appending to one growing string is O(n) per token → O(n²) over a long document. Fix: **chunk committed text into immutable blocks** (per paragraph/sentence) so each token only touches the tail block.
- **Virtualize** the transcript — keep the whole document in the store, render only the on-screen window.
- Incremental, per-block markdown parsing, memoized so settled blocks never re-parse.
- The trace already batches tokens into one row per run, so it scales as-is; the chat side is what needs block-chunking + windowing.

## 6. A failure mode in the protocol itself — the `TOOL_ACK` race (observed)

The server arms a **5-second ACK timer when it *attempts to send* a `TOOL_CALL`**, not when the client receives it (`waitForAck`). In chaos this is unwinnable for a correct client:

- `chaos.process()` can **buffer the `TOOL_CALL` in the server's own reorder buffer** and return nothing. The server then `await`s the ACK and sends nothing more, so the buffer never reaches its flush size, so the `TOOL_CALL` is **never delivered** — the server is waiting for an ack to a message it is preventing itself from sending. (A latency spike, up to ~8 s vs the 5 s window, is a milder version.)
- A client that acks **on receipt** — which this one does, once per `call_id`, the earliest physically possible moment — is still logged `TOOL_ACK_TIMEOUT` (`violation`), and its late-but-correct ack then logs `unexpected`.
- **Observed**, one chaos session via `/log`: **79 `ok` / 4 `violation` / 4 `unexpected`**. Every non-ok entry belonged to one of 4 slow tool calls, each producing a matched `TOOL_ACK_TIMEOUT` + late `TOOL_ACK` for the **same `call_id`**. Not one entry reflected a client error.
- Rendering survives anyway because `TOOL_CALL.seq < TOOL_RESULT.seq` always holds, so even when the result arrives first on the wire, the ordering buffer commits the call before the result and the segment-by-`call_id` model renders correctly.

Two sibling hazards we also designed around:

- **`STREAM_END` can vanish on a healthy connection.** At stream end the server flushes its reorder buffer and *then* sends `STREAM_END` back through `process()`, which can buffer it alone (size 1 < 4) and never flush it. So "done" never depends on `STREAM_END` (→ quiescence, §3).
- **No client-side cancel exists** (only `USER_MESSAGE` / `PONG` / `RESUME` / `TOOL_ACK`). So "Stop" is client-side — freeze the message, ignore the rest of the stream, but keep answering PONG/TOOL_ACK so `/log` stays clean. The only server-side abort is the next `USER_MESSAGE` (which calls `abortStream`).

## State management — and why

No Redux / Zustand / Context-as-store. Two plain TypeScript stores (`AgentStore`, `TraceStore`) consumed through `useSyncExternalStore`:

- The protocol layer must be **React-free** so the state machine is unit-testable without a renderer (it is — 23 tests, no DOM).
- React is a **projection**; `useSyncExternalStore` is the React-blessed way to subscribe to an external source of truth.
- **Two** stores so the chat and trace panels re-render independently — a token updating the trace must not re-render the chat, and vice versa. One store (or Context) would couple them.
- Immutable updates + structural sharing + `React.memo` deliver per-token render locality without a state library.

## Known limitations / deferred

- Trace ↔ chat highlight links by `call_id` (tool cards ↔ `TOOL_CALL`/`TOOL_RESULT`); token-row → text-chunk highlighting is best-effort, since the chat merges tokens into runs with no clean 1:1 mapping.
- A pending tool card whose turn is interrupted stays visually `pending` under the message-level `interrupted` note (rather than its own "abandoned" state).
- Virtualization is deliberately not implemented — lazy expansion (context tree) + token batching (trace) already satisfy "remain interactive"; it becomes necessary only at the scales in §4 / §5.
