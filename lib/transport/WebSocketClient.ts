import {
  isServerMessage,
  type ClientMessage,
  type ServerMessage,
} from "../protocol/messages";

// ─────────────────────────────────────────────────────────────
// WebSocketClient — Layer 1 (transport).
//
// A dumb pipe with a lifecycle. It owns the socket and the
// reconnection schedule; it does NOT understand seq, RESUME, or
// any protocol meaning. It emits raw parsed messages and status
// changes upward, and exposes send primitives downward.
// ─────────────────────────────────────────────────────────────

export type TransportStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "closed";

export interface WebSocketClientHandlers {
  onMessage: (msg: ServerMessage) => void;
  onStatusChange: (status: TransportStatus) => void;
  /** Fired on every (re)open. `reconnected` lets the protocol layer
   *  decide whether to send RESUME — transport stays meaning-free. */
  onOpen: (info: { reconnected: boolean }) => void;
}

// Exponential backoff: 500ms → 1s → 2s → 4s → 8s, capped at 10s.
const BACKOFF_SCHEDULE_MS = [500, 1000, 2000, 4000, 8000, 10000] as const;

export class WebSocketClient {
  private readonly url: string;
  private readonly handlers: WebSocketClientHandlers;

  private ws: WebSocket | null = null;
  private attempt = 0;
  private hasConnectedOnce = false;
  private intentionalClose = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  // Outbound messages attempted while the socket was down. Flushed
  // AFTER onOpen, so the protocol layer's RESUME goes first.
  private readonly outbox: ClientMessage[] = [];

  constructor(url: string, handlers: WebSocketClientHandlers) {
    this.url = url;
    this.handlers = handlers;
  }

  connect(): void {
    this.intentionalClose = false;
    this.open();
  }

  private open(): void {
    this.handlers.onStatusChange(
      this.hasConnectedOnce ? "reconnecting" : "connecting",
    );

    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      const reconnected = this.hasConnectedOnce;
      this.hasConnectedOnce = true;
      this.attempt = 0;
      this.handlers.onStatusChange("connected");
      this.handlers.onOpen({ reconnected });
      this.flushOutbox();
    };

    ws.onmessage = (event: MessageEvent) => {
      if (typeof event.data !== "string") return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        return; // malformed frame — ignore, never crash
      }
      if (!isServerMessage(parsed)) return;
      this.handlers.onMessage(parsed);
    };

    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      if (this.intentionalClose) {
        this.handlers.onStatusChange("closed");
        return;
      }
      // No close frame on a chaos drop — treat any unexpected close
      // as a reconnect trigger.
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // An error is always followed by a close; let onclose drive
      // reconnection. Force-close to be safe.
      try {
        ws.close();
      } catch {
        /* noop */
      }
    };
  }

  private scheduleReconnect(): void {
    this.handlers.onStatusChange("reconnecting");
    const delay =
      BACKOFF_SCHEDULE_MS[Math.min(this.attempt, BACKOFF_SCHEDULE_MS.length - 1)];
    this.attempt += 1;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.open(), delay);
  }

  /** Send if open; otherwise queue until the next open. */
  send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else {
      this.outbox.push(msg);
    }
  }

  /** Send only if open right now, bypassing the queue. Used for
   *  RESUME, which must be the FIRST frame on a reconnected socket. */
  sendNow(msg: ClientMessage): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }

  private flushOutbox(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    while (this.outbox.length > 0) {
      const msg = this.outbox.shift();
      if (msg) this.ws.send(JSON.stringify(msg));
    }
  }

  close(): void {
    this.intentionalClose = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, "client closing");
      } catch {
        /* noop */
      }
      this.ws = null;
    }
  }
}
