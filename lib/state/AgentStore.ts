import type { ServerMessage } from "../protocol/messages";
import { commit, markComplete, markInterrupted, markStopped } from "./reducer";
import {
  initialState,
  type AppState,
  type AssistantMessage,
  type ConnectionStatus,
} from "./types";

// ─────────────────────────────────────────────────────────────
// AgentStore
//
// A React-free external store (the "single source of truth").
// React subscribes via `useSyncExternalStore`; the socket never
// touches React state directly — it dispatches here. State is
// updated immutably so referential equality drives re-renders.
// ─────────────────────────────────────────────────────────────

type Listener = () => void;

let idCounter = 0;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${idCounter}`;
}

export class AgentStore {
  private state: AppState = initialState;
  private readonly listeners = new Set<Listener>();

  // Stable identities so they can be passed straight to
  // useSyncExternalStore without re-subscribing each render.
  readonly getSnapshot = (): AppState => this.state;

  readonly subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(next: AppState): void {
    if (next === this.state) return;
    this.state = next;
    this.listeners.forEach((l) => l());
  }

  setStatus(status: ConnectionStatus): void {
    if (this.state.status === status) return;
    this.set({ ...this.state, status });
  }

  /** Open a new conversation turn: append the user message and a
   *  fresh assistant shell that subsequent committed events fill. */
  startTurn(content: string): void {
    const user = { id: nextId("u"), role: "user" as const, text: content };
    const assistant: AssistantMessage = {
      id: nextId("a"),
      role: "assistant",
      prompt: content,
      streamId: null,
      segments: [],
      phase: "streaming",
    };
    this.set({
      ...this.state,
      messages: [...this.state.messages, user, assistant],
      currentSeq: 0,
      lastError: null,
    });
  }

  commit(msg: ServerMessage): void {
    this.set(commit(this.state, msg));
  }

  markInterrupted(): void {
    this.set(markInterrupted(this.state));
  }

  markComplete(): void {
    this.set(markComplete(this.state));
  }

  markStopped(): void {
    this.set(markStopped(this.state));
  }

  dismissError(): void {
    if (this.state.lastError === null) return;
    this.set({ ...this.state, lastError: null });
  }
}
