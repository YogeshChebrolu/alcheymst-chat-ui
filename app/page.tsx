import { AgentConsole } from "@/components/AgentConsole";
import { SessionProvider } from "@/lib/session/SessionProvider";

export default function Home() {
  return (
    <SessionProvider>
      <AgentConsole />
    </SessionProvider>
  );
}
