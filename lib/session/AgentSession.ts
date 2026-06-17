import { type ClientMessage, type ServerMessage } from "../protocol/messages";
import { OrderingBuffer } from "../protocol/orderingBuffer";
import { AgentStore } from "../state/AgentStore";
import { TraceStore } from "../state/TraceStore";
import { summarizeServer } from "../state/trace";
import {
  WebSocketClient,
  type TransportStatus,
} from "../transport/WebSocketClient";

// ─────────────────────────────────────────────────────────────
// AgentSession — the orchestrator (the seam between Layer 1/2/3).
//
// Owns two stores (chat + trace) and every protocol obligation the
// transport refuses to know about: per-turn seq reset, PONG/TOOL_ACK
// on receipt, RESUME-first on reconnect, and stream finalization.
// ─────────────────────────────────────────────────────────────

// STREAM_END is not guaranteed: chaos can swallow it (buffered alone and
// never flushed) or a drop can truncate the script before it's generated.
// So we finalize a quiet stream after a timeout set ABOVE the worst-case
// latency spike (~8s) — a legit pause must not be mistaken for "done".
const QUIESCENCE_MS = 12_000;

// After a drop the server won't resume the script (replay ≠ re-run), so once
// the RESUME replay drains we can declare the turn interrupted much sooner
// instead of waiting out the full latency-spike-proof window.
const POST_DROP_QUIESCENCE_MS = 4_000;

// After RESUME the server replays history (including old PINGs with stale
// challenges) in an instant burst, before its heartbeat resumes ~2s later.
// Suppress PONGs briefly so we don't answer fossils and litter the /log
// with "unexpected" / "wrong_challenge" verdicts.
const REPLAY_PONG_GUARD_MS = 1_500;

export class AgentSession {
  readonly store = new AgentStore();
  readonly traceStore = new TraceStore();

  private readonly buffer = new OrderingBuffer();
  private readonly transport: WebSocketClient;

  /** Highest seq folded into the store (NOT merely received) — the DOM's
   *  high-water mark, and the value RESUME reports. */
  private highestProcessedSeq = 0;
  private readonly ackedCallIds = new Set<string>();

  private turnActive = false;
  /** Did this turn experience a drop? If so the server script is truncated
   *  (RESUME only replays history; it does not resume generation), so a
   *  quiet stream must finalize as "interrupted", not a false "complete". */
  private turnHadDrop = false;
  /** The user stopped this turn. We keep PONG/ACK alive but stop committing
   *  chat events (the protocol has no server-side cancel). */
  private turnStopped = false;
  /** Last status we acted on — collapses the repeated "reconnecting"
   *  events a backoff loop would otherwise spam into the trace. */
  private lastStatus: TransportStatus | null = null;

  private finalizeTimer: ReturnType<typeof setTimeout> | null = null;
  private suppressPong = false;
  private pongGuardTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(url: string) {
    this.transport = new WebSocketClient(url, {
      onMessage: (m) => this.handleMessage(m),
      onStatusChange: (s) => this.handleStatus(s),
      onOpen: ({ reconnected }) => this.handleOpen(reconnected),
    });
  }

  connect(): void {
    this.transport.connect();
  }

  dispose(): void {
    this.clearFinalize();
    if (this.pongGuardTimer) {
      clearTimeout(this.pongGuardTimer);
      this.pongGuardTimer = null;
    }
    this.transport.close();
  }

  sendUserMessage(content: string): void {
    const trimmed = content.trim();
    if (trimmed.length === 0) return;

    // New turn → the server resets seq to 0, so reset per-turn state here.
    this.buffer.reset();
    this.highestProcessedSeq = 0;
    this.ackedCallIds.clear();
    this.turnActive = true;
    this.turnHadDrop = false;
    this.turnStopped = false;

    this.store.startTurn(trimmed);
    this.emit({ type: "USER_MESSAGE", content: trimmed });
    this.scheduleFinalize(); // safety net even if no events ever arrive
  }

  /** User-initiated stop. Freezes the rendered message and ignores the rest
   *  of the stream. Client-side only — the server has no cancel message, so
   *  it keeps generating (visible in the Trace); the next USER_MESSAGE is
   *  what actually aborts the server script. */
  stopStreaming(): void {
    if (!this.turnActive) return;
    this.turnActive = false;
    this.turnStopped = true;
    this.clearFinalize();
    this.store.markStopped();
  }

  // ── Transport callbacks ─────────────────────────────────────

  private handleStatus(status: TransportStatus): void {
    if (status === this.lastStatus) return; // collapse repeated transitions
    this.lastStatus = status;
    if ((status === "reconnecting" || status === "closed") && this.turnActive) {
      this.turnHadDrop = true;
    }
    this.store.setStatus(status);
    this.traceStore.record({
      batch: false,
      direction: "sys",
      type: "CONN",
      summary: status,
      raw: { status },
    });
  }

  private handleOpen(reconnected: boolean): void {
    // RESUME must be the first frame on the new socket, before any queued
    // USER_MESSAGE (which would wipe the server's history).
    if (reconnected && this.turnActive) {
      this.emitNow({ type: "RESUME", last_seq: this.highestProcessedSeq });
      this.startPongGuard();
    }
  }

  private handleMessage(msg: ServerMessage): void {
    // 0) Record raw, in arrival order — the chaos-visible view.
    this.recordIn(msg);

    // 1) Out-of-band obligations, keyed on RECEIPT.
    if (msg.type === "PING") {
      // Echo verbatim (incl. the empty challenge of a corrupt PING) — but
      // NOT during the post-RESUME replay window, where PINGs are fossils.
      if (!this.suppressPong) {
        this.emit({ type: "PONG", echo: msg.challenge });
      }
    } else if (msg.type === "TOOL_CALL") {
      if (!this.ackedCallIds.has(msg.call_id)) {
        this.ackedCallIds.add(msg.call_id);
        this.emit({ type: "TOOL_ACK", call_id: msg.call_id });
      }
    }

    // After a user stop, keep the socket healthy (PONG/ACK above) but stop
    // rendering — discard the rest of this turn's events.
    if (this.turnStopped) return;

    // 2) Ordered, deduplicated commit pipeline → chat store.
    const committable = this.buffer.push(msg);
    if (committable.length === 0) return;

    for (const c of committable) {
      this.store.commit(c);
      if (c.seq > this.highestProcessedSeq) this.highestProcessedSeq = c.seq;
      if (c.type === "STREAM_END") this.turnActive = false;
    }

    // Activity resets the quiescence clock; STREAM_END stops it entirely.
    if (this.turnActive) this.scheduleFinalize();
    else this.clearFinalize();
  }

  // ── Quiescence-based finalization ───────────────────────────

  private scheduleFinalize(): void {
    this.clearFinalize();
    const ms = this.turnHadDrop ? POST_DROP_QUIESCENCE_MS : QUIESCENCE_MS;
    this.finalizeTimer = setTimeout(() => this.onQuiescence(), ms);
  }

  private clearFinalize(): void {
    if (this.finalizeTimer) {
      clearTimeout(this.finalizeTimer);
      this.finalizeTimer = null;
    }
  }

  private onQuiescence(): void {
    this.finalizeTimer = null;
    if (!this.turnActive) return;
    this.turnActive = false;
    // Truncated by a drop → interrupted; otherwise the response finished
    // and STREAM_END was merely lost → complete (cursor just stops).
    if (this.turnHadDrop) this.store.markInterrupted();
    else this.store.markComplete();
  }

  // ── PONG replay guard ───────────────────────────────────────

  private startPongGuard(): void {
    this.suppressPong = true;
    if (this.pongGuardTimer) clearTimeout(this.pongGuardTimer);
    this.pongGuardTimer = setTimeout(() => {
      this.suppressPong = false;
      this.pongGuardTimer = null;
    }, REPLAY_PONG_GUARD_MS);
  }

  // ── Trace recording ─────────────────────────────────────────

  private recordIn(msg: ServerMessage): void {
    if (msg.type === "TOKEN") {
      this.traceStore.record({
        batch: true,
        direction: "in",
        seq: msg.seq,
        streamId: msg.stream_id,
        text: msg.text,
      });
      return;
    }
    const s = summarizeServer(msg);
    this.traceStore.record({
      batch: false,
      direction: "in",
      type: s.type,
      seq: s.seq,
      callId: s.callId,
      streamId: s.streamId,
      contextId: s.contextId,
      summary: s.summary,
      raw: msg,
    });
  }

  private emit(msg: ClientMessage): void {
    this.recordOut(msg);
    this.transport.send(msg);
  }

  private emitNow(msg: ClientMessage): boolean {
    this.recordOut(msg);
    return this.transport.sendNow(msg);
  }

  private recordOut(msg: ClientMessage): void {
    switch (msg.type) {
      case "USER_MESSAGE":
        this.traceStore.record({
          batch: false,
          direction: "out",
          type: msg.type,
          summary: msg.content,
          raw: msg,
        });
        break;
      case "PONG":
        this.traceStore.record({
          batch: false,
          direction: "out",
          type: msg.type,
          summary: msg.echo === "" ? "echo (empty)" : `echo "${msg.echo}"`,
          raw: msg,
        });
        break;
      case "TOOL_ACK":
        this.traceStore.record({
          batch: false,
          direction: "out",
          type: msg.type,
          callId: msg.call_id,
          summary: msg.call_id,
          raw: msg,
        });
        break;
      case "RESUME":
        this.traceStore.record({
          batch: false,
          direction: "out",
          type: msg.type,
          summary: `last_seq ${msg.last_seq}`,
          raw: msg,
        });
        break;
    }
  }
}
