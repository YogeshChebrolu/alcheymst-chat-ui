"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { AGENT_WS_URL } from "../config";
import type { TraceEntry } from "../state/trace";
import type { AppState } from "../state/types";
import { AgentSession } from "./AgentSession";

// ─────────────────────────────────────────────────────────────
// One session instance, shared via context. Each panel subscribes
// to the store slice it needs (chat vs trace) so they re-render
// independently — the trace updating per token never re-renders
// the chat, and vice versa.
// ─────────────────────────────────────────────────────────────

const SessionContext = createContext<AgentSession | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  // Lazy initializer → constructed exactly once, safe to read during
  // render (no socket opens here; that happens in the effect below).
  const [session] = useState(() => new AgentSession(AGENT_WS_URL));

  useEffect(() => {
    session.connect();
    return () => session.dispose();
  }, [session]);

  return (
    <SessionContext.Provider value={session}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): AgentSession {
  const session = useContext(SessionContext);
  if (session === null) {
    throw new Error("useSession must be used within a SessionProvider");
  }
  return session;
}

export function useChatState(): AppState {
  const { store } = useSession();
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

export function useTraceState(): TraceEntry[] {
  const { traceStore } = useSession();
  return useSyncExternalStore(
    traceStore.subscribe,
    traceStore.getSnapshot,
    traceStore.getSnapshot,
  );
}
