import { PanelRightClose, PanelRightOpen } from "lucide-react";
import type { ConnectionStatus } from "@/lib/state/types";

// The signature instrument bar: identity on the left, live protocol
// telemetry + the inspector-panel toggle on the right.

const STATUS: Record<
  ConnectionStatus,
  { label: string; dot: string; pulse: boolean }
> = {
  connecting: { label: "connecting", dot: "bg-muted", pulse: true },
  connected: { label: "connected", dot: "bg-ok", pulse: false },
  reconnecting: { label: "reconnecting", dot: "bg-gold", pulse: true },
  closed: { label: "disconnected", dot: "bg-err", pulse: false },
};

export function InstrumentBar({
  status,
  seq,
  railOpen,
  onToggleRail,
}: {
  status: ConnectionStatus;
  seq: number;
  railOpen: boolean;
  onToggleRail: () => void;
}) {
  const s = STATUS[status];
  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-5">
      <div className="flex items-center gap-2">
        <span className="text-gold" aria-hidden>
          ◆
        </span>
        <span className="text-sm font-medium tracking-tight">Agent Console</span>
      </div>

      <div className="flex items-center gap-5 font-mono text-xs text-muted">
        <span className="flex items-center gap-2">
          <span
            className={`inline-block size-1.5 rounded-full ${s.dot} ${
              s.pulse ? "animate-status-pulse" : ""
            }`}
            aria-hidden
          />
          {s.label}
        </span>
        <span>
          seq <span className="text-text">{String(seq).padStart(3, "0")}</span>
        </span>
        <button
          type="button"
          onClick={onToggleRail}
          aria-pressed={railOpen}
          aria-label={railOpen ? "Collapse inspector panel" : "Open inspector panel"}
          title={railOpen ? "Collapse panel" : "Open panel"}
          className={`-mr-1 rounded p-1.5 transition-colors ${
            railOpen
              ? "text-gold hover:bg-gold/10"
              : "text-muted hover:bg-surface hover:text-text"
          }`}
        >
          {railOpen ? (
            <PanelRightClose size={16} aria-hidden />
          ) : (
            <PanelRightOpen size={16} aria-hidden />
          )}
        </button>
      </div>
    </header>
  );
}
