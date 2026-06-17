import { describe, expect, it } from "vitest";
import type { TokenMessage } from "./messages";
import { OrderingBuffer } from "./orderingBuffer";

// A TOKEN is the simplest carrier of a seq; we only assert on seq order.
function tok(seq: number): TokenMessage {
  return { type: "TOKEN", seq, text: `t${seq}`, stream_id: "s1" };
}

// Push a list of seqs and return the seqs that committed, in commit order.
function commit(buf: OrderingBuffer, seqs: number[]): number[] {
  const out: number[] = [];
  for (const s of seqs) {
    for (const m of buf.push(tok(s))) out.push(m.seq);
  }
  return out;
}

describe("OrderingBuffer", () => {
  it("starts empty, expecting seq 1", () => {
    const buf = new OrderingBuffer();
    expect(buf.expecting).toBe(1);
    expect(buf.pendingCount).toBe(0);
  });

  it("commits a single in-order message", () => {
    const buf = new OrderingBuffer();
    expect(commit(buf, [1])).toEqual([1]);
    expect(buf.expecting).toBe(2);
  });

  it("commits an in-order run as it arrives", () => {
    const buf = new OrderingBuffer();
    expect(commit(buf, [1, 2, 3])).toEqual([1, 2, 3]);
    expect(buf.expecting).toBe(4);
  });

  it("reorders an out-of-order pair", () => {
    const buf = new OrderingBuffer();
    expect(commit(buf, [2, 1])).toEqual([1, 2]);
  });

  it("reorders a fully reversed sequence", () => {
    const buf = new OrderingBuffer();
    // 3 and 2 park; 1 unblocks the whole contiguous run.
    expect(commit(buf, [3, 2, 1])).toEqual([1, 2, 3]);
    expect(buf.pendingCount).toBe(0);
  });

  it("stalls on a gap, then releases the run when it fills", () => {
    const buf = new OrderingBuffer();
    expect(commit(buf, [1])).toEqual([1]);
    expect(commit(buf, [3])).toEqual([]); // gap at 2 → held
    expect(buf.pendingCount).toBe(1);
    expect(commit(buf, [2])).toEqual([2, 3]); // gap filled → drains
    expect(buf.pendingCount).toBe(0);
  });

  it("drops duplicates of already-committed seqs", () => {
    const buf = new OrderingBuffer();
    commit(buf, [1, 2]); // committed 1,2 → expecting 3
    expect(commit(buf, [1])).toEqual([]); // stale duplicate
    expect(commit(buf, [2])).toEqual([]); // stale duplicate
  });

  it("collapses a duplicate of an uncommitted seq", () => {
    const buf = new OrderingBuffer();
    expect(commit(buf, [2, 2])).toEqual([]); // both park on the same seq
    expect(buf.pendingCount).toBe(1);
    expect(commit(buf, [1])).toEqual([1, 2]); // 2 commits exactly once
  });

  it("survives a chaotic stream (reorder + duplicate + gap) → clean, deduped, ordered", () => {
    const buf = new OrderingBuffer();
    // arrives shuffled with a duplicate 2 and a temporary gap
    expect(commit(buf, [1, 3, 2, 2, 5, 4])).toEqual([1, 2, 3, 4, 5]);
    expect(buf.expecting).toBe(6);
  });

  it("resets per turn: seq space restarts at 1", () => {
    const buf = new OrderingBuffer();
    commit(buf, [1, 2, 3]);
    buf.reset();
    expect(buf.expecting).toBe(1);
    expect(buf.pendingCount).toBe(0);
    // a fresh turn's seq 1 is NOT treated as a stale duplicate
    expect(commit(buf, [1])).toEqual([1]);
  });
});
