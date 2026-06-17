# Decisions

Notes on the main decisions

The app is split so that protocol logic never lives in React. One React-free
layer works out what's true (order, duplicates, what's been rendered), and the
components just draw whatever it commits.

```
lib/transport/WebSocketClient.ts        the socket + reconnection/backoff
lib/protocol/orderingBuffer.ts          seq reorder + dedup (no React)
lib/state/reducer.ts                    applies one committed event to state
lib/state/AgentStore.ts, TraceStore.ts  the two stores (source of truth)
lib/session/AgentSession.ts             wires it together; protocol rules live here
components/**                           rendering only
```

Every incoming message goes two places at once: recorded raw for the trace
(arrival order, so chaos is visible), and pushed through the ordering buffer for
the chat (committed order).

```mermaid
flowchart LR
  M[ServerMessage off socket] --> T[record raw to TraceStore]
  M --> B[OrderingBuffer]
  B -->|in seq order, deduped| R[reducer] --> S[AgentStore] --> U[React draws committed state]
```

## 1. Ordering and duplicates - `lib/protocol/orderingBuffer.ts`

`OrderingBuffer` keeps one counter, `nextExpectedSeq`, and a `Map` of messages
that arrived early, `parked`. It releases messages strictly in order; a
duplicate is just a seq we've already passed.

```mermaid
flowchart TD
  A[message arrives] --> B{seq below the counter?}
  B -->|yes| C[drop: already shown]
  B -->|no| D[park in Map by seq]
  D --> E{is the next seq in the Map?}
  E -->|yes| F[commit it, advance the counter]
  F --> E
  E -->|no| G[wait: a gap stalls]
```

- We use a `Map` because we always look up by exact seq, and the chaos reorder window is tiny (≤ 4), so only a handful are ever parked.
- When a gap stalls, it never skips. A latency spike isn't a gap (the seq is just late), so we wait for it; a genuinely lost seq is healed by RESUME.
- `seq` resets to 0 on every `USER_MESSAGE`, so it's per-turn, not global. `AgentSession.sendUserMessage` calls `buffer.reset()` each turn, so a new turn's seq 1 is never mistaken for an old duplicate.

Tested in `lib/protocol/orderingBuffer.test.ts`: reversed, gaps, duplicates, a
shuffled `[1,3,2,2,5,4] → [1,2,3,4,5]`, and the per-turn reset.

## 2. No layout shift when a tool call interrupts - `lib/state/reducer.ts`, `types.ts`

A message body is an ordered list of segments (text runs and tool cards), not
one string. Each event just edits that list:

```mermaid
flowchart TD
  A{event} -->|TOKEN| B[append to the current text run]
  A -->|TOOL_CALL| C[close the run, push a tool card]
  A -->|TOOL_RESULT| D[find the card by call_id, mark it done]
```

The body is a `Segment[]` (`TextSegment` runs interleaved with `ToolSegment`
cards), not a string, so a tool call can land mid-message without shoving text
around. A finished `TextSegment` is never touched again — a `ToolSegment` just
appends after it and grows downward (result under args), so the text above it
never moves.

## 3. Reconnecting cleanly - `WebSocketClient`, `AgentSession`

We track `highestProcessedSeq`, the highest seq actually committed (rendered),
not just received. On reconnect we send it as `RESUME` and the server replays
the rest.

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Server
  Note over C,S: streaming… committed up to seq N
  S--xC: socket drops (1006)
  C->>S: RESUME(last_seq = N) - first frame
  S->>C: replay seq > N (clean, bypasses chaos)
  C->>C: dedup + stitch via OrderingBuffer
  Note over C: no STREAM_END → interrupted + Retry
```

- `RESUME` goes first, before any queued `USER_MESSAGE` - otherwise that message would reset the server's history and leave nothing to replay. (`WebSocketClient` fires `onOpen` before flushing its outbox; `AgentSession` sends RESUME via `sendNow`.)
- Replayed events run back through the same `OrderingBuffer`, so already-shown ones are deduped and the rest slot in.
- `STREAM_END` isn't guaranteed, so "done" is decided by a quiet timer: 12s normally, or 4s after a drop (`turnHadDrop`), which marks the turn `interrupted` since the server won't resume the script.

## Scaling — what we learned

Building the single-stream version made it clear where it would have to change
for more, so two notes on that:

- **Many streams at once.** State is keyed to one stream today. We'd give each stream its own `OrderingBuffer` and `highestProcessedSeq` and turn `AgentSession` into a registry of them. With enough streams the per-token work adds up, so parsing and ordering would move into a Web Worker, store updates would batch once per frame instead of per token, and the lists would render only what's on screen.
- **Much longer responses.** A token is appended to the current `TextSegment`, which is cheap for a chat reply but gets slow once one run grows into a document (the text keeps being recopied). We'd hold committed text as fixed blocks so a new token only touches the last block, and window the transcript. The trace already groups tokens into one row per burst, so that side already holds up.

## State: why no Redux

Two plain stores (`AgentStore`, `TraceStore`) read through
`useSyncExternalStore`. The protocol layer stays outside React so it's testable
on its own (23 tests, no browser), and keeping the chat and trace in separate
stores means a token landing in the trace doesn't re-render the chat.

## Known rough edges

- The trace ↔ chat highlight links by `call_id`; linking a plain token row to its exact text is best-effort.
- A pending tool card on an interrupted turn stays `pending` under the interrupted note, with no separate "abandoned" state.
- No virtualization yet - lazy-expanding the context tree and batching tokens in the trace are enough at this scale; it would only matter for the scaling cases above.
