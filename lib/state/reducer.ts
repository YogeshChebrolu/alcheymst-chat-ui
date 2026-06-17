import type { ServerMessage } from "../protocol/messages";
import type {
  AppState,
  AssistantMessage,
  ChatMessage,
  Segment,
} from "./types";

// ─────────────────────────────────────────────────────────────
// Pure reducer: folds ONE already-committed (ordered, deduped)
// server message into state. No React, no side effects, no I/O —
// trivially unit-testable. Side effects (PONG, TOOL_ACK, RESUME)
// live in the session orchestrator, never here.
// ─────────────────────────────────────────────────────────────

/** Apply `fn` to the most recent assistant message, with structural
 *  sharing: unchanged messages keep their reference so `React.memo`
 *  skips them (only the streaming message re-renders per token). */
function mapActiveAssistant(
  messages: ChatMessage[],
  fn: (m: AssistantMessage) => AssistantMessage,
): ChatMessage[] {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.role === "assistant") {
      const updated = fn(m);
      if (updated === m) return messages;
      const copy = messages.slice();
      copy[i] = updated;
      return copy;
    }
  }
  return messages;
}

/** Append token text to the trailing text run, or start a new one
 *  if the last segment is a tool card (i.e. we just resumed). */
function appendToken(segments: Segment[], text: string): Segment[] {
  const last = segments[segments.length - 1];
  if (last && last.kind === "text") {
    const copy = segments.slice();
    copy[copy.length - 1] = { kind: "text", text: last.text + text };
    return copy;
  }
  return [...segments, { kind: "text", text }];
}

export function commit(state: AppState, msg: ServerMessage): AppState {
  switch (msg.type) {
    case "TOKEN": {
      const messages = mapActiveAssistant(state.messages, (m) => ({
        ...m,
        streamId: m.streamId ?? msg.stream_id,
        segments: appendToken(m.segments, msg.text),
        phase: m.phase === "complete" ? m.phase : "streaming",
      }));
      return { ...state, messages, currentSeq: msg.seq };
    }

    case "TOOL_CALL": {
      const messages = mapActiveAssistant(state.messages, (m) => ({
        ...m,
        streamId: m.streamId ?? msg.stream_id,
        segments: [
          ...m.segments,
          {
            kind: "tool",
            callId: msg.call_id,
            toolName: msg.tool_name,
            args: msg.args,
            status: "pending",
          },
        ],
        // Freeze the stream: the preceding text run is now closed.
        phase: "tool_call_pending",
      }));
      return { ...state, messages, currentSeq: msg.seq };
    }

    case "TOOL_RESULT": {
      const messages = mapActiveAssistant(state.messages, (m) => {
        let found = false;
        const segments: Segment[] = m.segments.map((s) => {
          if (s.kind === "tool" && s.callId === msg.call_id) {
            found = true;
            return { ...s, status: "done", result: msg.result };
          }
          return s;
        });
        // Defensive: a result for a call we never saw (force-flushed
        // buffer, cross-turn straggler). Don't crash — surface it.
        if (!found) {
          segments.push({
            kind: "tool",
            callId: msg.call_id,
            toolName: "(unknown)",
            args: {},
            status: "done",
            result: msg.result,
          });
        }
        return { ...m, segments, phase: "streaming" };
      });
      return { ...state, messages, currentSeq: msg.seq };
    }

    case "STREAM_END": {
      const messages = mapActiveAssistant(state.messages, (m) =>
        m.phase === "complete" ? m : { ...m, phase: "complete" },
      );
      return { ...state, messages, currentSeq: msg.seq };
    }

    case "CONTEXT_SNAPSHOT": {
      return {
        ...state,
        contexts: [
          ...state.contexts,
          { seq: msg.seq, contextId: msg.context_id, data: msg.data },
        ],
        currentSeq: msg.seq,
      };
    }

    case "ERROR": {
      return {
        ...state,
        lastError: `${msg.code}: ${msg.message}`,
        currentSeq: msg.seq,
      };
    }

    case "PING": {
      // Liveness is answered out-of-band on receipt; committing a
      // PING only advances the seq readout (and feeds the trace later).
      return { ...state, currentSeq: msg.seq };
    }

    default: {
      return state;
    }
  }
}

/** Flip the active stream to a terminal "interrupted" state — used
 *  when a drop truncates a turn and no STREAM_END will ever arrive. */
export function markInterrupted(state: AppState): AppState {
  const messages = mapActiveAssistant(state.messages, (m) =>
    m.phase === "complete" || m.phase === "interrupted"
      ? m
      : { ...m, phase: "interrupted" },
  );
  if (messages === state.messages) return state;
  return { ...state, messages };
}

/** Flip the active stream to "complete" without a STREAM_END — used when
 *  the stream goes quiet on a healthy connection (STREAM_END was lost or
 *  swallowed by the chaos buffer, but every token did arrive). */
export function markComplete(state: AppState): AppState {
  const messages = mapActiveAssistant(state.messages, (m) =>
    m.phase === "complete" || m.phase === "interrupted"
      ? m
      : { ...m, phase: "complete" },
  );
  if (messages === state.messages) return state;
  return { ...state, messages };
}

/** Flip the active stream to "stopped" — the user interrupted it. We freeze
 *  whatever has rendered and ignore the rest (the protocol has no cancel). */
export function markStopped(state: AppState): AppState {
  const messages = mapActiveAssistant(state.messages, (m) =>
    m.phase === "complete" || m.phase === "interrupted" || m.phase === "stopped"
      ? m
      : { ...m, phase: "stopped" },
  );
  if (messages === state.messages) return state;
  return { ...state, messages };
}
