import type { ServerMessage } from "../protocol/messages";

// ─────────────────────────────────────────────────────────────
// Trace model — a "flight recorder" of every protocol event, in
// raw RECEIPT order (so chaos — reordering, duplicates, drops — is
// visible here even while the chat shows the clean committed view).
//
// Consecutive TOKENs collapse into a single TokenGroupEntry so the
// rendered row count stays tiny under a token flood.
// ─────────────────────────────────────────────────────────────

export type TraceDirection = "in" | "out" | "sys";

export interface TokenGroupEntry {
  id: string;
  kind: "tokenGroup";
  direction: TraceDirection;
  streamId: string;
  count: number;
  firstT: number;
  lastT: number;
  text: string;
}

export interface SingleEntry {
  id: string;
  kind: "single";
  direction: TraceDirection;
  t: number;
  type: string;
  seq?: number;
  callId?: string;
  streamId?: string;
  contextId?: string;
  summary: string;
  raw: unknown;
}

export type TraceEntry = TokenGroupEntry | SingleEntry;

export type TraceCategory =
  | "tokens"
  | "tools"
  | "context"
  | "heartbeat"
  | "errors"
  | "other";

export function categoryOf(entry: TraceEntry): TraceCategory {
  if (entry.kind === "tokenGroup") return "tokens";
  switch (entry.type) {
    case "TOOL_CALL":
    case "TOOL_RESULT":
    case "TOOL_ACK":
      return "tools";
    case "CONTEXT_SNAPSHOT":
      return "context";
    case "PING":
    case "PONG":
      return "heartbeat";
    case "ERROR":
      return "errors";
    default:
      return "other";
  }
}

export function approxBytes(value: unknown): number {
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return 0;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024) {
    const decimals = bytes >= 1024 * 100 ? 0 : 1;
    return `${(bytes / 1024).toFixed(decimals)} KB`;
  }
  return `${bytes} B`;
}

/** Short mono summary for an inbound server message (non-TOKEN). */
export function summarizeServer(msg: ServerMessage): {
  type: string;
  summary: string;
  seq: number;
  callId?: string;
  streamId?: string;
  contextId?: string;
} {
  switch (msg.type) {
    case "TOOL_CALL":
      return {
        type: msg.type,
        seq: msg.seq,
        callId: msg.call_id,
        streamId: msg.stream_id,
        summary: `${msg.tool_name}(${Object.keys(msg.args).join(", ")})`,
      };
    case "TOOL_RESULT":
      return {
        type: msg.type,
        seq: msg.seq,
        callId: msg.call_id,
        streamId: msg.stream_id,
        summary: `→ {${Object.keys(msg.result).join(", ")}}`,
      };
    case "CONTEXT_SNAPSHOT":
      return {
        type: msg.type,
        seq: msg.seq,
        contextId: msg.context_id,
        summary: `${msg.context_id} · ${Object.keys(msg.data).length} keys · ${formatBytes(
          approxBytes(msg.data),
        )}`,
      };
    case "PING":
      return {
        type: msg.type,
        seq: msg.seq,
        summary: msg.challenge === "" ? "challenge (empty!)" : `challenge "${msg.challenge}"`,
      };
    case "STREAM_END":
      return { type: msg.type, seq: msg.seq, streamId: msg.stream_id, summary: msg.stream_id };
    case "ERROR":
      return { type: msg.type, seq: msg.seq, summary: `${msg.code}: ${msg.message}` };
    case "TOKEN":
      return { type: msg.type, seq: msg.seq, streamId: msg.stream_id, summary: msg.text };
    default:
      return { type: "UNKNOWN", seq: 0, summary: "" };
  }
}
