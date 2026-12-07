'use client';
/**
 * "Delete pod" for the pod's owner on the web (the app already has it). Ownership is checked with
 * the owner's own row (blurbs are readable only by their author), so it works for anonymous pods
 * too; the database's delete_blurb() also only removes the caller's own pods.
 */
import { useEffect, useState } from 'react';
import { browserSupabase, clientIsDemo } from '@/lib/client-data';
import { useViewerId } from '@/lib/use-viewer';

const CONFIRM = 'Delete this pod? It disappears from every feed and its audio is deleted. This can’t be undone.';

/** True once we know the signed-in person wrote this pod. */
export function useOwnsPod(id: string, isAuthorHint = false): boolean {
  const viewer = useViewerId();
  const [owns, setOwns] = useState(isAuthorHint);
  useEffect(() => {
    if (isAuthorHint) { setOwns(true); return; }
    const sb = clientIsDemo ? null : browserSupabase();
    if (!sb || !viewer || !id) { setOwns(false); return; }
    let live = true;
    void sb.from('blurbs').select('id').eq('id', id).maybeSingle().then(({ data }) => { if (live) setOwns(!!data); });
    return () => { live = false; };
  }, [id, viewer, isAuthorHint]);
  return owns;
}

export async function deletePod(id: string): Promise<string | null> {
  const sb = browserSupabase();
  if (!sb) return 'Not available here.';
  const { error } = await sb.rpc('delete_blurb', { p_id: id });
  return error ? 'That didn’t delete. Try again.' : null;
}

function TrashIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
    </svg>
  );
}

/**
 * The button. `inline` for the pod page (goes to your profile afterwards), `rail` for the Listen
 * feed's action rail (calls onDeleted so the feed drops it). Renders nothing for non-owners.
 */
export function DeletePodButton({ id, isAuthor = false, variant = 'inline', onDeleted, onToast }: {
  id: string;
  isAuthor?: boolean;
  variant?: 'inline' | 'rail';
  onDeleted?: () => void;
  onToast?: (message: string) => void;
}) {
  const owns = useOwnsPod(id, isAuthor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!owns) return null;

  const run = async () => {
    if (busy || !window.confirm(CONFIRM)) return;
    setBusy(true);
    setError(null);
    const err = await deletePod(id);
    setBusy(false);
    if (err) {
      if (onToast) onToast(err);
      else setError(err);
      return;
    }
    if (onDeleted) {
      onToast?.('Pod deleted.');
      onDeleted();
    } else {
      window.location.assign('/listen');
    }
  };

  if (variant === 'rail') {
    return (
      <button type="button" onClick={run} disabled={busy} aria-label="Delete pod">
        <span className="bubble"><TrashIcon /></span>
        <span className="count">{busy ? '…' : 'Delete'}</span>
      </button>
    );
  }
  return (
    <>
      <button type="button" className="btn btn-glass btn-sm" onClick={run} disabled={busy} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <TrashIcon size={16} />
        {busy ? 'Deleting…' : 'Delete'}
      </button>
      {error && <span className="faint" role="alert" style={{ fontSize: 13 }}>{error}</span>}
    </>
  );
}
