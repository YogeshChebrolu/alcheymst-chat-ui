"use client";

import { useState } from "react";
import {
  diffLevel,
  isExpandable,
  type ChangeStatus,
  type DiffEntry,
} from "@/lib/context/diff";

// Lazy recursive tree node. Children are diffed (`diffLevel`) ONLY when
// this node is expanded — so a 550KB snapshot is never walked in full,
// only the paths the user opens.

const STATUS_BORDER: Record<ChangeStatus, string> = {
  added: "border-l-2 border-ok/70",
  removed: "border-l-2 border-err/70",
  changed: "border-l-2 border-gold/70",
  unchanged: "border-l-2 border-transparent",
};

const BADGE: Record<ChangeStatus, { label: string; cls: string } | null> = {
  added: { label: "added", cls: "bg-ok/10 text-ok" },
  removed: { label: "removed", cls: "bg-err/10 text-err" },
  changed: { label: "changed", cls: "bg-gold/10 text-gold" },
  unchanged: null,
};

export function JsonTreeNode({
  entry,
  depth,
}: {
  entry: DiffEntry;
  depth: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const display = entry.status === "removed" ? entry.previous : entry.current;
  const expandable = isExpandable(display);

  // Children are diffed lazily — only when expanded. The React Compiler
  // memoizes this automatically, so no manual useMemo is needed.
  const children =
    expanded && expandable ? diffLevel(entry.current, entry.previous) : null;

  const badge = BADGE[entry.status];

  return (
    <div className={STATUS_BORDER[entry.status]}>
      <div
        className={`flex items-start gap-1 py-0.5 pr-2 font-mono text-xs ${
          expandable ? "cursor-pointer hover:bg-surface/40" : ""
        }`}
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
        onClick={expandable ? () => setExpanded((e) => !e) : undefined}
      >
        <span className="w-3 shrink-0 text-muted" aria-hidden>
          {expandable ? (expanded ? "▾" : "▸") : ""}
        </span>
        <span className="min-w-0 break-words">
          <span className="text-tool">{entry.key}</span>
          <span className="text-muted">: </span>
          <ValuePreview entry={entry} display={display} expandable={expandable} />
          {badge && (
            <span
              className={`ml-2 rounded px-1 text-[9px] uppercase tracking-wide ${badge.cls}`}
            >
              {badge.label}
            </span>
          )}
        </span>
      </div>

      {children !== null && (
        <div>
          {children.map((child) => (
            <JsonTreeNode key={child.key} entry={child} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

function ValuePreview({
  entry,
  display,
  expandable,
}: {
  entry: DiffEntry;
  display: unknown;
  expandable: boolean;
}) {
  if (expandable) {
    const isArray = Array.isArray(display);
    const count = isArray
      ? display.length
      : Object.keys(display as object).length;
    return (
      <span className="text-muted">{isArray ? `[ ${count} ]` : `{ ${count} }`}</span>
    );
  }
  if (entry.status === "changed") {
    return (
      <span>
        <span className="line-through opacity-60">
          <Primitive value={entry.previous} />
        </span>
        <span className="text-muted"> → </span>
        <Primitive value={entry.current} />
      </span>
    );
  }
  if (entry.status === "removed") {
    return (
      <span className="line-through opacity-60">
        <Primitive value={entry.previous} />
      </span>
    );
  }
  return <Primitive value={display} />;
}

function Primitive({ value }: { value: unknown }) {
  if (typeof value === "string") {
    const text = value.length > 80 ? `${value.slice(0, 80)}…` : value;
    return <span className="text-ok/90">&quot;{text}&quot;</span>;
  }
  if (typeof value === "number") return <span className="text-gold">{value}</span>;
  if (typeof value === "boolean")
    return <span className="text-tool">{String(value)}</span>;
  if (value === null) return <span className="text-muted">null</span>;
  if (value === undefined) return <span className="text-muted">—</span>;
  return <span className="text-muted">{String(value)}</span>;
}
