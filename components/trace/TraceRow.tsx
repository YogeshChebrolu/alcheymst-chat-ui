"use client";

import { memo, useEffect, useRef, useState } from "react";
import {
  categoryOf,
  type TraceCategory,
  type TraceEntry,
} from "@/lib/state/trace";

// Memoized: only the row whose props changed re-renders. Per token,
// that's the growing token group; on highlight, it's the two rows whose
// `highlighted` flips. Everything else is skipped.

const CAT_COLOR: Record<TraceCategory, string> = {
  tokens: "text-muted",
  tools: "text-tool",
  context: "text-gold",
  heartbeat: "text-muted",
  errors: "text-err",
  other: "text-text",
};

const DIR_SYMBOL: Record<TraceEntry["direction"], string> = {
  in: "←",
  out: "→",
  sys: "•",
};

const MAX_EXPANDED_CHARS = 4000;

function safeJson(value: unknown): string {
  let text: string;
  try {
    text = JSON.stringify(value, null, 2);
  } catch {
    text = String(value);
  }
  if (text.length > MAX_EXPANDED_CHARS) {
    return `${text.slice(0, MAX_EXPANDED_CHARS)}\n… (truncated, ${text.length} chars total)`;
  }
  return text;
}

export const TraceRow = memo(function TraceRow({
  entry,
  highlighted,
  onSelect,
}: {
  entry: TraceEntry;
  highlighted: boolean;
  onSelect: (callId: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLLIElement>(null);
  const color = CAT_COLOR[categoryOf(entry)];
  const dir = DIR_SYMBOL[entry.direction];
  const callId = entry.kind === "single" ? entry.callId : undefined;

  // When this row becomes the highlighted one, bring it into view.
  useEffect(() => {
    if (highlighted) {
      ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [highlighted]);

  function handleClick() {
    setOpen((o) => !o);
    if (callId !== undefined) onSelect(callId); // link to the chat tool card
  }

  const rowClass = `border-b border-border/40 ${highlighted ? "bg-gold/10" : ""}`;

  if (entry.kind === "tokenGroup") {
    const duration = ((entry.lastT - entry.firstT) / 1000).toFixed(1);
    return (
      <li ref={ref} className={rowClass}>
        <button
          type="button"
          onClick={handleClick}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface/50"
        >
          <span className="w-11 shrink-0 font-mono text-[10px] text-muted">
            {(entry.firstT / 1000).toFixed(1)}s
          </span>
          <span className="text-muted" aria-hidden>
            {dir}
          </span>
          <span className={`font-mono text-[11px] ${color}`}>
            TOKEN ×{entry.count}
          </span>
          <span className="ml-auto font-mono text-[10px] text-muted">
            {duration}s
          </span>
        </button>
        {open && (
          <pre className="whitespace-pre-wrap break-words px-3 pb-2 pl-[3.75rem] font-mono text-[11px] text-text/80">
            {entry.text}
          </pre>
        )}
      </li>
    );
  }

  return (
    <li ref={ref} className={rowClass}>
      <button
        type="button"
        onClick={handleClick}
        className="flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-surface/50"
      >
        <span className="w-11 shrink-0 pt-0.5 font-mono text-[10px] text-muted">
          {(entry.t / 1000).toFixed(1)}s
        </span>
        <span className="pt-0.5 text-muted" aria-hidden>
          {dir}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`font-mono text-[11px] ${color}`}>{entry.type}</span>
          {entry.seq !== undefined && (
            <span className="ml-1.5 font-mono text-[10px] text-muted">
              #{entry.seq}
            </span>
          )}
          <span className="block break-words font-mono text-[11px] text-text/70">
            {entry.summary}
          </span>
        </span>
      </button>
      {open && (
        <pre className="whitespace-pre-wrap break-words px-3 pb-2 pl-[3.75rem] font-mono text-[10px] text-text/70">
          {safeJson(entry.raw)}
        </pre>
      )}
    </li>
  );
});
