// ─────────────────────────────────────────────────────────────
// Application state — the single source of truth React projects.
//
// A message body is NOT a string. It's an ordered list of
// `Segment`s (text runs interleaved with tool cards) so a tool
// call can interrupt mid-stream without reflowing frozen text:
// a new segment is *appended*, prior segments are never mutated.
// ─────────────────────────────────────────────────────────────

export type ConnectionStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "closed";

export type StreamPhase =
  | "streaming"
  | "tool_call_pending"
  | "complete"
  | "interrupted"
  | "stopped";

export interface TextSegment {
  kind: "text";
  text: string;
}

export interface ToolSegment {
  kind: "tool";
  callId: string;
  toolName: string;
  args: Record<string, unknown>;
  status: "pending" | "done";
  result?: Record<string, unknown>;
}

export type Segment = TextSegment | ToolSegment;

export interface UserMessage {
  id: string;
  role: "user";
  text: string;
}

export interface AssistantMessage {
  id: string;
  role: "assistant";
  /** The user prompt that started this turn — used by the Retry button. */
  prompt: string;
  streamId: string | null;
  segments: Segment[];
  phase: StreamPhase;
}

export type ChatMessage = UserMessage | AssistantMessage;

export interface ContextSnapshot {
  seq: number;
  contextId: string;
  data: Record<string, unknown>;
}

export interface AppState {
  status: ConnectionStatus;
  /** Highest seq committed in the current turn (drives the seq readout). */
  currentSeq: number;
  messages: ChatMessage[];
  /** Context snapshots seen this session (rendered by the inspector later). */
  contexts: ContextSnapshot[];
  lastError: string | null;
}

export const initialState: AppState = {
  status: "connecting",
  currentSeq: 0,
  messages: [],
  contexts: [],
  lastError: null,
};
