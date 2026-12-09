'use client';
/** "Edit profile" on your own profile: profile photo (upload, replace, remove), bio, website and socials. */
import { linkDraft, linkPlatform, normalizeLinks, normalizeSocial, normalizeWebsite, SOCIAL_PLATFORMS, SOCIALS_MAX, type LinkDraft, type LinkKey, type ProfileSocials, type SocialKey } from '@poddn/core';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CloseIcon } from '@/components/Icons';
import { Glyph } from '@/components/profile/ProfileLinks';
import { Sheet } from '@/components/Sheet';
import { Avatar } from '@/components/Visuals';
import { browserSupabase } from '@/lib/client-data';
import { squareJpeg } from '@/lib/image';
import { BIO_MAX, bioLength, bioProblem, cleanBio, photoProblem, removePhoto, saveBio, saveLinks, savePhoto, type ProfileClient } from '@/lib/profile-edit';

export function EditProfileButton({ userId, handle, name, bio, avatarUrl, website, socials, onSaved, autoOpen = false, openSignal = 0 }: {
  userId: string;
  handle: string;
  name: string;
  bio: string | null;
  avatarUrl: string | null;
  website: string | null;
  socials: ProfileSocials | null;
  onSaved: (message: string) => void;
  /** Open the editor straight away (arriving from Settings → Edit profile). */
  autoOpen?: boolean;
  /** Bump to open the editor from elsewhere on the page ("Add your links"). */
  openSignal?: number;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (openSignal > 0) setOpen(true); }, [openSignal]);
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
          userId={userId} handle={handle} name={name} bio={bio} avatarUrl={avatarUrl} website={website} socials={socials}
          onClose={() => setOpen(false)}
          onSaved={(m) => { setOpen(false); onSaved(m); }}
        />
      )}
    </>
  );
}

function EditProfileSheet({ userId, handle, name, bio: initialBio, avatarUrl, website, socials, onClose, onSaved }: {
  userId: string;
  handle: string;
  name: string;
  bio: string | null;
  avatarUrl: string | null;
  website: string | null;
  socials: ProfileSocials | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [bio, setBio] = useState(initialBio ?? '');
  const [initialLinks] = useState(() => linkDraft({ website, socials }));
  const [links, setLinks] = useState<LinkDraft>(initialLinks);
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
  const checked = normalizeLinks(links);
  const saved = normalizeLinks(initialLinks);
  const linksChanged = JSON.stringify([checked.website, checked.socials]) !== JSON.stringify([saved.website, saved.socials]);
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
    if (linksChanged) {
      const r = await saveLinks(sb, userId, links);
      if (!r.ok) { setBusy(false); setError(`Your links didn’t save: ${r.message}`); return; }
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
      <LinksEditor links={links} onChange={setLinks} problem={checked.problem} />
      <p className="faint" style={{ margin: 0, fontSize: 13 }}>
        Your photo, bio and links are public. They’re checked automatically, and anything that breaks the community guidelines is removed.
      </p>
      {error && <div className="notice err" role="alert">{error}</div>}
      <div className="sheet-actions">
        <button className="btn btn-glass btn-sm" data-close onClick={onClose}>Cancel</button>
        <button className="btn btn-primary btn-sm" onClick={() => void save()} disabled={busy || preparing || !!tooLong || !checked.ok || (!bioChanged && !photoChanged && !linksChanged)}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </Sheet>
  );
}

/**
 * Website and socials. The website is always there; a social gets a field when you pick it from
 * the row of places underneath, and the × takes it away again. Each field takes a username or a
 * pasted link and shows, as you type, exactly where it will point.
 */
function LinksEditor({ links, onChange, problem }: { links: LinkDraft; onChange: (next: LinkDraft) => void; problem: string | null }) {
  const [shown, setShown] = useState<SocialKey[]>(() => SOCIAL_PLATFORMS.filter((p) => (links[p.key] ?? '') !== '').map((p) => p.key));
  const [touched, setTouched] = useState<Partial<Record<LinkKey, boolean>>>({});
  const [added, setAdded] = useState<SocialKey | null>(null);
  const set = (key: LinkKey, text: string) => onChange({ ...links, [key]: text });
  const remove = (key: SocialKey) => {
    setShown((s) => s.filter((k) => k !== key));
    const { [key]: _gone, ...rest } = links;
    onChange(rest);
  };
  const rest = SOCIAL_PLATFORMS.filter((p) => !shown.includes(p.key));
  const full = shown.length >= SOCIALS_MAX;

  const field = (key: LinkKey) => {
    const p = linkPlatform(key);
    const text = links[key] ?? '';
    const result = text.trim() ? (key === 'website' ? normalizeWebsite(text) : normalizeSocial(key, text)) : null;
    const error = result && !result.ok && touched[key] ? result.message : null;
    const noteId = `edit-link-${key}-note`;
    return (
      <div className="link-field" key={key}>
        <div className={`link-input${error ? ' bad' : ''}`}>
          <span className="link-icon" title={p.name}><Glyph paths={p.glyph} size={20} /></span>
          <input
            id={`edit-link-${key}`}
            className="input"
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            maxLength={400}
            value={text}
            placeholder={key === 'website' ? p.placeholder : `${p.name}: ${p.placeholder}`}
            aria-label={key === 'website' ? 'Website' : `${p.name} ${p.accepts}`}
            aria-invalid={!!error}
            aria-describedby={noteId}
            autoFocus={added === key}
            onChange={(e) => set(key, e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, [key]: true }))}
          />
          {key === 'website' ? (
            text && <button type="button" className="link-x" onClick={() => set(key, '')} aria-label="Remove website" title="Remove"><CloseIcon size={16} /></button>
          ) : (
            <button type="button" className="link-x" onClick={() => remove(key)} aria-label={`Remove ${p.name}`} title="Remove"><CloseIcon size={16} /></button>
          )}
        </div>
        <span id={noteId} className={`link-note${error ? ' bad' : ''}`} role={error ? 'alert' : undefined}>
          {error ?? (result?.ok ? `Goes to ${result.url.replace(/^https:\/\/(www\.)?/, '')}` : '')}
        </span>
      </div>
    );
  };

  return (
    <>
      <div className="field">
        <label htmlFor="edit-link-website">Website</label>
        {field('website')}
      </div>
      <div className="field" role="group" aria-labelledby="edit-socials-label">
        <span id="edit-socials-label" className="field-label">Socials <span className="faint">· where else people can find you</span></span>
        {shown.map((key) => field(key))}
        {rest.length > 0 && !full && (
          <div className="chips add-links">
            {rest.map((p) => (
              <button
                key={p.key}
                type="button"
                className="pill"
                onClick={() => { setShown((s) => [...s, p.key]); setAdded(p.key); }}
                aria-label={`Add ${p.name}`}
              >
                <Glyph paths={p.glyph} size={14} /> {p.name}
              </button>
            ))}
          </div>
        )}
        {full && <span className="link-note">That’s the most you can list ({SOCIALS_MAX}). Remove one to add another.</span>}
        {problem && <span className="link-note bad" role="alert">{problem}</span>}
      </div>
    </>
  );
}
