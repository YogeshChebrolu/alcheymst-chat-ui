import { RotateCcw } from "lucide-react";
import { memo } from "react";
import type { AssistantMessage as AssistantMessageType } from "@/lib/state/types";
import { StreamingCursor } from "./StreamingCursor";
import { ToolCard } from "./ToolCard";

// Memoized: thanks to structural sharing in the reducer, only the
// actively streaming message gets a new reference per token, so only
// it re-renders. Prior messages are skipped.
export const AssistantMessage = memo(function AssistantMessage({
  message,
  onRetry,
}: {
  message: AssistantMessageType;
  onRetry: (prompt: string) => void;
}) {
  const { segments, phase } = message;
  const last = segments[segments.length - 1];
  const cursorAfterText = last?.kind === "text" && phase !== "complete" && phase !== "stopped";
  const cursorAsBlock =
    (segments.length === 0 || last?.kind === "tool") && phase !== "complete" && phase !== "stopped";

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-1.5 font-mono text-xs text-muted">
        <span className="text-gold" aria-hidden>
          ▎
        </span>
        agent
      </div>

      <div className="text-[15px] leading-7 text-text">
        {segments.map((seg, i) =>
          seg.kind === "text" ? (
            <span key={i} className="whitespace-pre-wrap">
              {seg.text}
              {i === segments.length - 1 && cursorAfterText && (
                <StreamingCursor phase={phase} />
              )}
            </span>
          ) : (
            <ToolCard key={seg.callId} segment={seg} />
          ),
        )}
        {cursorAsBlock && (
          <div className="mt-1">
            <StreamingCursor phase={phase} />
          </div>
        )}
      </div>

      {(phase === "interrupted" || phase === "stopped") && (
        <div className="flex items-center gap-3">
          <p
            className={`font-mono text-xs ${
              phase === "interrupted" ? "text-err/80" : "text-muted"
            }`}
          >
            {phase === "interrupted"
              ? "response interrupted — the connection dropped before it finished."
              : "stopped"}
          </p>
          <button
            type="button"
            onClick={() => onRetry(message.prompt)}
            className="flex shrink-0 items-center gap-1 rounded border border-border px-2 py-0.5 font-mono text-[11px] text-muted transition-colors hover:border-gold/40 hover:text-gold"
          >
            <RotateCcw size={11} aria-hidden />
            retry
          </button>
        </div>
      )}
    </div>
  );
});
