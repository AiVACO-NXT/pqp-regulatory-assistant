"use client";

import { ArrowUp, BadgeCheck, Search, UserCheck, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { askQuestion } from "@/app/actions";
import { Spinner, TopBar } from "@/components/pending";

// A short label to scan; the full question is what goes into the box.
const SUGGESTIONS: { label: string; text: string; Icon: LucideIcon }[] = [
  { label: "Batch record retention", text: "How long is batch documentation for an investigational medicinal product kept?", Icon: Search },
  { label: "Who approves a change", text: "Who must approve a change that affects certification?", Icon: UserCheck },
  { label: "Can a batch be certified", text: "Can batch BLF-26-004 be certified?", Icon: BadgeCheck },
];

// The question box. In a chat, what you type is a follow-up: it is read with the chat's earlier questions.
export function Composer({ chatId, showSuggestions, onAsk }: {
  chatId: string | null;
  showSuggestions: boolean;
  onAsk?: (question: string | null) => void; // the question being checked; null once it failed
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const router = useRouter();

  function send() {
    const question = text.trim();
    if (question.length < 3 || busy) return;
    setText("");
    setError(null);
    onAsk?.(question);
    startTransition(async () => {
      const res = await askQuestion(question, chatId);
      if (res.error !== undefined) {
        setError(res.error);
        setText(question);
        onAsk?.(null);
        return;
      }
      startTransition(() => router.push(`/c/${res.chatId}#run-${res.seq}`));
    });
  }

  const canSend = !busy && text.trim().length >= 3;

  return (
    <div className="flex flex-col gap-4">
      {busy && <TopBar />}
      <form onSubmit={(e) => { e.preventDefault(); send(); }}
        className={`rounded-2xl border border-line bg-card shadow-card motion-safe:transition-shadow focus-within:border-brand focus-within:ring-3 focus-within:ring-brand/18 ${chatId ? "p-2" : "p-3 sm:p-4"}`}>
        {error && !busy && <p role="alert" className="mb-2 rounded-lg bg-fail-bg px-3 py-2 text-sm text-fail-text">{error}</p>}
        <label htmlFor="question" className="sr-only">{chatId ? "Your follow-up" : "Your question"}</label>
        <div className="flex items-end gap-2">
          <textarea
            id="question"
            name="question"
            rows={chatId ? 1 : 3}
            maxLength={1000}
            value={text}
            disabled={busy}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
            placeholder={busy ? "Working on it…" : chatId ? "Ask a follow-up…" : "Ask about a procedure, regulation or deviation…"}
            className={`min-w-0 flex-1 resize-none bg-transparent text-base text-strong shadow-none outline-none placeholder:text-faint ${chatId
              ? "max-h-40 min-h-11 rounded-lg px-3 py-2.5"
              : "min-h-24 px-2 py-1.5 sm:text-lg sm:leading-7"
            }`}
          />
          <button type="submit" disabled={!canSend} aria-label={busy ? "Working" : "Ask"}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full action-primary">
            {busy ? <Spinner className="size-5" /> : <ArrowUp aria-hidden="true" className="size-5" />}
          </button>
        </div>
        {!chatId && <p className="px-2 pt-1 text-xs text-muted">Enter to send · Shift+Enter for a new line</p>}
      </form>
      {showSuggestions && !busy && (
        <section aria-label="Example questions">
          <ul className="flex flex-wrap gap-2">
            {SUGGESTIONS.map(({ label, text: question, Icon }) => (
              <li key={question}>
                <button type="button" title={question} onClick={() => {
                  setText(question);
                  document.getElementById("question")?.focus();
                }} className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-3.5 py-2 text-sm text-body hover:border-brand hover:bg-brand-soft hover:text-strong motion-safe:transition-colors">
                  <Icon aria-hidden="true" className="size-4 text-brand-text" />
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
