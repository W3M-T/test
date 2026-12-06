'use client';
import { useActionState, useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { useRouter } from 'next/navigation';
import {
  moveAction,
  removeTopicAction,
  retrySummaryAction,
  selectAction,
  withdrawTopicAction,
  type ActionState,
} from '@/app/actions';
import { ChevronDown, ChevronUp, Copy } from './icons';

/** Keeps every screen in step during the meeting: re-renders from the server every 10 seconds. */
export function AutoRefresh({ ms = 10_000 }: { ms?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, ms);
    const onVisible = () => document.visibilityState === 'visible' && router.refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [ms, router]);
  return null;
}

export function SubmitButton({
  children,
  className,
  style,
  pendingText,
  disabled,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} style={style} disabled={pending || disabled} aria-busy={pending || undefined} {...rest}>
      {pending && pendingText ? pendingText : children}
    </button>
  );
}

function Err({ state }: { state: ActionState | undefined }) {
  if (!state?.error) return null;
  return (
    <p role="alert" className="err-inline">
      {state.error}
    </p>
  );
}

export function SelectButton({
  weekId,
  topicId,
  position,
  full,
}: {
  weekId: number;
  topicId: number;
  position: number | null;
  full: boolean;
}) {
  const [state, action] = useActionState(selectAction, {});
  const selected = position !== null;
  const blocked = !selected && full;
  const style: React.CSSProperties = selected
    ? {}
    : blocked
      ? { background: 'rgba(255,255,255,.04)', border: '1px solid rgba(255,255,255,.08)', color: 'rgba(255,255,255,.5)', opacity: 1 }
      : {};
  return (
    <form action={action} style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 'auto' }}>
      <input type="hidden" name="weekId" value={weekId} />
      <input type="hidden" name="topicId" value={topicId} />
      <input type="hidden" name="intent" value={selected ? 'deselect' : 'select'} />
      <SubmitButton
        className={`btn bw selbtn ${selected ? 'bp' : blocked ? '' : 'bg'}`}
        style={style}
        disabled={blocked}
        aria-pressed={selected}
        title={selected ? 'Click to deselect' : undefined}
      >
        {selected ? `Selected · ${position}` : blocked ? 'Five already selected' : 'Select'}
      </SubmitButton>
      <Err state={state} />
    </form>
  );
}

export function MoveButtons({ weekId, topicId, first, last }: { weekId: number; topicId: number; first: boolean; last: boolean }) {
  const [state, action] = useActionState(moveAction, {});
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
      <form action={action} style={{ display: 'flex', gap: 8 }}>
        <input type="hidden" name="weekId" value={weekId} />
        <input type="hidden" name="topicId" value={topicId} />
        <SubmitButton className="rb" name="direction" value="up" disabled={first} aria-label="Move up">
          <ChevronUp />
        </SubmitButton>
        <SubmitButton className="rb" name="direction" value="down" disabled={last} aria-label="Move down">
          <ChevronDown size={18} />
        </SubmitButton>
      </form>
      <Err state={state} />
    </div>
  );
}

export function WithdrawButton({ topicId }: { topicId: number }) {
  const [state, action] = useActionState(withdrawTopicAction, {});
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button type="button" className="btn bz sm" onClick={() => setConfirming(true)}>
        Withdraw
      </button>
    );
  }
  return (
    <form action={action} style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      <input type="hidden" name="topicId" value={topicId} />
      <SubmitButton className="btn bz sm" pendingText="Withdrawing…">
        Confirm withdraw
      </SubmitButton>
      <button type="button" className="btn bq sm" onClick={() => setConfirming(false)}>
        Keep
      </button>
      <Err state={state} />
    </form>
  );
}

export function RetryButton({ topicId }: { topicId: number }) {
  const [state, action] = useActionState(retrySummaryAction, {});
  return (
    <form action={action} style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
      <input type="hidden" name="topicId" value={topicId} />
      <SubmitButton className="btn bg sm" pendingText="Retrying…">
        Retry
      </SubmitButton>
      <Err state={state} />
    </form>
  );
}

export function RemoveTopic({ topicId, title }: { topicId: number; title: string }) {
  const [state, action] = useActionState(removeTopicAction, {});
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" className="btn bz sm" onClick={() => setOpen(true)} aria-label={`Remove “${title}”`}>
        Remove
      </button>
    );
  }
  return (
    <form action={action} className="row-form" style={{ marginTop: 0, width: '100%' }}>
      <div className="fld">
        <label htmlFor={`reason-${topicId}`}>
          Reason <span className="t3" style={{ fontWeight: 500 }}>(optional, shown in the activity log)</span>
        </label>
        <input id={`reason-${topicId}`} name="reason" className="in" maxLength={200} autoComplete="off" />
      </div>
      <input type="hidden" name="topicId" value={topicId} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <SubmitButton className="btn bz sm" style={{ border: '1px solid rgba(255,138,140,.4)' }} pendingText="Removing…">
          Remove topic
        </SubmitButton>
        <button type="button" className="btn bq sm" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      <Err state={state} />
    </form>
  );
}

export function CopyButton({ text, label, className, style }: { text: string; label: string; className?: string; style?: React.CSSProperties }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return (
    <button
      type="button"
      className={className}
      style={style}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          const ta = document.createElement('textarea');
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        setCopied(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 2000);
      }}
    >
      <Copy />
      <span aria-live="polite">{copied ? 'Copied' : label}</span>
    </button>
  );
}
