'use client';
import { Fragment, useActionState, useEffect, useState } from 'react';
import {
  addMemberAction,
  closeWeekAction,
  issueCodeAction,
  moveShowAction,
  reopenAction,
  setActiveAction,
  updateMemberAction,
  type ActionState,
  type CodeState,
} from '@/app/actions';
import { avatarBackground } from './bits';
import { Copy } from './icons';
import { SubmitButton } from './client';

export interface RosterMember {
  id: number;
  name: string;
  email: string | null;
  role: 'admin' | 'member';
  note: string | null;
  hue: number | null;
  active: boolean;
  hasCode: boolean;
  codeIssuedLabel: string | null;
  isMe: boolean;
}

function Notice({ state }: { state: ActionState }) {
  if (state.error)
    return (
      <div role="alert" className="nt err">
        {state.error}
      </div>
    );
  if (state.ok && state.message)
    return (
      <div role="status" className="nt ok">
        {state.message}
      </div>
    );
  return null;
}

function EditRow({ m, onDone }: { m: RosterMember; onDone: () => void }) {
  const [state, action] = useActionState(updateMemberAction, {});
  useEffect(() => {
    if (state.ok) onDone();
  }, [state, onDone]);
  return (
    <tr>
      <td colSpan={4} style={{ whiteSpace: 'normal', paddingTop: 0 }}>
        <form action={action} className="row-form" style={{ maxWidth: 640 }}>
          <input type="hidden" name="memberId" value={m.id} />
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
            <div className="fld">
              <label htmlFor={`name-${m.id}`}>Name</label>
              <input id={`name-${m.id}`} name="name" className="in" defaultValue={m.name} required maxLength={60} autoComplete="off" />
            </div>
            <div className="fld">
              <label htmlFor={`email-${m.id}`}>Email</label>
              <input id={`email-${m.id}`} name="email" type="email" className="in" defaultValue={m.email ?? ''} maxLength={254} autoComplete="off" placeholder="name@example.com" />
            </div>
          </div>
          <div className="fld">
            <label htmlFor={`note-${m.id}`}>
              Note <span className="t3" style={{ fontWeight: 500 }}>(optional, shown under the name)</span>
            </label>
            <input id={`note-${m.id}`} name="note" className="in" defaultValue={m.note ?? ''} maxLength={120} autoComplete="off" />
          </div>
          {m.email ? <p className="t3" style={{ fontSize: 13 }}>Changing the email signs {m.name} out everywhere.</p> : null}
          <Notice state={state} />
          <div style={{ display: 'flex', gap: 8 }}>
            <SubmitButton className="btn bp sm" pendingText="Saving…">
              Save
            </SubmitButton>
            <button type="button" className="btn bg sm" onClick={onDone}>
              Cancel
            </button>
          </div>
        </form>
      </td>
    </tr>
  );
}

function ActiveToggle({ m }: { m: RosterMember }) {
  const [state, action] = useActionState(setActiveAction, {});
  if (m.isMe) return null;
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (m.active && !window.confirm(`Deactivate ${m.name}? They are signed out and cannot sign in until reactivated.`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="memberId" value={m.id} />
      <input type="hidden" name="active" value={m.active ? 'false' : 'true'} />
      <SubmitButton className="btn bq sm" style={{ padding: '0 12px' }} title={state.error}>
        {m.active ? 'Deactivate' : 'Reactivate'}
      </SubmitButton>
    </form>
  );
}

export function AdminRoster({ members }: { members: RosterMember[] }) {
  const [codeState, codeAction] = useActionState<CodeState, FormData>(issueCodeAction, {});
  const [shown, setShown] = useState<CodeState | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [fresh, setFresh] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const [seenCode, setSeenCode] = useState(codeState);
  if (seenCode !== codeState) {
    setSeenCode(codeState);
    if (codeState.code) {
      setShown(codeState);
      setFresh(codeState.memberId ?? null);
      setCopied(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 24 }}>
      <section className="gl" style={{ flex: '999 1 720px', minWidth: 0, overflow: 'hidden' }} aria-labelledby="roster-h">
        <div style={{ padding: '22px 22px 10px', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h2 id="roster-h" style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.02em' }}>
            Roster
          </h2>
          <p className="t2" style={{ fontSize: 14 }}>
            Sign-in needs an email and a code that both match a row here. Codes are shown once and cannot be looked up later.
          </p>
        </div>
        {codeState.error ? (
          <div style={{ padding: '0 22px 10px' }}>
            <div role="alert" className="nt err">
              {codeState.error}
            </div>
          </div>
        ) : null}
        <div style={{ overflowX: 'auto' }}>
          <table className="tb">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Code</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const muted = !m.active || !m.hasCode;
                const sub = [m.role === 'admin' ? 'Admin · moderator' : 'Member', m.note, m.isMe ? 'you' : null].filter(Boolean).join(' · ');
                const isFresh = fresh === m.id;
                const canIssue = m.active && !!m.email;
                return (
                  <Fragment key={m.id}>
                    <tr style={isFresh ? { background: 'rgba(17,232,249,.07)' } : undefined} data-member={m.name}>
                      <td style={{ whiteSpace: 'normal' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <span className="av" style={{ width: 36, height: 36, fontSize: 14, background: avatarBackground(m.hue, muted) }} aria-hidden="true">
                            {m.name.charAt(0).toUpperCase()}
                          </span>
                          <div style={{ display: 'flex', flexDirection: 'column' }}>
                            <span style={{ fontWeight: 700 }}>{m.name}</span>
                            <span className="t3" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
                              {sub}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td>{m.email ? <span>{m.email}</span> : <span className="ph">[email needed]</span>}</td>
                      <td>
                        {!m.active ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }} className="t3">
                            <span className="dot" style={{ background: 'rgba(255,255,255,.4)' }} />
                            Deactivated
                          </span>
                        ) : isFresh ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                            <span className="dot" style={{ background: '#11e8f9' }} />
                            New code · just now
                          </span>
                        ) : m.hasCode ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <span className="dot" style={{ background: '#3ddc97' }} />
                            Active · {m.codeIssuedLabel}
                          </span>
                        ) : (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <span className="dot" style={{ background: '#ffc145' }} />
                            No code · can’t sign in
                          </span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <form
                            action={codeAction}
                            onSubmit={(e) => {
                              if (m.hasCode && !window.confirm(`Rotate ${m.name}’s code? Their old code stops working and they are signed out everywhere.`)) {
                                e.preventDefault();
                              }
                            }}
                          >
                            <input type="hidden" name="memberId" value={m.id} />
                            <SubmitButton
                              className="btn bg sm"
                              style={{ padding: '0 16px' }}
                              disabled={!canIssue}
                              title={!m.email ? 'Add an email first' : !m.active ? 'Reactivate first' : undefined}
                            >
                              {m.hasCode ? 'Rotate' : 'Generate code'}
                            </SubmitButton>
                          </form>
                          <button type="button" className="btn bq sm" style={{ padding: '0 12px' }} onClick={() => setEditing(editing === m.id ? null : m.id)} aria-expanded={editing === m.id}>
                            Edit
                          </button>
                          <ActiveToggle m={m} />
                        </div>
                      </td>
                    </tr>
                    {editing === m.id ? <EditRow m={m} onDone={() => setEditing(null)} /> : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <AddMember />
      </section>

      <aside className="gl" style={{ flex: '1 1 260px', minWidth: 0, padding: 22, display: 'flex', flexDirection: 'column', gap: 16 }} aria-live="polite">
        {shown?.code ? (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="eb">Shown once</span>
              <h2 style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.02em' }}>New code for {shown.name}</h2>
            </div>
            <div className="code-box" data-testid="new-code">
              {shown.code}
            </div>
            <p className="t2" style={{ fontSize: 14 }}>
              Copy it now and send it to {shown.name} privately. This closes for good when you click Done, and rotating again signs {shown.name} out everywhere.
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn bp"
                style={{ flex: 1, padding: '0 12px' }}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(shown.code!);
                    setCopied(true);
                  } catch {
                    setCopied(false);
                  }
                }}
              >
                <Copy />
                {copied ? 'Copied' : 'Copy code'}
              </button>
              <button type="button" className="btn bg" style={{ flex: 1, padding: '0 12px' }} onClick={() => setShown(null)}>
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="eb">Codes</span>
              <h2 style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.02em' }}>Generate or rotate</h2>
            </div>
            <p className="t2" style={{ fontSize: 14 }}>
              A new code appears here once. Only a fingerprint of it is stored, so a lost code is replaced with Rotate, never looked up. Add an email before generating a code.
            </p>
          </>
        )}
      </aside>
    </div>
  );
}

function AddMember() {
  const [state, action] = useActionState(addMemberAction, {});
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state.ok) setFormKey((k) => k + 1);
  }
  return (
    <div style={{ padding: '14px 22px 22px', borderTop: '1px solid rgba(255,255,255,.07)' }}>
      {!open ? (
        <button type="button" className="btn bg sm" onClick={() => setOpen(true)}>
          Add a member
        </button>
      ) : (
        <form key={formKey} action={action} className="row-form" style={{ marginTop: 0, maxWidth: 640 }}>
          <b style={{ fontSize: 16 }}>Add a member</b>
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
            <div className="fld">
              <label htmlFor="new-name">Name</label>
              <input id="new-name" name="name" className="in" required maxLength={60} autoComplete="off" />
            </div>
            <div className="fld">
              <label htmlFor="new-email">
                Email <span className="t3" style={{ fontWeight: 500 }}>(can be added later)</span>
              </label>
              <input id="new-email" name="email" type="email" className="in" maxLength={254} autoComplete="off" placeholder="name@example.com" />
            </div>
          </div>
          <Notice state={state} />
          <div style={{ display: 'flex', gap: 8 }}>
            <SubmitButton className="btn bp sm" pendingText="Adding…">
              Add member
            </SubmitButton>
            <button type="button" className="btn bg sm" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export function WeekControls({
  weekId,
  archived,
  showDate,
  showTime,
  untilDefault,
}: {
  weekId: number;
  archived: boolean;
  showDate: string;
  showTime: string;
  untilDefault: string;
}) {
  const [panel, setPanel] = useState<'move' | 'reopen' | 'close' | null>(null);
  const [moveState, moveFormAction] = useActionState(moveShowAction, {});
  const [reopenState, reopenFormAction] = useActionState(reopenAction, {});
  const [closeState, closeFormAction] = useActionState(closeWeekAction, {});
  const last = panel === 'move' ? moveState : panel === 'reopen' ? reopenState : panel === 'close' ? closeState : {};
  const [seen, setSeen] = useState([moveState, reopenState, closeState]);
  if (seen[0] !== moveState || seen[1] !== reopenState || seen[2] !== closeState) {
    setSeen([moveState, reopenState, closeState]);
    if ((seen[0] !== moveState && moveState.ok) || (seen[1] !== reopenState && reopenState.ok) || (seen[2] !== closeState && closeState.ok)) {
      setPanel(null);
    }
  }
  const done = [moveState, reopenState, closeState].find((s) => s.ok && s.message);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {!panel && done ? <Notice state={done} /> : null}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn bg sm" style={{ padding: '0 14px' }} disabled={archived} onClick={() => setPanel(panel === 'move' ? null : 'move')} aria-expanded={panel === 'move'}>
          Move show date
        </button>
        <button type="button" className="btn bg sm" style={{ padding: '0 14px' }} disabled={archived} onClick={() => setPanel(panel === 'reopen' ? null : 'reopen')} aria-expanded={panel === 'reopen'}>
          Reopen submissions
        </button>
        <button type="button" className="btn bg sm" style={{ padding: '0 14px' }} disabled={archived} onClick={() => setPanel(panel === 'close' ? null : 'close')} aria-expanded={panel === 'close'}>
          Close week now
        </button>
      </div>
      {panel === 'move' ? (
        <form action={moveFormAction} className="row-form" style={{ marginTop: 0 }}>
          <input type="hidden" name="weekId" value={weekId} />
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))' }}>
            <div className="fld">
              <label htmlFor="move-date">Show date</label>
              <input id="move-date" name="date" type="date" className="in" defaultValue={showDate} required />
            </div>
            <div className="fld">
              <label htmlFor="move-time">Show time (CT)</label>
              <input id="move-time" name="time" type="time" className="in" defaultValue={showTime} required />
            </div>
          </div>
          <p className="t3" style={{ fontSize: 13 }}>
            Submissions lock at 12:00 AM two days before the show, and the next board opens at 12:00 AM the day after.
          </p>
          <Notice state={last} />
          <SubmitButton className="btn bp sm" style={{ alignSelf: 'flex-start' }} pendingText="Saving…">
            Move show
          </SubmitButton>
        </form>
      ) : null}
      {panel === 'reopen' ? (
        <form action={reopenFormAction} className="row-form" style={{ marginTop: 0 }}>
          <input type="hidden" name="weekId" value={weekId} />
          <div className="fld">
            <label htmlFor="reopen-until">Accept topics until (CT)</label>
            <input id="reopen-until" name="until" type="datetime-local" className="in" defaultValue={untilDefault} required />
          </div>
          <p className="t3" style={{ fontSize: 13 }}>Selecting pauses while submissions are open again. Logged in the activity.</p>
          <Notice state={last} />
          <SubmitButton className="btn bp sm" style={{ alignSelf: 'flex-start' }} pendingText="Saving…">
            Reopen
          </SubmitButton>
        </form>
      ) : null}
      {panel === 'close' ? (
        <form action={closeFormAction} className="row-form" style={{ marginTop: 0 }}>
          <input type="hidden" name="weekId" value={weekId} />
          <p className="t2" style={{ fontSize: 14 }}>
            Closing archives this week now, with its current picks, and opens the next board. Use it for a holiday or a skipped show.
          </p>
          <Notice state={last} />
          <SubmitButton className="btn bz sm" style={{ alignSelf: 'flex-start', border: '1px solid rgba(255,138,140,.4)' }} pendingText="Closing…">
            Close this week
          </SubmitButton>
        </form>
      ) : null}
    </div>
  );
}
