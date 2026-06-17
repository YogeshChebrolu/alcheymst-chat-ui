"use client";

import { useEffect, useRef } from "react";
import type { ToolSegment } from "@/lib/state/types";
import { useHighlight } from "@/lib/ui/highlight";

// A tool call rendered as a block between text runs. Growth happens
// downward (result appended below args), so the frozen text ABOVE the
// card never reflows when pending → done. Clicking the header links it
// to its TOOL_CALL/TOOL_RESULT rows in the trace.
export function ToolCard({ segment }: { segment: ToolSegment }) {
  const pending = segment.status === "pending";
  const { highlightedCallId, setHighlightedCallId } = useHighlight();
  const highlighted = highlightedCallId === segment.callId;
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (highlighted) {
      ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [highlighted]);

  return (
    <div
      ref={ref}
      className={`my-3 overflow-hidden rounded-lg border bg-surface ${
        highlighted ? "border-gold/70" : "border-border"
      }`}
    >
      <button
        type="button"
        onClick={() => setHighlightedCallId(segment.callId)}
        title="Highlight in trace"
        className="flex w-full items-center gap-2 border-b border-border px-3 py-2 text-left transition-colors hover:bg-bg/40"
      >
        <span className="text-tool" aria-hidden>
          ⚙
        </span>
        <span className="font-mono text-sm text-text">{segment.toolName}</span>
        <span
          className={`ml-auto font-mono text-[11px] uppercase tracking-wider ${
            pending ? "animate-status-pulse text-gold" : "text-ok"
          }`}
        >
          {pending ? "pending" : "done"}
        </span>
      </button>

      <div className="space-y-2 px-3 py-2.5 font-mono text-xs">
        <Field label="args" tone="text">
          {JSON.stringify(segment.args, null, 2)}
        </Field>
        {segment.result !== undefined && (
          <Field label="result" tone="ok">
            {JSON.stringify(segment.result, null, 2)}
          </Field>
        )}
      </div>
    </div>
  );
}

function Field({
  label,
  tone,
  children,
}: {
  label: string;
  tone: "text" | "ok";
  children: string;
}) {
  return (
    <div>
      <div className="mb-0.5 text-[10px] uppercase tracking-wider text-muted">
        {label}
      </div>
      <pre
        className={`whitespace-pre-wrap break-words ${
          tone === "ok" ? "text-ok/90" : "text-text/85"
        }`}
      >
        {children}
      </pre>
    </div>
  );
}
