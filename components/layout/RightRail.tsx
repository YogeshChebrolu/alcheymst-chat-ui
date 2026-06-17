"use client";

import { ContextInspector } from "../context/ContextInspector";
import { TraceTimeline } from "../trace/TraceTimeline";

export type RailTab = "trace" | "context";

export function RightRail({
  tab,
  onTab,
}: {
  tab: RailTab;
  onTab: (tab: RailTab) => void;
}) {
  return (
    <aside className="flex w-[380px] shrink-0 flex-col border-l border-border bg-bg">
      <div className="flex h-11 shrink-0 border-b border-border">
        <TabButton active={tab === "trace"} onClick={() => onTab("trace")}>
          Trace
        </TabButton>
        <TabButton active={tab === "context"} onClick={() => onTab("context")}>
          Context
        </TabButton>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        {tab === "trace" ? <TraceTimeline /> : <ContextInspector />}
      </div>
    </aside>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`relative flex-1 font-mono text-xs uppercase tracking-wider transition-colors ${
        active ? "text-gold" : "text-muted hover:text-text"
      }`}
    >
      {children}
      {active && <span className="absolute inset-x-0 bottom-0 h-px bg-gold" aria-hidden />}
    </button>
  );
}
