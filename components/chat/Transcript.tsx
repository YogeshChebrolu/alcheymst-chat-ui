"use client";

import { useLayoutEffect, useRef } from "react";
import type { ChatMessage } from "@/lib/state/types";
import { AssistantMessage } from "./AssistantMessage";
import { UserBubble } from "./UserBubble";

export function Transcript({
  messages,
  onRetry,
}: {
  messages: ChatMessage[];
  onRetry: (prompt: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  // Stick to the bottom only when the user is already there, so we
  // never yank the viewport while they're scrolled up reading.
  const atBottomRef = useRef(true);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    atBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && atBottomRef.current) el.scrollTop = el.scrollHeight;
  });

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto"
    >
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6 px-5 py-8">
        {messages.length === 0 ? (
          <EmptyState />
        ) : (
          messages.map((m) =>
            m.role === "user" ? (
              <UserBubble key={m.id} text={m.text} />
            ) : (
              <AssistantMessage key={m.id} message={m} onRetry={onRetry} />
            ),
          )
        )}
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="mt-[18vh] flex flex-col items-center gap-3 text-center">
      <span className="text-2xl text-gold" aria-hidden>
        ◆
      </span>
      <p className="text-sm text-text">Ask the agent something.</p>
      <p className="max-w-sm font-mono text-xs leading-5 text-muted">
        try{" "}
        <span className="text-text">summarize the Q3 report</span> ·{" "}
        <span className="text-text">analyze the correlation</span> ·{" "}
        <span className="text-text">look up the SLA docs</span>
      </p>
    </div>
  );
}
