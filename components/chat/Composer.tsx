"use client";

import { ArrowUp, Square } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";

export function Composer({
  onSend,
  onStop,
  isStreaming,
  disabled,
}: {
  onSend: (content: string) => void;
  onStop: () => void;
  isStreaming: boolean;
  disabled: boolean;
}) {
  const [value, setValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  function submit() {
    if (isStreaming) return; // must stop the current response before sending
    const v = value.trim();
    if (v.length === 0) return;
    onSend(v);
    setValue("");
    const el = textareaRef.current;
    if (el) el.style.height = "auto";
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit(); // no-ops while streaming — you must stop first
    }
  }

  function autoGrow() {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }

  return (
    <div className="shrink-0 border-t border-border">
      <div className="mx-auto w-full max-w-[720px] px-5 py-4">
        <div className="flex items-end gap-2 rounded-xl border border-border bg-surface px-3 py-2 transition-colors focus-within:border-gold/50">
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              autoGrow();
            }}
            onKeyDown={handleKeyDown}
            rows={1}
            placeholder={isStreaming ? "Agent is responding…" : "Message the agent…"}
            aria-label="Message the agent"
            className="max-h-40 flex-1 resize-none bg-transparent text-sm leading-6 outline-none placeholder:text-muted"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop response"
              title="Stop response"
              className="rounded-lg border border-border p-2 text-text transition-colors hover:bg-bg"
            >
              <Square size={13} fill="currentColor" aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={disabled || value.trim().length === 0}
              aria-label="Send message"
              className="rounded-lg bg-gold p-2 text-bg transition-opacity disabled:cursor-not-allowed disabled:opacity-30"
            >
              <ArrowUp size={15} aria-hidden />
            </button>
          )}
        </div>
        <p className="mt-2 font-mono text-[11px] text-muted">
          {isStreaming
            ? "press stop to interrupt · shift + enter for newline"
            : "enter to send · shift + enter for newline"}
        </p>
      </div>
    </div>
  );
}
