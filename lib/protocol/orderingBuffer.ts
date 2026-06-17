import type { ServerMessage } from "./messages";

// ─────────────────────────────────────────────────────────────
// OrderingBuffer
//
// The spine of the protocol layer. Turns a messy inbound stream
// (out-of-order, duplicated, gapped) into a clean, contiguous,
// deduplicated commit stream — strictly in `seq` order.
//
// Invariants:
//   • We only ever commit `seq === nextExpectedSeq`, then advance.
//   • Dedup is free: any `seq < nextExpectedSeq` was already
//     committed, so it's a stale duplicate and is dropped.
//   • A gap stalls the drain (we do NOT skip ahead). Lost seqs are
//     healed by RESUME replay, not by guessing past them.
//
// `seq` is per-turn (the server resets it to 0 on every
// USER_MESSAGE), so callers MUST `reset()` at each turn boundary.
// ─────────────────────────────────────────────────────────────

export class OrderingBuffer {
  private nextExpectedSeq = 1;
  private readonly parked = new Map<number, ServerMessage>();

  /** Begin a new turn: seq space restarts at 1, buffer clears. */
  reset(): void {
    this.nextExpectedSeq = 1;
    this.parked.clear();
  }

  /** The seq we're currently waiting on to make progress. */
  get expecting(): number {
    return this.nextExpectedSeq;
  }

  /** How many out-of-order messages are held waiting on a gap. */
  get pendingCount(): number {
    return this.parked.size;
  }

  /**
   * Offer an inbound message. Returns the messages that became
   * committable as a result, already in ascending `seq` order
   * (possibly empty if this filled a gap only partially, or was a
   * duplicate/stale message).
   */
  push(msg: ServerMessage): ServerMessage[] {
    // Already committed → stale duplicate. Drop for free.
    if (msg.seq < this.nextExpectedSeq) return [];

    // Park by seq. A duplicate of an *uncommitted* seq simply
    // overwrites itself with an identical payload — harmless.
    this.parked.set(msg.seq, msg);

    return this.drain();
  }

  private drain(): ServerMessage[] {
    const out: ServerMessage[] = [];
    let next = this.parked.get(this.nextExpectedSeq);
    while (next !== undefined) {
      out.push(next);
      this.parked.delete(this.nextExpectedSeq);
      this.nextExpectedSeq += 1;
      next = this.parked.get(this.nextExpectedSeq);
    }
    return out;
  }
}
