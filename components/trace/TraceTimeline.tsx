"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTraceState } from "@/lib/session/SessionProvider";
import { categoryOf, type TraceCategory } from "@/lib/state/trace";
import { useHighlight } from "@/lib/ui/highlight";
import { TraceRow } from "./TraceRow";

type FilterKey = TraceCategory | "all";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "all" },
  { key: "tokens", label: "tokens" },
  { key: "tools", label: "tools" },
  { key: "context", label: "context" },
  { key: "heartbeat", label: "beat" },
  { key: "errors", label: "errors" },
];

export function TraceTimeline() {
  const entries = useTraceState();
  const { highlightedCallId, setHighlightedCallId } = useHighlight();
  const [filter, setFilter] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");

  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (filter !== "all" && categoryOf(e) !== filter) return false;
      if (q.length === 0) return true;
      const hay = e.kind === "tokenGroup" ? e.text : `${e.type} ${e.summary}`;
      return hay.toLowerCase().includes(q);
    });
  }, [entries, filter, search]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  }

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && atBottomRef.current) el.scrollTop = el.scrollHeight;
  });

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 space-y-2 border-b border-border px-3 py-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="search…"
          aria-label="Search trace events"
          className="w-full rounded-md border border-border bg-surface px-2 py-1 font-mono text-xs outline-none placeholder:text-muted focus:border-gold/50"
        />
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                aria-pressed={filter === f.key}
                className={`rounded px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
                  filter === f.key
                    ? "bg-gold/15 text-gold"
                    : "text-muted hover:text-text"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <span className="shrink-0 font-mono text-[11px] text-muted">
            {entries.length}
          </span>
        </div>
      </div>

      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto">
        {visible.length === 0 ? (
          <p className="px-4 py-6 font-mono text-xs text-muted">
            no events yet — send a message.
          </p>
        ) : (
          <ul>
            {visible.map((e) => (
              <TraceRow
                key={e.id}
                entry={e}
                highlighted={
                  e.kind === "single" &&
                  e.callId !== undefined &&
                  e.callId === highlightedCallId
                }
                onSelect={setHighlightedCallId}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
