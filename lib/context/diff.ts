// ─────────────────────────────────────────────────────────────
// JSON diff engine for the Context Inspector.
//
// Pure, dependency-free, unit-testable. The key design choice is
// LAZINESS: `diffLevel` compares exactly ONE level of two values.
// The tree calls it again per node only when that node is expanded,
// so a 550KB snapshot never gets diffed in full — only the paths the
// user actually opens. `deepEqual` short-circuits on the first
// difference, so marking a huge subtree "changed" is cheap.
// ─────────────────────────────────────────────────────────────

export type JsonValueKind = "object" | "array" | "primitive";

export type ChangeStatus = "added" | "removed" | "changed" | "unchanged";

export interface DiffEntry {
  key: string;
  status: ChangeStatus;
  current: unknown; // undefined when removed
  previous: unknown; // undefined when added
}

export interface DiffSummary {
  added: number;
  removed: number;
  changed: number;
  unchanged: number;
}

export function kindOf(value: unknown): JsonValueKind {
  if (Array.isArray(value)) return "array";
  if (value !== null && typeof value === "object") return "object";
  return "primitive";
}

export function isExpandable(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (value !== null && typeof value === "object") {
    return Object.keys(value).length > 0;
  }
  return false;
}

/** Key/value pairs of an object or array (indices as keys), else empty. */
function entriesOf(value: unknown): Map<string, unknown> {
  const map = new Map<string, unknown>();
  if (Array.isArray(value)) {
    value.forEach((v, i) => map.set(String(i), v));
  } else if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) map.set(k, v);
  }
  return map;
}

/** Structural equality, short-circuiting on the first difference. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return a === b;
  if (typeof a !== "object") return false; // primitives handled by === above

  const aIsArray = Array.isArray(a);
  if (aIsArray !== Array.isArray(b)) return false;

  const ae = entriesOf(a);
  const be = entriesOf(b);
  if (ae.size !== be.size) return false;
  for (const [k, v] of ae) {
    if (!be.has(k)) return false;
    if (!deepEqual(v, be.get(k))) return false;
  }
  return true;
}

/**
 * Diff ONE level of two values. Returns an entry per key in the union
 * of `current` and `previous` (current order first, then keys only in
 * previous), each tagged added / removed / changed / unchanged.
 */
export function diffLevel(current: unknown, previous: unknown): DiffEntry[] {
  const cur = entriesOf(current);
  const prev = entriesOf(previous);

  const keys: string[] = [];
  const seen = new Set<string>();
  for (const k of cur.keys()) {
    keys.push(k);
    seen.add(k);
  }
  for (const k of prev.keys()) {
    if (!seen.has(k)) keys.push(k);
  }

  return keys.map((key) => {
    const inCur = cur.has(key);
    const inPrev = prev.has(key);
    if (inCur && !inPrev) {
      return { key, status: "added", current: cur.get(key), previous: undefined };
    }
    if (!inCur && inPrev) {
      return { key, status: "removed", current: undefined, previous: prev.get(key) };
    }
    const c = cur.get(key);
    const p = prev.get(key);
    return {
      key,
      status: deepEqual(c, p) ? "unchanged" : "changed",
      current: c,
      previous: p,
    };
  });
}

export function summarize(entries: DiffEntry[]): DiffSummary {
  const summary: DiffSummary = { added: 0, removed: 0, changed: 0, unchanged: 0 };
  for (const e of entries) summary[e.status] += 1;
  return summary;
}
