import type {
  SingleEntry,
  TokenGroupEntry,
  TraceDirection,
  TraceEntry,
} from "./trace";

// ─────────────────────────────────────────────────────────────
// TraceStore — a second external store (same pub/sub shape as
// AgentStore) dedicated to the event timeline. Kept separate so the
// trace panel and chat panel re-render independently.
//
// Token batching lives here: consecutive TOKENs fold into the
// trailing TokenGroupEntry instead of each becoming a row.
// ─────────────────────────────────────────────────────────────

type Listener = () => void;

const MAX_ENTRIES = 2000;

let traceIdCounter = 0;
function nextTraceId(): string {
  traceIdCounter += 1;
  return `t_${traceIdCounter}`;
}

export type TraceInput =
  | {
      batch: true;
      direction: TraceDirection;
      seq: number;
      streamId: string;
      text: string;
    }
  | {
      batch: false;
      direction: TraceDirection;
      type: string;
      seq?: number;
      callId?: string;
      streamId?: string;
      contextId?: string;
      summary: string;
      raw: unknown;
    };

export class TraceStore {
  private entries: TraceEntry[] = [];
  private readonly listeners = new Set<Listener>();
  private start: number | null = null;

  readonly getSnapshot = (): TraceEntry[] => this.entries;

  readonly subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(next: TraceEntry[]): void {
    // Cap memory/DOM growth; never silently — the panel shows the count.
    this.entries =
      next.length > MAX_ENTRIES ? next.slice(next.length - MAX_ENTRIES) : next;
    this.listeners.forEach((l) => l());
  }

  private now(): number {
    if (this.start === null) this.start = performance.now();
    return performance.now() - this.start;
  }

  record(input: TraceInput): void {
    const t = this.now();

    if (input.batch) {
      const last = this.entries[this.entries.length - 1];
      // Fold into the trailing token group only if it's *immediately*
      // preceding (any other event closes the group).
      if (
        last &&
        last.kind === "tokenGroup" &&
        last.direction === input.direction &&
        last.streamId === input.streamId
      ) {
        const updated: TokenGroupEntry = {
          ...last,
          count: last.count + 1,
          lastT: t,
          text: last.text + input.text,
        };
        const copy = this.entries.slice();
        copy[copy.length - 1] = updated; // only the last row gets a new ref
        this.set(copy);
        return;
      }
      const entry: TokenGroupEntry = {
        id: nextTraceId(),
        kind: "tokenGroup",
        direction: input.direction,
        streamId: input.streamId,
        count: 1,
        firstT: t,
        lastT: t,
        text: input.text,
      };
      this.set([...this.entries, entry]);
      return;
    }

    const entry: SingleEntry = {
      id: nextTraceId(),
      kind: "single",
      direction: input.direction,
      t,
      type: input.type,
      seq: input.seq,
      callId: input.callId,
      streamId: input.streamId,
      contextId: input.contextId,
      summary: input.summary,
      raw: input.raw,
    };
    this.set([...this.entries, entry]);
  }

  clear(): void {
    this.start = null;
    this.set([]);
  }
}
