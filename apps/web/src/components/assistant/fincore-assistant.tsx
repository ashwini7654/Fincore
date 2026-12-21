"use client";

import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  MessageSquareText,
  Send,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import React, { useEffect, useRef, useState } from "react";
import { mockFinCoreAssistantProvider } from "@/lib/ai-provider";
import { toSafeErrorMessage } from "@/lib/errors";
import { useFinCore } from "@/lib/fincore-context";
import { assistantCorrectionSchema, assistantPromptSchema } from "@/lib/schemas";
import type { AssistantMessage } from "@/lib/types";

const QUICK_PROMPTS = [
  "Summarize my simulated balances",
  "Show pending, failed, or reversed transactions",
  "What is the status of my disputes?",
  "Summarize open risk alerts and reconciliation",
];

export function FinCoreAssistant() {
  const {
    aiEnabled,
    setAiEnabled,
    aiUnavailableSimulated,
    setAiUnavailableSimulated,
    assistantOpen,
    setAssistantOpen,
    assistantMessages,
    setAssistantMessages,
    recordAssistantFeedback,
    clearAssistantHistory,
    snapshot,
  } = useFinCore();

  const [prompt, setPrompt] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [correctionTargetId, setCorrectionTargetId] = useState<string | null>(null);
  const [correctionText, setCorrectionText] = useState("");
  const [correctionError, setCorrectionError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!assistantOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAssistantOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [assistantOpen, setAssistantOpen]);

  useEffect(() => {
    if (assistantOpen && aiEnabled) {
      inputRef.current?.focus();
    }
  }, [assistantOpen, aiEnabled]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!assistantOpen) return null;

  const stopStreaming = () => {
    abortRef.current?.abort();
  };

  const sendPrompt = async (rawPrompt: string) => {
    if (!aiEnabled || isStreaming) return;
    setFormError(null);

    const parsed = assistantPromptSchema.safeParse({ prompt: rawPrompt });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Enter a valid question.");
      return;
    }

    const userMsg: AssistantMessage = {
      id: `msg_u_${Date.now()}`,
      role: "user",
      content: parsed.data.prompt,
      createdAt: new Date().toISOString(),
      status: "complete",
    };

    const assistantId = `msg_a_${Date.now() + 1}`;
    const placeholderMsg: AssistantMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      createdAt: new Date().toISOString(),
      status: "streaming",
      providerName: mockFinCoreAssistantProvider.name,
    };

    setPrompt("");
    setAssistantMessages((prev) => [...prev, userMsg, placeholderMsg]);
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const stream = mockFinCoreAssistantProvider.streamResponse({
        prompt: parsed.data.prompt,
        snapshot,
        signal: controller.signal,
        simulateUnavailable: aiUnavailableSimulated,
      });

      for await (const chunk of stream) {
        setAssistantMessages((prev) =>
          prev.map((m) => {
            if (m.id !== assistantId) return m;
            return {
              ...m,
              content: m.content + chunk.textDelta,
              status: chunk.done ? "complete" : "streaming",
              sources: chunk.sources ?? m.sources,
              dataExplanation: chunk.dataExplanation ?? m.dataExplanation,
              providerName: chunk.providerName ?? m.providerName,
            };
          })
        );
      }
    } catch (error) {
      const isAbort = error instanceof Error && error.name === "AbortError";
      const safeMessage = toSafeErrorMessage(
        error,
        "The AI assistant is temporarily unavailable. Your core FinCore dashboard continues to work normally."
      );
      setAssistantMessages((prev) =>
        prev.map((m) => {
          if (m.id !== assistantId) return m;
          return {
            ...m,
            status: isAbort ? "cancelled" : "error",
            errorMessage: isAbort ? undefined : safeMessage,
            content: isAbort
              ? m.content || "Response generation was cancelled."
              : m.content,
          };
        })
      );
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void sendPrompt(prompt);
  };

  const handleCorrectionSubmit = (messageId: string, event: React.FormEvent) => {
    event.preventDefault();
    setCorrectionError(null);
    const parsed = assistantCorrectionSchema.safeParse({
      correctionNote: correctionText,
    });
    if (!parsed.success) {
      setCorrectionError(parsed.error.issues[0]?.message ?? "Enter a correction.");
      return;
    }
    recordAssistantFeedback(messageId, {
      rating: "needs_correction",
      correctionNote: parsed.data.correctionNote,
      submittedAt: new Date().toISOString(),
    });
    setCorrectionTargetId(null);
    setCorrectionText("");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) setAssistantOpen(false);
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="FinCore Assistant"
        className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-600" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">
                FinCore Assistant
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Grounded in synthetic session records &middot;{" "}
              {mockFinCoreAssistantProvider.name}
            </p>
          </div>
          <div className="flex items-center gap-1">
            {assistantMessages.length > 0 ? (
              <button
                type="button"
                onClick={clearAssistantHistory}
                aria-label="Clear conversation history"
                title="Clear conversation history"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setAssistantOpen(false)}
              aria-label="Close FinCore Assistant"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* AI controls bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-5 py-2.5 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
            <input
              type="checkbox"
              checked={aiEnabled}
              onChange={(e) => setAiEnabled(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            AI enabled
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
            <input
              type="checkbox"
              checked={aiUnavailableSimulated}
              onChange={(e) => setAiUnavailableSimulated(e.target.checked)}
              className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
            />
            Simulate provider outage
          </label>
        </div>

        {/* Messages area */}
        <div
          className="flex-1 space-y-4 overflow-y-auto px-5 py-4"
          aria-live="polite"
        >
          {!aiEnabled ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              <p className="font-semibold text-slate-900">
                AI Assistant is disabled
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                All core FinCore banking workflows (balances, beneficiaries,
                transfers, transactions, disputes, statements, and operations)
                remain fully usable without the AI assistant.
              </p>
            </div>
          ) : assistantMessages.length === 0 ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-4 text-xs text-indigo-950">
                <div className="flex items-center gap-2 font-semibold">
                  <MessageSquareText className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                  Ask about your simulated data
                </div>
                <p className="mt-1 leading-relaxed text-indigo-900/80">
                  Answers include source references explaining which synthetic
                  records were used. Role boundaries are respected (current role:{" "}
                  <strong className="font-semibold">{snapshot.role}</strong>).
                </p>
              </div>
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500">
                  Suggested prompts
                </p>
                {QUICK_PROMPTS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => void sendPrompt(item)}
                    className="block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-xs font-medium text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            assistantMessages.map((msg) => (
              <div
                key={msg.id}
                className={
                  msg.role === "user"
                    ? "ml-8 rounded-2xl rounded-tr-sm bg-indigo-600 px-3.5 py-2.5 text-sm text-white"
                    : "mr-4 rounded-2xl rounded-tl-sm border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-800"
                }
              >
                <p className="whitespace-pre-wrap leading-relaxed">
                  {msg.content ||
                    (msg.status === "streaming" ? "Thinking..." : "")}
                </p>

                {msg.status === "streaming" ? (
                  <p className="mt-1.5 text-[11px] font-medium text-indigo-600">
                    Streaming response...
                  </p>
                ) : null}

                {msg.status === "cancelled" ? (
                  <p className="mt-1.5 text-[11px] font-medium text-amber-700">
                    Cancelled by user.
                  </p>
                ) : null}

                {msg.status === "error" && msg.errorMessage ? (
                  <div
                    role="alert"
                    className="mt-2 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-900"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden="true" />
                    <span>{msg.errorMessage}</span>
                  </div>
                ) : null}

                {msg.role === "assistant" && msg.status === "complete" ? (
                  <div className="mt-3 space-y-2.5 border-t border-slate-200 pt-2.5">
                    {msg.dataExplanation ? (
                      <p className="text-[11px] text-slate-600">
                        <span className="font-semibold text-slate-700">
                          Data used:
                        </span>{" "}
                        {msg.dataExplanation}
                      </p>
                    ) : null}

                    {msg.sources && msg.sources.length > 0 ? (
                      <div className="space-y-1">
                        <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          <BookOpen className="h-3 w-3" aria-hidden="true" />
                          Source references
                        </p>
                        <ul className="space-y-1">
                          {msg.sources.map((src) => (
                            <li key={src.id}>
                              <Link
                                href={src.href}
                                onClick={() => setAssistantOpen(false)}
                                className="block rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] hover:border-indigo-300"
                              >
                                <span className="font-medium text-indigo-700">
                                  {src.label}
                                </span>
                                <span className="block text-slate-500">
                                  {src.detail}
                                </span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {/* Feedback & correction controls */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          recordAssistantFeedback(msg.id, {
                            rating: "helpful",
                            submittedAt: new Date().toISOString(),
                          })
                        }
                        aria-label={`Mark response helpful`}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                          msg.feedback?.rating === "helpful"
                            ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                        Helpful
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCorrectionTargetId(msg.id);
                          setCorrectionText(msg.feedback?.correctionNote ?? "");
                          setCorrectionError(null);
                        }}
                        aria-label={`Suggest correction`}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                          msg.feedback?.rating === "needs_correction"
                            ? "border-amber-300 bg-amber-50 text-amber-900"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        <ThumbsDown className="h-3 w-3" aria-hidden="true" />
                        Needs correction
                      </button>
                      {msg.feedback ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Feedback saved
                        </span>
                      ) : null}
                    </div>

                    {msg.feedback?.correctionNote &&
                    correctionTargetId !== msg.id ? (
                      <p className="rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-900">
                        Your correction: {msg.feedback.correctionNote}
                      </p>
                    ) : null}

                    {correctionTargetId === msg.id ? (
                      <form
                        onSubmit={(e) => handleCorrectionSubmit(msg.id, e)}
                        className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5"
                      >
                        <label
                          htmlFor={`corr_${msg.id}`}
                          className="block text-[11px] font-medium text-amber-950"
                        >
                          Provide a correction
                        </label>
                        <textarea
                          id={`corr_${msg.id}`}
                          rows={2}
                          value={correctionText}
                          onChange={(e) => setCorrectionText(e.target.value)}
                          placeholder="What should be corrected in this answer?"
                          className="w-full rounded-md border border-amber-300 bg-white px-2 py-1 text-xs focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        />
                        {correctionError ? (
                          <p className="text-[11px] text-rose-700" role="alert">
                            {correctionError}
                          </p>
                        ) : null}
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            className="rounded-md bg-amber-800 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-amber-900"
                          >
                            Save correction
                          </button>
                          <button
                            type="button"
                            onClick={() => setCorrectionTargetId(null)}
                            className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>

        {/* Input composer */}
        <form
          onSubmit={handleSubmit}
          className="border-t border-slate-200 bg-white p-4"
        >
          <label htmlFor="assistant-prompt" className="sr-only">
            Ask FinCore Assistant
          </label>
          <div className="flex gap-2">
            <textarea
              ref={inputRef}
              id="assistant-prompt"
              rows={2}
              disabled={!aiEnabled || isStreaming}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendPrompt(prompt);
                }
              }}
              placeholder={
                aiEnabled
                  ? "Ask about simulated balances, disputes, or transactions..."
                  : "Enable AI Assistant above to send a prompt"
              }
              aria-invalid={Boolean(formError)}
              className="flex-1 resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:bg-slate-100"
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={stopStreaming}
                aria-label="Stop generating"
                className="inline-flex h-10 shrink-0 items-center gap-1 self-end rounded-lg bg-rose-600 px-3 text-xs font-medium text-white hover:bg-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!aiEnabled}
                aria-label="Send prompt"
                className="inline-flex h-10 shrink-0 items-center gap-1 self-end rounded-lg bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Send
              </button>
            )}
          </div>
          {formError ? (
            <p className="mt-1.5 text-xs text-rose-700" role="alert">
              {formError}
            </p>
          ) : (
            <p className="mt-1.5 text-[11px] text-slate-500">
              AI responses are informational decision support only, not financial
              advice.
            </p>
          )}
        </form>
      </aside>
    </div>
  );
}

