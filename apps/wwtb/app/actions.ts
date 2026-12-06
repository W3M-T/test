'use server';
// Every change goes through here: a POST (server action), checked for same origin and authorized
// from the session. No form sends a name or member id for attribution.
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { getDb } from '@/lib/db/index.ts';
import { now } from '@/lib/clock.ts';
import { boardTz, MSG, SESSION_COOKIE } from '@/lib/config.ts';
import { revokeSession, secretsFromEnv, signIn } from '@/lib/auth.ts';
import { editTopic, removeTopic, submitTopic, withdrawTopic } from '@/lib/topics.ts';
import { deselectTopic, moveSelection, selectTopic } from '@/lib/selections.ts';
import { addMember, issueCode, MemberError, setMemberActive, updateMember } from '@/lib/members.ts';
import { closeWeekNow, moveShowDate, reopenSubmissions, WeekError } from '@/lib/weeks.ts';
import { parseLocalDateTime } from '@/lib/time.ts';
import { requestRetry, runSummary } from '@/lib/summary/run.ts';
import { providerFromEnv } from '@/lib/summary/provider.ts';
import type { FieldErrors, TopicInput } from '@/lib/validate.ts';
import { ActionError, clientIp, currentMember, isSameOrigin, requireActionMember, sessionCookieOptions } from '@/lib/server.ts';

export interface ActionState {
  ok?: boolean;
  error?: string;
  message?: string;
}

function str(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === 'string' ? v : '';
}
function int(fd: FormData, key: string): number {
  const n = Number(str(fd, key));
  return Number.isInteger(n) && n > 0 ? n : 0;
}

async function guarded<T extends ActionState>(fn: () => Promise<T>): Promise<T | ActionState> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ActionError || e instanceof WeekError || e instanceof MemberError) return { error: e.message };
    console.error('wwtb action failed', e instanceof Error ? e.message : 'unknown error');
    return { error: 'Something went wrong. Try again.' };
  }
}

function scheduleSummary(topicId: number) {
  after(async () => {
    try {
      await runSummary(await getDb(), topicId, { provider: providerFromEnv(), now });
    } catch (e) {
      console.error('wwtb summary run failed', e instanceof Error ? e.message : 'unknown error');
    }
  });
}

// ---- Sign in / out ----

export interface SignInState extends ActionState {
  email?: string;
}

export async function signInAction(_prev: SignInState, fd: FormData): Promise<SignInState> {
  const email = str(fd, 'email').slice(0, 254);
  const code = str(fd, 'code').slice(0, 40);
  if (!(await isSameOrigin())) return { error: MSG.badSignIn, email };
  const result = await signIn(await getDb(), { email, code, ip: await clientIp(), now: now() }, secretsFromEnv());
  if (!result.ok) {
    return { error: result.message, message: result.throttled ? MSG.throttled : undefined, email };
  }
  (await cookies()).set(SESSION_COOKIE, result.token, sessionCookieOptions());
  redirect('/board');
}

export async function signOutAction(): Promise<void> {
  if (await isSameOrigin()) {
    const m = await currentMember();
    if (m) await revokeSession(await getDb(), m.session_id, now());
  }
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/');
}

// ---- Topics ----

export interface TopicFormState extends ActionState {
  fieldErrors?: FieldErrors;
  values?: TopicInput;
}

function topicInput(fd: FormData): TopicInput {
  return { title: str(fd, 'title'), description: str(fd, 'description'), link: str(fd, 'link') };
}

export async function createTopicAction(_prev: TopicFormState, fd: FormData): Promise<TopicFormState> {
  const values = topicInput(fd);
  let done = false;
  const res = await guarded(async () => {
    const m = await requireActionMember();
    // The week the page was opened for. If it has locked or rolled over since, this is refused.
    const r = await submitTopic(await getDb(), { memberId: m.id, weekId: int(fd, 'weekId'), now: now(), topic: values });
    if (!r.ok) return { error: r.error, fieldErrors: r.fieldErrors, values };
    scheduleSummary(r.topicId);
    done = true;
    return { ok: true };
  });
  if (done) {
    revalidatePath('/', 'layout');
    // ?added=1 tells the board to clear this tab's saved draft.
    redirect('/board?added=1');
  }
  return { ...res, values };
}

export async function updateTopicAction(_prev: TopicFormState, fd: FormData): Promise<TopicFormState> {
  const values = topicInput(fd);
  let done = false;
  const res = await guarded(async () => {
    const m = await requireActionMember();
    const r = await editTopic(await getDb(), { memberId: m.id, topicId: int(fd, 'topicId'), now: now(), topic: values });
    if (!r.ok) return { error: r.error, fieldErrors: r.fieldErrors, values };
    scheduleSummary(r.topicId);
    done = true;
    return { ok: true };
  });
  if (done) {
    revalidatePath('/', 'layout');
    redirect('/board');
  }
  return { ...res, values };
}

export async function withdrawTopicAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return guarded(async () => {
    const m = await requireActionMember();
    const r = await withdrawTopic(await getDb(), { memberId: m.id, topicId: int(fd, 'topicId'), now: now() });
    if (!r.ok) return { error: r.error };
    revalidatePath('/', 'layout');
    return { ok: true };
  });
}

export async function retrySummaryAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return guarded(async () => {
    await requireActionMember();
    const topicId = int(fd, 'topicId');
    if (!(await requestRetry(await getDb(), topicId, now()))) return { error: 'This summary cannot be retried again.' };
    scheduleSummary(topicId);
    revalidatePath('/', 'layout');
    return { ok: true };
  });
}

export async function removeTopicAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return guarded(async () => {
    const m = await requireActionMember({ admin: true });
    const r = await removeTopic(await getDb(), { adminId: m.id, topicId: int(fd, 'topicId'), reason: str(fd, 'reason'), now: now() });
    if (!r.ok) return { error: r.error };
    revalidatePath('/', 'layout');
    return { ok: true };
  });
}

// ---- Selecting ----

export async function selectAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return guarded(async () => {
    const m = await requireActionMember();
    const input = { memberId: m.id, weekId: int(fd, 'weekId'), topicId: int(fd, 'topicId'), now: now() };
    const r = str(fd, 'intent') === 'deselect' ? await deselectTopic(await getDb(), input) : await selectTopic(await getDb(), input);
    revalidatePath('/', 'layout');
    return r.ok ? { ok: true } : { error: r.error };
  });
}

export async function moveAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return guarded(async () => {
    const m = await requireActionMember();
    const r = await moveSelection(await getDb(), {
      memberId: m.id,
      weekId: int(fd, 'weekId'),
      topicId: int(fd, 'topicId'),
      direction: str(fd, 'direction') === 'up' ? 'up' : 'down',
      now: now(),
    });
    revalidatePath('/', 'layout');
    return r.ok ? { ok: true } : { error: r.error };
  });
}

// ---- Admin ----

export interface CodeState extends ActionState {
  code?: string;
  name?: string;
  memberId?: number;
  /** Changes every time so the panel re-opens even for the same person. */
  nonce?: number;
}

export async function issueCodeAction(_prev: CodeState, fd: FormData): Promise<CodeState> {
  return guarded(async () => {
    const m = await requireActionMember({ admin: true });
    const memberId = int(fd, 'memberId');
    const { code, name } = await issueCode(await getDb(), { adminId: m.id, memberId, now: now(), pepper: secretsFromEnv().pepper });
    revalidatePath('/admin');
    // The plain code goes back once, in this response only. It is never stored or logged.
    return { ok: true, code, name, memberId, nonce: Date.now() };
  });
}

export async function addMemberAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return guarded(async () => {
    const m = await requireActionMember({ admin: true });
    await addMember(await getDb(), { adminId: m.id, name: str(fd, 'name'), email: str(fd, 'email'), note: str(fd, 'note'), now: now() });
    revalidatePath('/admin');
    return { ok: true, message: `Added ${str(fd, 'name').trim()}.` };
  });
}

export async function updateMemberAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return guarded(async () => {
    const m = await requireActionMember({ admin: true });
    await updateMember(await getDb(), {
      adminId: m.id,
      memberId: int(fd, 'memberId'),
      name: str(fd, 'name'),
      email: str(fd, 'email'),
      note: str(fd, 'note'),
      now: now(),
    });
    revalidatePath('/admin');
    return { ok: true, message: 'Saved.' };
  });
}

export async function setActiveAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return guarded(async () => {
    const m = await requireActionMember({ admin: true });
    await setMemberActive(await getDb(), { adminId: m.id, memberId: int(fd, 'memberId'), active: str(fd, 'active') === 'true', now: now() });
    revalidatePath('/admin');
    return { ok: true };
  });
}

export async function moveShowAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return guarded(async () => {
    const m = await requireActionMember({ admin: true });
    const [h, mi] = str(fd, 'time').split(':').map(Number);
    await moveShowDate(await getDb(), {
      adminId: m.id,
      weekId: int(fd, 'weekId'),
      showDate: str(fd, 'date'),
      hour: Number.isInteger(h) ? h! : -1,
      minute: Number.isInteger(mi) ? mi! : -1,
      now: now(),
    });
    revalidatePath('/', 'layout');
    return { ok: true, message: 'Show moved.' };
  });
}

export async function reopenAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return guarded(async () => {
    const m = await requireActionMember({ admin: true });
    const until = parseLocalDateTime(str(fd, 'until'), boardTz());
    if (!until) return { error: 'Pick a date and time.' };
    await reopenSubmissions(await getDb(), { adminId: m.id, weekId: int(fd, 'weekId'), until, now: now() });
    revalidatePath('/', 'layout');
    return { ok: true, message: 'Submissions reopened.' };
  });
}

export async function closeWeekAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return guarded(async () => {
    const m = await requireActionMember({ admin: true });
    await closeWeekNow(await getDb(), { adminId: m.id, weekId: int(fd, 'weekId'), now: now() });
    revalidatePath('/', 'layout');
    return { ok: true, message: 'Week closed. The next board is open.' };
  });
}
