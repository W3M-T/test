'use client';
import Link from 'next/link';
import { useState } from 'react';
import { AccountFrame } from '@/components/account/AccountFrame';
import { Avatar } from '@/components/Visuals';
import { unblock } from '@/lib/safety';
import { refreshBlocked, useBlocked } from '@/lib/use-viewer';

/** /account/blocked: everyone you've blocked, with Unblock. Anonymous blocks never say who it was. */
export function BlockedList() {
  return (
    <AccountFrame
      eyebrow="Safety"
      title="Blocked accounts"
      demoNote="Blocking isn’t available in this preview."
      info={<p className="muted" style={{ margin: 0 }}>People you block can’t follow you, and you won’t see each other’s pods. They aren’t told. Unblocking doesn’t restore follows.</p>}
    >
      {({ sb }) => <Rows sb={sb} />}
    </AccountFrame>
  );
}

function Rows({ sb }: { sb: Parameters<typeof unblock>[0] }) {
  const blocked = useBlocked();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (blocked === null) return <p className="faint" style={{ margin: 0 }}>Loading…</p>;
  if (blocked.length === 0) return <p className="muted" style={{ margin: 0 }} data-blocked-empty>You haven’t blocked anyone.</p>;
  return (
    <>
      {error && <div className="notice err" role="alert">{error}</div>}
      <div className="blocked-list">
        {blocked.map((e) => {
          const p = e.profile;
          return (
            <div key={`${e.kind}:${e.id}`} className="blocked-row" data-blocked-row={e.kind}>
              <Avatar name={p?.display_name ?? 'Anonymous'} seed={p?.handle ?? e.id} size={40} anonymous={!p} src={p?.avatar_url} />
              <span className="who">
                {p ? (
                  <><b>{p.display_name}</b><Link href={`/@${p.handle}`} className="faint" style={{ fontSize: 13.5 }}>@{p.handle}</Link></>
                ) : (
                  <><b>Anonymous poster</b><span className="faint" style={{ fontSize: 13.5 }}>Blocked from an anonymous pod</span></>
                )}
              </span>
              <button
                className="btn btn-glass btn-sm"
                disabled={busy === e.id}
                onClick={async () => {
                  setBusy(e.id);
                  setError(null);
                  const res = await unblock(sb, e.kind, e.id);
                  if (!res.ok) setError(res.message);
                  await refreshBlocked();
                  setBusy(null);
                }}
              >
                {busy === e.id ? 'Unblocking…' : 'Unblock'}
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}
