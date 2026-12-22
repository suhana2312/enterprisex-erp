'use client';

import React, { useRef, useState } from 'react';
import { apiFetch } from '../lib/api';

interface Citation {
  source_ref?: string;
  sourceRef?: string;
  access_scope?: string;
  score?: number;
}

interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  citations?: Citation[];
  mode?: string;
  feedback?: 'up' | 'down';
  suggestions?: string[];
}

const DEFAULT_SUGGESTIONS = [
  'Summarize purchase orders',
  'Show invoices and payments',
  'What is the overall ERP status?',
];

function nextSuggestionsFor(queryText: string): string[] {
  const q = queryText.toLowerCase();
  if (q.includes('purchase') || q.includes('po')) {
    return ['Show invoices and payments', 'What is the overall ERP status?'];
  }
  if (q.includes('invoice') || q.includes('pay')) {
    return ['Summarize purchase orders', 'What is the overall ERP status?'];
  }
  return ['Summarize purchase orders', 'Show invoices and payments'];
}

export function AiAssistantPanel({ token, enabled = true }: { token?: string; enabled?: boolean }) {
  const [query, setQuery] = useState('');
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  if (!enabled) {
    return (
      <aside className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
        AI Assistant is disabled. All core ERP modules remain fully operational.
      </aside>
    );
  }

  async function sendQuery(textToSend: string) {
    if (!textToSend.trim() || !token || loading) return;
    setError(null);
    const userMsg: AiMessage = { id: `u-${Date.now()}`, role: 'user', text: textToSend };
    setMessages((prev) => [...prev, userMsg]);
    setQuery('');
    setLoading(true);

    abortRef.current = new AbortController();
    try {
      const data = await apiFetch<{
        answer: string;
        citations?: Citation[];
        mode?: string;
      }>('/ai/assistant', token, {
        method: 'POST',
        body: JSON.stringify({ query: textToSend }),
        signal: abortRef.current.signal,
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.answer,
          citations: data.citations ?? [],
          mode: data.mode,
          suggestions: nextSuggestionsFor(textToSend),
        },
      ]);
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        setError('Request cancelled by user.');
      } else {
        setError((err as Error).message || 'AI Assistant unavailable; core ERP remains usable.');
      }
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    sendQuery(query);
  }

  function handleCancel() {
    abortRef.current?.abort();
  }

  function recordFeedback(id: string, vote: 'up' | 'down') {
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, feedback: vote } : m)));
  }

  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
  const activeSuggestions = lastAssistant?.suggestions ?? DEFAULT_SUGGESTIONS;

  return (
    <aside aria-label="EnterpriseX AI Assistant" className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between border-b pb-2">
        <h2 className="text-sm font-semibold text-slate-900">EnterpriseX AI Assistant</h2>
        <span className="rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-700">Grounded &amp; RBAC-Scoped</span>
      </div>

      <div className="flex max-h-72 flex-col gap-2 overflow-y-auto text-sm">
        {messages.length === 0 && (
          <p className="text-xs text-slate-500">Ask about POs, invoices, stock valuation, or approvals. Answers cite authorized records.</p>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`rounded-lg p-2.5 ${m.role === 'user' ? 'bg-slate-100 text-slate-900' : 'bg-blue-50 text-slate-800'}`}>
            <p>{m.text}</p>
            {m.citations && m.citations.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {m.citations.map((c, i) => (
                  <span key={i} className="rounded bg-white px-1.5 py-0.5 text-[11px] font-medium text-blue-800 border border-blue-200">
                    Source: {c.source_ref ?? c.sourceRef}
                  </span>
                ))}
              </div>
            )}
            {m.role === 'assistant' && (
              <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-500">
                <button type="button" onClick={() => recordFeedback(m.id, 'up')} className="hover:text-emerald-700">
                  Helpful {m.feedback === 'up' ? '✓' : ''}
                </button>
                <button type="button" onClick={() => recordFeedback(m.id, 'down')} className="hover:text-rose-700">
                  Needs Correction {m.feedback === 'down' ? '✓' : ''}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-medium text-slate-500">Suggested questions:</span>
        <div className="flex flex-wrap gap-1.5">
          {activeSuggestions.map((s) => (
            <button
              key={s}
              type="button"
              disabled={!token || loading}
              onClick={() => sendQuery(s)}
              className="rounded-full border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {error && <p role="alert" className="rounded bg-amber-50 p-2 text-xs text-amber-800">{error}</p>}

      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ask ERP Assistant..."
          disabled={!token || loading}
          className="flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
        />
        {loading ? (
          <button type="button" onClick={handleCancel} className="rounded-md bg-rose-600 px-3 py-1.5 text-xs font-medium text-white">
            Cancel
          </button>
        ) : (
          <button type="submit" disabled={!token} className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
            Ask
          </button>
        )}
      </form>
    </aside>
  );
}
