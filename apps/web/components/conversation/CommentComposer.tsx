'use client';
/** The bottom of the Comments tab: a growing text box, a counter near the limit, Send. */
import { COMMENT_MAX } from '@poddn/core';
import { useEffect, useRef } from 'react';
import { MicIcon, SendIcon } from '@/components/Icons';
import { commentCounter } from '@/lib/conversation';

export function CommentComposer({ value, onChange, onSend, sending, onVoice, note, autoFocus }: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  sending: boolean;
  /** The small mic: switch to the Voice tab. */
  onVoice: () => void;
  /** A line under the box (e.g. "Comments show your @username" on your own anonymous pod). */
  note?: string | null;
  autoFocus?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const counter = commentCounter(value.length);
  const empty = !value.trim();

  // 1 to 4 lines, then it scrolls.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 4 * 22 + 22)}px`;
  }, [value]);

  return (
    <form className="convo-dock composer" onSubmit={(e) => { e.preventDefault(); if (!empty && !sending) onSend(); }}>
      <div className="convo-dock-row">
        <button type="button" className="icon-btn convo-mini-mic" onClick={onVoice} aria-label="Reply with your voice instead">
          <MicIcon size={18} />
        </button>
        <label htmlFor="convo-comment" className="sr-only">Add a comment</label>
        <textarea
          id="convo-comment"
          ref={ref}
          className="input convo-input"
          rows={1}
          maxLength={COMMENT_MAX}
          value={value}
          placeholder="Add a comment"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends on a keyboard; Shift+Enter is a new line. Phones use the Send button.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(hover: hover)').matches) {
              e.preventDefault();
              if (!empty && !sending) onSend();
            }
          }}
          {...(autoFocus ? { 'data-autofocus': true } : {})}
        />
        <button type="submit" className="convo-send" disabled={empty || sending} aria-label="Send comment">
          <SendIcon size={18} />
        </button>
      </div>
      {(counter || note) && (
        <div className="convo-dock-foot">
          {note && <span className="faint">{note}</span>}
          {counter && <span className={`convo-counter${counter.warn ? ' warn' : ''}`} aria-live="polite">{counter.text}</span>}
        </div>
      )}
    </form>
  );
}
