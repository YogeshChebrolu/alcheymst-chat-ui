"use client";

import { useMemo, useState } from "react";
import { diffLevel, summarize } from "@/lib/context/diff";
import { useChatState } from "@/lib/session/SessionProvider";
import type { ContextSnapshot } from "@/lib/state/types";
import { JsonTreeNode } from "./JsonTreeNode";

export function ContextInspector() {
  const { contexts } = useChatState();

  // Group snapshots by context_id, preserving first-seen order.
  const groups = useMemo(() => {
    const m = new Map<string, ContextSnapshot[]>();
    for (const c of contexts) {
      const arr = m.get(c.contextId);
      if (arr) arr.push(c);
      else m.set(c.contextId, [c]);
    }
    return m;
  }, [contexts]);

  const contextIds = useMemo(() => Array.from(groups.keys()), [groups]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const activeId =
    selectedId !== null && groups.has(selectedId)
      ? selectedId
      : (contextIds[contextIds.length - 1] ?? null);

  const snapshots = activeId !== null ? (groups.get(activeId) ?? []) : [];

  // `null` = follow the latest snapshot (derived, no effect needed);
  // a number = the user scrubbed to that index. Switching context_id
  // resets to follow. New snapshots auto-advance while following.
  const [userIndex, setUserIndex] = useState<number | null>(null);
  const lastIndex = Math.max(0, snapshots.length - 1);
  const clampedIndex =
    userIndex === null ? lastIndex : Math.min(Math.max(userIndex, 0), lastIndex);
  const current = snapshots[clampedIndex];
  const previous = clampedIndex > 0 ? snapshots[clampedIndex - 1] : undefined;

  // Root diff is computed once per selected snapshot, then memoized.
  // `deepEqual` short-circuits, so even the 550KB key resolves fast.
  const entries = useMemo(
    () => diffLevel(current?.data, previous?.data),
    [current, previous],
  );
  const sum = useMemo(() => summarize(entries), [entries]);

  if (contexts.length === 0) {
    return (
      <p className="px-4 py-6 font-mono text-xs leading-5 text-muted">
        no context snapshots yet — try{" "}
        <span className="text-text">summarize the report</span> or{" "}
        <span className="text-text">schema</span>.
      </p>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {contextIds.length > 1 && (
        <div className="flex shrink-0 flex-wrap gap-1 border-b border-border px-3 py-2">
          {contextIds.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSelectedId(id);
                setUserIndex(null);
              }}
              className={`rounded px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
                id === activeId ? "bg-gold/15 text-gold" : "text-muted hover:text-text"
              }`}
            >
              {id}
            </button>
          ))}
        </div>
      )}

      <div className="shrink-0 space-y-2 border-b border-border px-3 py-2">
        <div className="flex items-center justify-between font-mono text-[11px]">
          <span className="text-tool">{activeId}</span>
          <span className="text-muted">seq #{current?.seq ?? "-"}</span>
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px]">
          <button
            type="button"
            disabled={clampedIndex <= 0}
            onClick={() => setUserIndex(clampedIndex - 1)}
            aria-label="Previous snapshot"
            className="rounded border border-border px-1.5 py-0.5 text-muted transition-colors hover:enabled:text-text disabled:opacity-30"
          >
            ◀
          </button>
          <span className="text-text">
            snapshot {clampedIndex + 1} / {snapshots.length}
          </span>
          <button
            type="button"
            disabled={clampedIndex >= lastIndex}
            onClick={() => {
              const next = clampedIndex + 1;
              setUserIndex(next >= lastIndex ? null : next);
            }}
            aria-label="Next snapshot"
            className="rounded border border-border px-1.5 py-0.5 text-muted transition-colors hover:enabled:text-text disabled:opacity-30"
          >
            ▶
          </button>
          <span className="ml-auto flex items-center gap-2 text-[10px]">
            {previous === undefined ? (
              <span className="text-muted">initial</span>
            ) : (
              <>
                {sum.changed > 0 && (
                  <span className="text-gold">{sum.changed} changed</span>
                )}
                {sum.added > 0 && <span className="text-ok">{sum.added} added</span>}
                {sum.removed > 0 && (
                  <span className="text-err">{sum.removed} removed</span>
                )}
              </>
            )}
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-auto py-1">
        {entries.map((e) => (
          <JsonTreeNode key={e.key} entry={e} depth={0} />
        ))}
      </div>
    </div>
  );
}
