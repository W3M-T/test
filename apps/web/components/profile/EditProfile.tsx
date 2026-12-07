'use client';
/** "Edit profile" on your own profile: profile photo (upload, replace, remove) and bio. */
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Sheet } from '@/components/Sheet';
import { Avatar } from '@/components/Visuals';
import { browserSupabase } from '@/lib/client-data';
import { squareJpeg } from '@/lib/image';
import { BIO_MAX, bioLength, bioProblem, cleanBio, photoProblem, removePhoto, saveBio, savePhoto, type ProfileClient } from '@/lib/profile-edit';

export function EditProfileButton({ userId, handle, name, bio, avatarUrl, onSaved, autoOpen = false }: {
  userId: string;
  handle: string;
  name: string;
  bio: string | null;
  avatarUrl: string | null;
  onSaved: (message: string) => void;
  /** Open the editor straight away (arriving from Settings → Edit profile). */
  autoOpen?: boolean;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!autoOpen) return;
    setOpen(true);
    // Drop ?edit=1 so a refresh or Back doesn't open it again.
    const url = new URL(window.location.href);
    url.searchParams.delete('edit');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }, [autoOpen]);
  return (
    <>
      <button className="btn btn-glass" style={{ flex: 1 }} onClick={() => setOpen(true)}>Edit profile</button>
      {open && (
        <EditProfileSheet
          userId={userId} handle={handle} name={name} bio={bio} avatarUrl={avatarUrl}
          onClose={() => setOpen(false)}
          onSaved={(m) => { setOpen(false); onSaved(m); }}
        />
      )}
    </>
  );
}

function EditProfileSheet({ userId, handle, name, bio: initialBio, avatarUrl, onClose, onSaved }: {
  userId: string;
  handle: string;
  name: string;
  bio: string | null;
  avatarUrl: string | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [bio, setBio] = useState(initialBio ?? '');
  const [photo, setPhoto] = useState<{ blob: Blob; preview: string } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.preview); }, [photo]);

  const shown = removing ? null : photo?.preview ?? avatarUrl;
  const bioChanged = cleanBio(bio) !== cleanBio(initialBio ?? '');
  const photoChanged = !!photo || (removing && !!avatarUrl);
  const tooLong = bioProblem(bio);
  const count = bioLength(bio.trim());

  const pick = async (file: File | undefined) => {
    if (!file) return;
    const problem = photoProblem(file);
    if (problem) { setError(problem); return; }
    setError(null);
    setPreparing(true);
    try {
      const blob = await squareJpeg(file);
      setPhoto({ blob, preview: URL.createObjectURL(blob) });
      setRemoving(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPreparing(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const save = async () => {
    const sb = browserSupabase() as unknown as ProfileClient | null;
    if (!sb || busy) return;
    setBusy(true);
    setError(null);
    if (photo) {
      const r = await savePhoto(sb, userId, photo.blob);
      if (!r.ok) { setBusy(false); setError(`Your photo didn’t save: ${r.message}`); return; }
    } else if (removing && avatarUrl) {
      const r = await removePhoto(sb, userId);
      if (!r.ok) { setBusy(false); setError(`Your photo wasn’t removed: ${r.message}`); return; }
    }
    if (bioChanged) {
      const r = await saveBio(sb, userId, bio);
      if (!r.ok) { setBusy(false); setError(`Your bio didn’t save: ${r.message}`); return; }
    }
    setBusy(false);
    router.refresh();
    onSaved('Profile saved.');
  };

  return (
    <Sheet title="Edit profile" onClose={onClose}>
      <div className="edit-photo">
        <Avatar name={name} seed={handle} size={88} src={shown} />
        <div className="actions">
          <button className="btn btn-glass btn-sm" onClick={() => fileRef.current?.click()} disabled={preparing || busy}>
            {preparing ? 'Preparing…' : shown ? 'Change photo' : 'Add a photo'}
          </button>
          {shown && (
            <button className="btn btn-glass btn-sm" onClick={() => { setPhoto(null); setRemoving(true); }} disabled={busy}>Remove photo</button>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
          hidden
          data-testid="photo-input"
          onChange={(e) => void pick(e.target.files?.[0])}
        />
      </div>
      <div className="field">
        <label htmlFor="edit-bio">Bio</label>
        <textarea
          id="edit-bio"
          className="input sheet-textarea"
          rows={3}
          value={bio}
          placeholder="A line about you. Mom of two, night-shift dad, figuring it out…"
          onChange={(e) => setBio(e.target.value)}
        />
        <span className={`bio-count${tooLong ? ' over' : ''}`} aria-live="polite">{count}/{BIO_MAX}</span>
      </div>
      <p className="faint" style={{ margin: 0, fontSize: 13 }}>
        Your photo and bio are public. They’re checked automatically, and anything that breaks the community guidelines is removed.
      </p>
      {error && <div className="notice err" role="alert">{error}</div>}
      <div className="sheet-actions">
        <button className="btn btn-glass btn-sm" data-close onClick={onClose}>Cancel</button>
        <button className="btn btn-primary btn-sm" onClick={() => void save()} disabled={busy || preparing || !!tooLong || (!bioChanged && !photoChanged)}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </Sheet>
  );
}
