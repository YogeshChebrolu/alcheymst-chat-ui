"use client";

import { useState } from "react";
import { useChatState, useSession } from "@/lib/session/SessionProvider";
import { HighlightProvider } from "@/lib/ui/highlight";
import { Composer } from "./chat/Composer";
import { Transcript } from "./chat/Transcript";
import { InstrumentBar } from "./layout/InstrumentBar";
import { RightRail, type RailTab } from "./layout/RightRail";

export function AgentConsole() {
  const state = useChatState();
  const session = useSession();
  const [railOpen, setRailOpen] = useState(true);
  const [railTab, setRailTab] = useState<RailTab>("trace");

  const last = state.messages[state.messages.length - 1];
  const isStreaming =
    last !== undefined &&
    last.role === "assistant" &&
    (last.phase === "streaming" || last.phase === "tool_call_pending");

  return (
    <HighlightProvider>
      <div className="flex h-dvh flex-col">
        <InstrumentBar
          status={state.status}
          seq={state.currentSeq}
          railOpen={railOpen}
          onToggleRail={() => setRailOpen((v) => !v)}
        />

        {state.status === "reconnecting" && (
          <div className="shrink-0 border-b border-gold/30 bg-gold/10 px-5 py-1.5 text-center font-mono text-xs text-gold">
            <span
              className="mr-2 inline-block size-1.5 animate-status-pulse rounded-full bg-gold align-middle"
              aria-hidden
            />
            reconnecting…
          </div>
        )}

        {state.lastError !== null && (
          <div className="shrink-0 border-b border-err/30 bg-err/10 px-5 py-1.5 text-center font-mono text-xs text-err">
            {state.lastError}
          </div>
        )}

        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <Transcript
              messages={state.messages}
              onRetry={(prompt) => session.sendUserMessage(prompt)}
            />
            <Composer
              onSend={(c) => session.sendUserMessage(c)}
              onStop={() => session.stopStreaming()}
              isStreaming={isStreaming}
              disabled={state.status === "closed"}
            />
          </div>
          {railOpen && <RightRail tab={railTab} onTab={setRailTab} />}
        </div>
      </div>
    </HighlightProvider>
  );
}
