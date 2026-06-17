import type { StreamPhase } from "@/lib/state/types";

// The signature element: a cursor that reads out the protocol state
// machine. Steady gold block while streaming, a hollow pulsing block
// while paused on a tool call, a dim static block when interrupted.
export function StreamingCursor({ phase }: { phase: StreamPhase }) {
  if (phase === "complete" || phase === "stopped") return null;

  const base =
    "ml-[2px] inline-block h-[1.05em] w-[0.5em] translate-y-[0.15em] align-baseline";

  if (phase === "tool_call_pending") {
    return (
      <span
        className={`${base} animate-cursor-pulse border border-gold`}
        aria-hidden
      />
    );
  }
  if (phase === "interrupted") {
    return <span className={`${base} bg-muted/50`} aria-hidden />;
  }
  return (
    <span className={`${base} animate-cursor-blink bg-gold`} aria-hidden />
  );
}
