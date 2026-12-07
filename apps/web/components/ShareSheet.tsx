'use client';
/**
 * Share a pod. Its owner can share or download it as a captioned vertical video (Instagram, TikTok,
 * the family group chat…) or share the link; everyone else, signed in or not, can copy or share the
 * link. The database decides who the owner is (pod_video() says 'owner_only' to anyone else). The
 * video is made by the worker; if it isn't ready yet we wait for it here.
 */
import { nameOf } from '@poddn/core';
import { useEffect, useMemo, useState } from 'react';
import { recordShare } from '@/lib/client-data';
import { canShareVideos, fetchVideoFile, type PodVideo, saveFile, videoFileName, waitForVideo } from '@/lib/share-video';
import { Sheet } from './Sheet';

export interface ShareTarget {
  id: string;
  title: string | null;
  is_anonymous: boolean;
  author: { handle?: string | null };
}

type VideoState = PodVideo | { status: 'loading' };

export function ShareSheet({ pod, onClose }: { pod: ShareTarget; onClose: () => void }) {
  const [video, setVideo] = useState<VideoState>({ status: 'loading' });
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState<'share' | 'download' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [tapAgain, setTapAgain] = useState(false);
  const shareFiles = useMemo(() => canShareVideos(), []);
  const url = typeof window === 'undefined' ? `/b/${pod.id}` : `${window.location.origin}/b/${pod.id}`;
  const name = videoFileName(pod.title, pod.id);
  const title = pod.title ?? `${nameOf(pod.author, pod.is_anonymous)} on Poddn`;

  useEffect(() => {
    const ctrl = new AbortController();
    void waitForVideo(pod.id, { signal: ctrl.signal, onStatus: (v) => { if (!ctrl.signal.aborted) setVideo(v); } }).then((v) => {
      if (ctrl.signal.aborted) return;
      setVideo(v);
      if (v.status !== 'ready') return;
      if (!shareFiles) { setPreview(v.url); return; }
      // Phones: download it now, so "Share video" opens the share sheet straight away (browsers
      // only allow it right after a tap) and the preview plays from the same bytes.
      void fetchVideoFile(v.url, name, ctrl.signal).then((f) => { setFile(f); setPreview(URL.createObjectURL(f)); }, () => { if (!ctrl.signal.aborted) setPreview(v.url); });
    });
    return () => ctrl.abort();
  }, [pod.id, name, shareFiles]);

  useEffect(() => () => { if (preview?.startsWith('blob:')) URL.revokeObjectURL(preview); }, [preview]);

  const ready = video.status === 'ready';
  // Video options only for the owner; until we know, show just the link options.
  const owner = video.status === 'ready' || video.status === 'rendering' || video.status === 'unavailable';

  async function getFile(): Promise<File | null> {
    if (file) return file;
    if (video.status !== 'ready') return null;
    const f = await fetchVideoFile(video.url, name);
    setFile(f);
    return f;
  }

  async function shareVideo() {
    setNote(null);
    setBusy('share');
    try {
      const f = await getFile();
      if (!f) return;
      await navigator.share({ files: [f], title, text: `${title} ${url}` });
      setTapAgain(false);
      void recordShare(pod.id, 'video');
    } catch (e) {
      const err = e as DOMException;
      if (err?.name === 'AbortError') return; // closed the share sheet
      // Downloading took too long for the browser to count it as part of the tap.
      if (err?.name === 'NotAllowedError') { setTapAgain(true); return; }
      setNote('Couldn’t share the video from this browser. Try Download video.');
    } finally {
      setBusy(null);
    }
  }

  async function download() {
    setNote(null);
    setBusy('download');
    try {
      const f = await getFile();
      if (!f) return;
      saveFile(f);
      setNote('Video saved. Post it anywhere — it has captions, so it works with the sound off.');
      void recordShare(pod.id, 'download');
    } catch {
      setNote('Couldn’t download the video. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  }

  async function copyLink() {
    setNote(null);
    try {
      await navigator.clipboard.writeText(url);
      setNote('Link copied.');
      void recordShare(pod.id, 'link');
    } catch {
      setNote(url);
    }
  }

  function shareLink() {
    void navigator.share({ title, url }).then(() => recordShare(pod.id, 'web'), () => {});
  }

  return (
    <Sheet title="Share this pod" onClose={onClose}>
      {owner && <div className="share-video">
        <div className="share-preview" data-state={video.status}>
          {preview ? (
            <video src={preview} muted autoPlay loop playsInline aria-label="Preview of the share video" />
          ) : (
            <span>{video.status === 'unavailable' ? 'No video' : 'Making the video…'}</span>
          )}
        </div>
        <div className="share-video-copy">
          <p style={{ margin: 0 }}><b>Share it as a video</b></p>
          <p className="muted" style={{ margin: 0 }}>
            {video.status === 'unavailable'
              ? 'A video isn’t available for this pod right now. You can still share the link.'
              : ready
                ? 'With captions, so it works with the sound off. Post it to Instagram, TikTok, Facebook or the family group chat.'
                : 'Making a captioned video of this pod. It usually takes under 30 seconds.'}
          </p>
        </div>
      </div>}
      <div className="share-buttons">
        {owner && shareFiles && (
          <button type="button" className="btn btn-primary" onClick={shareVideo} disabled={!ready || busy !== null} aria-busy={busy === 'share'}>
            {busy === 'share' ? 'Getting the video…' : tapAgain ? 'Tap to share the video' : 'Share video'}
          </button>
        )}
        {owner && (
          <button type="button" className={`btn ${shareFiles ? 'btn-glass' : 'btn-primary'}`} onClick={download} disabled={!ready || busy !== null} aria-busy={busy === 'download'}>
            {busy === 'download' ? 'Downloading…' : 'Download video'}
          </button>
        )}
        <button type="button" className={`btn ${owner ? 'btn-glass' : 'btn-primary'}`} onClick={copyLink}>Copy link</button>
        {typeof navigator !== 'undefined' && 'share' in navigator && (
          <button type="button" className="btn btn-glass" onClick={shareLink}>Share link</button>
        )}
      </div>
      <p className="muted share-note" role="status" aria-live="polite" style={{ margin: 0, minHeight: '1.4em' }}>{note}</p>
      <div className="sheet-actions">
        <button type="button" className="btn btn-glass" data-close onClick={onClose}>Done</button>
      </div>
    </Sheet>
  );
}

/** A Share button that opens the sheet (pod pages). */
export function ShareButton({ pod, className = 'btn btn-glass' }: { pod: ShareTarget; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>Share</button>
      {open && <ShareSheet pod={pod} onClose={() => setOpen(false)} />}
    </>
  );
}
