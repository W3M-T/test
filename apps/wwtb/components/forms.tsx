'use client';
import { useActionState, useEffect, useState } from 'react';
import Link from 'next/link';
import { createTopicAction, signInAction, updateTopicAction, type SignInState, type TopicFormState } from '@/app/actions';
import { SubmitButton } from './client';

const TITLE_MAX = 120;
const DESCRIPTION_MAX = 500;

export function SignInForm() {
  const [state, action] = useActionState<SignInState, FormData>(signInAction, {});
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  // A refused try keeps the email; the code field is cleared.
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state.email !== undefined) {
      setEmail(state.email);
      setCode('');
    }
  }
  return (
    <form action={action} className="gl" style={{ width: '100%', padding: '24px 20px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <h1 className="h1">Sign in</h1>
        <p className="ds">Use your email and the access code you were given.</p>
      </div>
      <div className="fld">
        <label htmlFor="email">Email</label>
        <input
          id="email"
          name="email"
          className="in"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          required
          maxLength={254}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="fld">
        <label htmlFor="code">Access code</label>
        <input
          id="code"
          name="code"
          className="in ci"
          type="text"
          inputMode="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="XXXXX-XXXXX"
          required
          maxLength={13}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
      </div>
      {state.error ? (
        <div role="alert" className="nt err">
          {state.error}
          {state.message ? <div style={{ marginTop: 4 }}>{state.message}</div> : null}
        </div>
      ) : null}
      <SubmitButton className="btn bp bl bw" pendingText="Signing in…">
        Sign in
      </SubmitButton>
    </form>
  );
}

const DRAFT_KEY = 'wwtb-topic-draft';

export function TopicForm({
  mode,
  weekId,
  topicId,
  initial,
  cutoffText,
}: {
  mode: 'new' | 'edit';
  weekId?: number;
  topicId?: number;
  initial?: { title: string; description: string; link: string };
  cutoffText: string;
}) {
  const [state, action] = useActionState<TopicFormState, FormData>(mode === 'new' ? createTopicAction : updateTopicAction, {});
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [link, setLink] = useState(initial?.link ?? '');

  // An unsent new topic survives a refresh or a week rollover (kept in this tab only).
  useEffect(() => {
    if (mode !== 'new') return;
    try {
      const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null') as { title?: string; description?: string; link?: string } | null;
      if (d) {
        // Restoring from sessionStorage (an external store) once after hydration.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setTitle(d.title ?? '');
        setDescription(d.description ?? '');
        setLink(d.link ?? '');
      }
    } catch {
      // ignore
    }
  }, [mode]);
  useEffect(() => {
    if (mode !== 'new') return;
    try {
      if (title || description || link) sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ title, description, link }));
      else sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      // ignore
    }
  }, [mode, title, description, link]);

  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {mode === 'new' ? <input type="hidden" name="weekId" value={weekId} /> : <input type="hidden" name="topicId" value={topicId} />}
      {state.error ? (
        <div role="alert" className="nt err">
          {state.error}
        </div>
      ) : null}
      <div className="gl" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="fld">
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
            <label htmlFor="title">Title</label>
            <span className="t3" style={{ fontSize: 12, fontWeight: 600 }} aria-live="polite">
              {title.length} / {TITLE_MAX}
            </span>
          </div>
          <textarea
            id="title"
            name="title"
            className="in ta"
            rows={2}
            style={{ minHeight: 84 }}
            required
            maxLength={TITLE_MAX}
            value={title}
            onChange={(e) => setTitle(e.target.value.replace(/\n/g, ' '))}
            aria-invalid={fe.title ? true : undefined}
            aria-describedby={fe.title ? 'title-err' : undefined}
          />
          {fe.title ? (
            <span id="title-err" className="fe">
              {fe.title}
            </span>
          ) : null}
        </div>
        <div className="fld">
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
            <label htmlFor="desc">Short description</label>
            <span className="t3" style={{ fontSize: 12, fontWeight: 600 }} aria-live="polite">
              {description.length} / {DESCRIPTION_MAX}
            </span>
          </div>
          <textarea
            id="desc"
            name="description"
            className="in ta"
            rows={5}
            required
            maxLength={DESCRIPTION_MAX}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            aria-invalid={fe.description ? true : undefined}
            aria-describedby={fe.description ? 'desc-err' : undefined}
          />
          {fe.description ? (
            <span id="desc-err" className="fe">
              {fe.description}
            </span>
          ) : null}
        </div>
        <div className="fld">
          <label htmlFor="link">
            Link <span className="t3" style={{ fontWeight: 500 }}>(optional)</span>
          </label>
          <input
            id="link"
            name="link"
            className="in"
            type="url"
            inputMode="url"
            placeholder="https://"
            maxLength={2000}
            value={link}
            onChange={(e) => setLink(e.target.value)}
            aria-invalid={fe.link ? true : undefined}
            aria-describedby="link-help"
          />
          {fe.link ? <span className="fe">{fe.link}</span> : null}
          <span id="link-help" className="t3" style={{ fontSize: 13 }}>
            One link. It shows as the site name, and the AI summary reads the page.
          </span>
        </div>
      </div>
      <div className="nt" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <b style={{ fontSize: 14 }}>What happens next</b>
        <span>
          {mode === 'new'
            ? `An AI summary is written from your title, description and link. Everyone on the team sees both. You can edit or withdraw until ${cutoffText}.`
            : `Saving writes a new AI summary and marks the topic as edited. You can edit or withdraw until ${cutoffText}.`}
        </span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <SubmitButton className="btn bp bl bw" pendingText="Saving…">
          {mode === 'new' ? 'Add topic' : 'Save changes'}
        </SubmitButton>
        <Link
          href="/board"
          className="btn bg bl bw"
          onClick={() => {
            if (mode === 'new') {
              try {
                sessionStorage.removeItem(DRAFT_KEY);
              } catch {
                // ignore
              }
            }
          }}
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}

/** Clears the saved draft once a topic has been added (rendered on the board after the redirect). */
export function ClearDraft() {
  useEffect(() => {
    try {
      sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      // ignore
    }
  }, []);
  return null;
}
