import { describe, expect, it } from "vitest";
import {
  deepEqual,
  diffLevel,
  isExpandable,
  kindOf,
  summarize,
} from "./diff";

describe("kindOf / isExpandable", () => {
  it("classifies values", () => {
    expect(kindOf([])).toBe("array");
    expect(kindOf({})).toBe("object");
    expect(kindOf(null)).toBe("primitive");
    expect(kindOf(5)).toBe("primitive");
    expect(kindOf("x")).toBe("primitive");
  });

  it("only non-empty objects/arrays are expandable", () => {
    expect(isExpandable({ a: 1 })).toBe(true);
    expect(isExpandable([1])).toBe(true);
    expect(isExpandable([])).toBe(false);
    expect(isExpandable({})).toBe(false);
    expect(isExpandable(5)).toBe(false);
    expect(isExpandable(null)).toBe(false);
  });
});

describe("deepEqual", () => {
  it("compares primitives", () => {
    expect(deepEqual(1, 1)).toBe(true);
    expect(deepEqual(1, 2)).toBe(false);
    expect(deepEqual("a", "a")).toBe(true);
    expect(deepEqual(null, null)).toBe(true);
    expect(deepEqual(null, undefined)).toBe(false);
    expect(deepEqual(true, true)).toBe(true);
  });

  it("compares nested objects regardless of key order", () => {
    expect(deepEqual({ a: 1, b: { c: 2 } }, { b: { c: 2 }, a: 1 })).toBe(true);
    expect(deepEqual({ a: 1, b: { c: 2 } }, { a: 1, b: { c: 3 } })).toBe(false);
    expect(deepEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  });

  it("compares arrays by position", () => {
    expect(deepEqual([1, 2], [1, 2])).toBe(true);
    expect(deepEqual([1, 2], [2, 1])).toBe(false);
    expect(deepEqual([1], [1, 2])).toBe(false);
  });

  it("distinguishes arrays from objects", () => {
    expect(deepEqual([], {})).toBe(false);
  });
});

describe("diffLevel", () => {
  it("tags added / removed / changed / unchanged", () => {
    const entries = diffLevel({ a: 1, b: 2, c: 3 }, { a: 1, b: 99, d: 4 });
    const byKey = Object.fromEntries(entries.map((e) => [e.key, e.status]));
    expect(byKey).toEqual({
      a: "unchanged",
      b: "changed",
      c: "added",
      d: "removed",
    });
  });

  it("carries current and previous values for a changed key", () => {
    const [entry] = diffLevel({ a: 1 }, { a: 2 });
    expect(entry.status).toBe("changed");
    expect(entry.current).toBe(1);
    expect(entry.previous).toBe(2);
  });

  it("orders keys: current order first, then keys only in previous", () => {
    const entries = diffLevel({ a: 1, c: 3 }, { a: 1, b: 2 });
    expect(entries.map((e) => e.key)).toEqual(["a", "c", "b"]);
  });

  it("marks a nested change at the branch level (lazy — not recursive)", () => {
    const [entry] = diffLevel({ o: { x: 1 } }, { o: { x: 2 } });
    expect(entry.status).toBe("changed");
  });

  it("diffs arrays by index", () => {
    const entries = diffLevel([10, 20], [10, 99]);
    const byKey = Object.fromEntries(entries.map((e) => [e.key, e.status]));
    expect(byKey).toEqual({ "0": "unchanged", "1": "changed" });
  });

  it("handles missing sides", () => {
    expect(diffLevel(undefined, undefined)).toEqual([]);
    const [added] = diffLevel({ a: 1 }, undefined);
    expect(added.status).toBe("added");
    const [removed] = diffLevel(undefined, { a: 1 });
    expect(removed.status).toBe("removed");
  });
});

describe("summarize", () => {
  it("counts statuses", () => {
    const entries = diffLevel({ a: 1, b: 2, c: 3 }, { a: 1, b: 9 });
    expect(summarize(entries)).toEqual({
      added: 1, // c
      removed: 0,
      changed: 1, // b
      unchanged: 1, // a
    });
  });
});
