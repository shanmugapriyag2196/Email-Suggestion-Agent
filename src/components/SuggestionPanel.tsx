'use client';

import { useState } from 'react';
import type { Suggestion } from '@/lib/types';

type Props = {
  suggestion: Suggestion | null;
  handled: boolean;
  onToggleHandled: () => void;
};

export function SuggestionPanel({ suggestion, handled, onToggleHandled }: Props) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!suggestion) return;
    try {
      await navigator.clipboard.writeText(suggestion.suggestedReply);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <aside className="card suggestion" aria-label="Suggested answer">
      <h3>Suggested answer</h3>
      {!suggestion && (
        <p className="muted">The suggestion will appear after the next scheduled check.</p>
      )}
      {suggestion && (
        <>
          <div className="chips">
            <span className={`badge ${suggestion.priority.toLowerCase()}`}>{suggestion.priority} priority</span>
            <span className={`chip ${suggestion.replyNeeded ? 'yes' : 'no'}`}>
              {suggestion.replyNeeded ? 'Reply needed' : 'No reply needed'}
            </span>
          </div>
          <h4>Summary</h4>
          <p>{suggestion.summary}</p>
          <h4>Suggested reply</h4>
          <div className="reply">{suggestion.suggestedReply}</div>
          {suggestion.keyPoints.length > 0 && (
            <>
              <h4>Key points</h4>
              <ul>{suggestion.keyPoints.map((k, i) => <li key={i}>{k}</li>)}</ul>
            </>
          )}
          {suggestion.risks.length > 0 && (
            <>
              <h4>Check before replying</h4>
              <ul>{suggestion.risks.map((r, i) => <li key={i}>{r}</li>)}</ul>
            </>
          )}
          <div className="actions">
            <button type="button" className="primary" onClick={copy}>{copied ? 'Copied' : 'Copy reply'}</button>
            <button type="button" onClick={onToggleHandled}>{handled ? 'Mark not handled' : 'Mark handled'}</button>
          </div>
          <p className="muted small">Suggestions are drafts for you to review. Nothing is sent from this tool.</p>
        </>
      )}
      {!suggestion && (
        <div className="actions">
          <button type="button" onClick={onToggleHandled}>{handled ? 'Mark not handled' : 'Mark handled'}</button>
        </div>
      )}
    </aside>
  );
}
