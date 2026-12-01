'use client';
import { useState } from 'react';
import { exportFilename, fetchExport } from '@/lib/account';
import { AccountFrame } from './AccountFrame';

export function ExportData() {
  return (
    <AccountFrame
      eyebrow="Account"
      title="Download your data"
      demoNote={<>This is a demo deployment with no real accounts. On the live site you sign in with your email code and download a JSON file with your profile, posts (with transcripts and audio links), comments, likes, saves, follows and devices.</>}
    >
      {({ sb, handle }) => <ExportButton sb={sb} handle={handle} />}
    </AccountFrame>
  );
}

function ExportButton({ sb, handle }: { sb: Parameters<typeof fetchExport>[0]; handle: string | null }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const data = await fetchExport(sb);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = exportFilename(handle);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      setMsg({ ok: true, text: `Downloaded ${a.download}. Audio links inside stay valid while your posts are up.` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <p className="muted" style={{ margin: 0 }}>You’ll get a JSON file with your profile, settings, every blurb (transcripts and audio links), comments, likes, saves, follows and paired devices.</p>
      <button className="btn btn-primary" disabled={busy} onClick={run}>{busy ? 'Preparing…' : 'Download my data'}</button>
      {msg && <div className={`notice ${msg.ok ? 'ok' : 'err'}`} role="status">{msg.text}</div>}
    </>
  );
}
