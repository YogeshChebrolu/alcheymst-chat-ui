// The agent-server WebSocket endpoint. Defaults to the local Docker/npm
// server so the app runs with zero configuration; override via env if needed.
export const AGENT_WS_URL: string =
  process.env.NEXT_PUBLIC_AGENT_WS_URL ?? "ws://localhost:4747/ws";
