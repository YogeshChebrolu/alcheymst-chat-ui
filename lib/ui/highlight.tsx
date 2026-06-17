"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

// ─────────────────────────────────────────────────────────────
// Cross-panel highlight link. One shared `highlightedCallId` ties a
// chat tool card to its TOOL_CALL/TOOL_RESULT rows in the trace.
// Clicking either side sets it; both sides highlight + scroll into
// view. Kept tiny and UI-only — it never touches protocol state.
// ─────────────────────────────────────────────────────────────

interface HighlightApi {
  highlightedCallId: string | null;
  setHighlightedCallId: (id: string | null) => void;
}

const HighlightContext = createContext<HighlightApi | null>(null);

export function HighlightProvider({ children }: { children: ReactNode }) {
  const [highlightedCallId, setHighlightedCallId] = useState<string | null>(
    null,
  );
  return (
    <HighlightContext.Provider value={{ highlightedCallId, setHighlightedCallId }}>
      {children}
    </HighlightContext.Provider>
  );
}

export function useHighlight(): HighlightApi {
  const ctx = useContext(HighlightContext);
  if (ctx === null) {
    throw new Error("useHighlight must be used within a HighlightProvider");
  }
  return ctx;
}
