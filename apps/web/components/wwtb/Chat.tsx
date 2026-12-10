'use client';
/**
 * WWTB team chat: one ongoing room for the roster, history kept. Your messages on the right, the
 * team's on the left; replies, emoji reactions, up to 4 photos, link previews, messages about a
 * topic ("Discuss" on a board card), board activity lines and AI catch-up summaries.
 *
 * Kept in step by polling (every 4 s while the tab is visible): the database returns whatever is
 * new or changed since the last look, and the list merges it by id.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { browserSupabase } from '@/lib/client-data';
import {
  buildRows, deletedText, EMOJI, isEmojiOnly, lastId, linkify, listNames, MAX_BODY, MAX_PHOTOS, mergeMessages, photoBox, QUICK_REACTIONS, seenBy, snippet, timeLabel,
  withoutHidden,
} from '@/lib/wwtb/chat';
import { PhotoError, removePhotos, signedUrls, uploadPhoto } from '@/lib/wwtb/chat-photos';
import { embedFor, type Embed } from '@/lib/wwtb/embeds';
import type { ChatImage, ChatMessage, ChatPage, ChatRead } from '@/lib/wwtb/types';
import { Avatar } from './bits';
import { cachedValue, rememberValue } from '@/lib/wwtb/cache';
import { cacheKey, errorText, useWwtb } from './context';
import { Shell } from './Shell';

const POLL_MS = 4000;

/** Lets the tab badge know the unread count changed. */
export function announceUnread(n: number) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('wwtb:unread', { detail: n }));
}

// ------------------------------------------------------------------ icons
const Svg = ({ children, size = 20 }: { children: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
const IconSmile = () => <Svg><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8" /><path d="M9 9.5h.01M15 9.5h.01" /></Svg>;
const IconPhoto = () => <Svg><rect x="3" y="4.5" width="18" height="15" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m21 16-4.5-4.5L8 20" /></Svg>;
const IconSend = () => <Svg><path d="M5 12h13" /><path d="m12 5 7 7-7 7" /></Svg>;
const IconReply = () => <Svg size={16}><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 6 6v4" /></Svg>;
const IconX = ({ size = 16 }: { size?: number }) => <Svg size={size}><path d="M18 6 6 18M6 6l12 12" /></Svg>;
const IconDown = () => <Svg><path d="m6 9 6 6 6-6" /></Svg>;
const IconMore = () => <Svg size={18}><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></Svg>;
const IconBan = () => <Svg size={15}><circle cx="12" cy="12" r="9" /><path d="m5.6 5.6 12.8 12.8" /></Svg>;
const IconSparkle = () => (
  <Svg size={18}><path d="M12 3l1.8 4.9L19 9.7l-5.2 1.8L12 16.5l-1.8-5L5 9.7l5.2-1.8z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></Svg>
);

// ------------------------------------------------------------------ text
function RichText({ text }: { text: string }) {
  return (
    <>
      {linkify(text).map((t, i) =>
        t.kind === 'link' ? (
          <a key={i} href={t.href} target="_blank" rel="noopener noreferrer nofollow ugc" className="cl">
            {t.text}
          </a>
        ) : (
          <Fragment key={i}>{t.text}</Fragment>
        ),
      )}
    </>
  );
}

// ------------------------------------------------------------------ embeds
/** The first link in a message that can play here (lib/wwtb/embeds.ts). */
function firstEmbed(text: string): { href: string; embed: Embed } | null {
  for (const t of linkify(text)) {
    if (t.kind !== 'link') continue;
    const embed = embedFor(t.href);
    if (embed) return { href: t.href, embed };
  }
  return null;
}

export interface LinkInfo {
  title: string | null;
  /** The channel, artist or page description. */
  description: string | null;
  site: string | null;
  image: string | null;
}

/**
 * A shared video, song or podcast, the way chat apps show one: the site and channel, the title
 * (a link to the original), then the video itself. A video shows its thumbnail with a play button
 * and plays right here when tapped; the player loads only then. Song and podcast players show as
 * they are. A picture link shows the picture.
 */
export function LinkEmbed({ href, embed, info }: { href: string; embed: Embed; info: LinkInfo | null }) {
  const [on, setOn] = useState(false);
  const title = info?.title ?? null;
  if (embed.provider === 'Image') {
    return (
      <a className="cem-img" href={href} target="_blank" rel="noopener noreferrer nofollow ugc">
        <img src={embed.src} alt={title ?? 'Picture from a link'} loading="lazy" referrerPolicy="no-referrer" />
      </a>
    );
  }
  const ratio = 'ratio' in embed.shape ? embed.shape.ratio : null;
  const tall = ratio !== null ? ratio < 1 : !embed.inline;
  const site = info?.site || embed.provider;
  const byline = info?.description && info.description !== title ? info.description : null;
  const thumb = info?.image || embed.thumb || null;
  const live = embed.inline || on;
  // Before it plays, a video's box keeps its own shape (9:16 for Shorts, TikTok and Reels).
  const boxStyle = live
    ? ratio !== null ? { aspectRatio: String(ratio) } : { height: (embed.shape as { height: number }).height }
    : { aspectRatio: String(ratio ?? 9 / 16) };
  return (
    <div className={`cem${tall ? ' tall' : ''}`}>
      <div className="cem-head">
        <span className="cls">{byline ? `${site} · ${byline}` : site}</span>
        {title ? (
          <a className="cem-t" href={href} target="_blank" rel="noopener noreferrer nofollow ugc">{title}</a>
        ) : null}
      </div>
      <div className="cem-box" style={boxStyle}>
        {live ? (
          <iframe
            src={embed.src}
            title={title ? `${embed.provider}: ${title}` : embed.provider}
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture; clipboard-write"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            loading="lazy"
          />
        ) : (
          <button type="button" className="cem-cover" onClick={() => setOn(true)} aria-label={`Play ${title ? `“${title}”` : `the ${embed.provider} video`} here`}>
            {thumb ? <img src={thumb} alt="" loading="lazy" referrerPolicy="no-referrer" /> : null}
            <span className="cem-play" aria-hidden><IconPlay /></span>
          </button>
        )}
      </div>
    </div>
  );
}

const IconPlay = () => (
  <Svg size={22}><path d="M8 5v14l11-7z" fill="currentColor" stroke="none" /></Svg>
);

// ------------------------------------------------------------------ one message
interface MessageProps {
  m: ChatMessage;
  mine: boolean;
  first: boolean;
  last: boolean;
  meId: number | null;
  isAdmin: boolean;
  canPost: boolean;
  names: Map<number, string>;
  urls: Map<string, string>;
  selected: boolean;
  seen: string[] | null;
  onSelect: (id: number | null) => void;
  onReact: (m: ChatMessage, emoji: string) => void;
  onReply: (m: ChatMessage) => void;
  onEdit: (m: ChatMessage) => void;
  onDelete: (m: ChatMessage) => Promise<void>;
  onHide: (m: ChatMessage) => void;
  onJump: (id: number) => void;
  onPhoto: (url: string) => void;
  onDiscuss: (topic: { id: number; title: string }) => void;
}

function Photos({ images, urls, onPhoto }: { images: ChatImage[]; urls: Map<string, string>; onPhoto: (url: string) => void }) {
  if (images.length === 0) return null;
  const single = images.length === 1;
  return (
    <div className={`cph${single ? ' one' : ''}`}>
      {images.map((img) => {
        const url = urls.get(img.path);
        const box = single ? photoBox(img.w, img.h, 300, 340) : null;
        return (
          <button key={img.path} type="button" className="cpt" style={box ?? undefined} onClick={() => url && onPhoto(url)} aria-label="Open photo">
            {url ? <img src={url} alt="" loading="lazy" /> : <span className="sk" style={{ height: '100%', borderRadius: 0 }} />}
          </button>
        );
      })}
    </div>
  );
}

function Message(p: MessageProps) {
  const { m, mine } = p;
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!p.selected) setConfirming(false); }, [p.selected]);
  const embedded = useMemo(() => (m.body && !m.deleted ? firstEmbed(m.body) : null), [m.body, m.deleted]);

  if (m.kind === 'system') {
    return (
      <div className="csys" data-message-id={m.id}>
        <span title={new Date(m.created_at).toLocaleString()}>
          {m.body}
          {m.topic && !m.deleted ? (
            <button type="button" className="cdis" onClick={() => p.onDiscuss(m.topic!)}>
              Discuss
            </button>
          ) : null}
        </span>
      </div>
    );
  }

  if (m.kind === 'ai') {
    const status = m.deleted ? 'deleted' : m.ai?.status;
    return (
      <div className="cai-row" data-message-id={m.id}>
        <div className="ai cai">
          <div className="top">
            <span className="lb"><IconSparkle /> AI catch-up</span>
            <span className="nb">
              {m.ai?.requested_by ? `Asked by ${m.ai.requested_by}` : ''}
              {m.ai?.count ? ` · ${m.ai.count} messages` : ''}
            </span>
          </div>
          {status === 'pending' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} aria-label="Writing the summary">
              <div className="sk" /><div className="sk" style={{ width: '80%' }} /><div className="sk" style={{ width: '60%' }} />
            </div>
          ) : status === 'ready' ? (
            <p style={{ whiteSpace: 'pre-line' }}>{m.body}</p>
          ) : status === 'deleted' ? (
            <p className="t3">Summary removed.</p>
          ) : (
            <p className="t3">Summary unavailable. Tap “Catch me up” to try again.</p>
          )}
          {status !== 'pending' && (p.canPost || (p.isAdmin && !m.deleted)) ? (
            <div style={{ display: 'flex', gap: 16 }}>
              {p.canPost ? (
                <button type="button" className="btn bq sm" style={{ height: 36, padding: 0 }} onClick={() => p.onHide(m)}>
                  Delete for me
                </button>
              ) : null}
              {p.isAdmin && !m.deleted ? (
                <button type="button" className="btn bq sm" style={{ height: 36, padding: 0 }} onClick={() => void p.onDelete(m)}>
                  Remove for everyone
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  const emojiOnly = !m.deleted && m.images.length === 0 && !m.reply && isEmojiOnly(m.body);
  // "Delete for everyone": your own messages (the admin: anyone's). "Delete for me": any message, tombstones too.
  const canDelete = !m.deleted && (mine || p.isAdmin);
  const canHide = p.canPost;
  const canEdit = !m.deleted && mine;
  const hasActions = !m.deleted || canHide;
  const toggle = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('a,button,input,textarea')) return;
    if (!hasActions) return;
    p.onSelect(p.selected ? null : m.id);
  };

  return (
    <div className={`cmsg${mine ? ' me' : ''}${p.first ? ' first' : ''}${p.last ? ' last' : ''}${p.selected ? ' selected' : ''}`} data-message-id={m.id}>
      {!mine ? (
        <div className="cav">{p.first ? <Avatar name={m.member_name ?? '?'} hue={m.member_hue} size={32} /> : null}</div>
      ) : null}
      <div className="ccol">
        {!mine && p.first ? (
          <div className="cname" style={m.member_hue !== null ? { color: `hsl(${m.member_hue} 85% 72%)` } : undefined}>{m.member_name}</div>
        ) : null}
        <div className="cline">
          <div className={`cb${emojiOnly ? ' emoji' : ''}${m.deleted ? ' del' : ''}`} onClick={toggle}>
            {m.deleted ? (
              <span className="cdel"><IconBan /> {deletedText(m, p.meId)}</span>
            ) : (
              <>
                {m.reply ? (
                  <button type="button" className="cq" onClick={() => p.onJump(m.reply!.id)}>
                    <b>{m.reply.member_name}</b>
                    <span className={m.reply.deleted ? 'cdel' : undefined}>{m.reply.deleted ? <><IconBan /> This message was deleted</> : m.reply.body || (m.reply.images ? '📷 Photo' : '')}</span>
                  </button>
                ) : null}
                {m.topic ? (
                  <div className="ctp">
                    About <b>“{m.topic.title}”</b>
                  </div>
                ) : null}
                <Photos images={m.images} urls={p.urls} onPhoto={p.onPhoto} />
                {m.body && !(embedded && m.body.trim() === embedded.href) ? (
                  <div className="ctx">
                    <RichText text={m.body} />
                  </div>
                ) : null}
                {embedded ? (
                  <LinkEmbed
                    href={embedded.href}
                    embed={embedded.embed}
                    info={m.link?.status === 'ready' && m.link.url === embedded.href
                      ? { title: m.link.title, description: m.link.description, site: m.link.site, image: m.link.image ?? null }
                      : null}
                  />
                ) : null}
                {m.link?.status === 'ready' && (m.link.title || m.link.description) && !(embedded && embedded.href === m.link.url) ? (
                  <a className="clp" href={m.link.url} target="_blank" rel="noopener noreferrer nofollow ugc">
                    {m.link.site ? <span className="cls">{m.link.site}</span> : null}
                    {m.link.title ? <b>{m.link.title}</b> : null}
                    {m.link.description ? <span className="cld">{m.link.description}</span> : null}
                  </a>
                ) : null}
              </>
            )}
            <span className="cmeta">
              {m.edited_at && !m.deleted ? 'edited · ' : ''}
              <time dateTime={m.created_at} title={new Date(m.created_at).toLocaleString()}>{timeLabel(m.created_at)}</time>
            </span>
          </div>
          {hasActions ? (
            <button type="button" className="cmore" aria-label="Message actions" aria-expanded={p.selected} onClick={() => p.onSelect(p.selected ? null : m.id)}>
              <IconMore />
            </button>
          ) : null}
        </div>
        {m.reactions.length > 0 ? (
          <div className="crx">
            {m.reactions.map((r) => {
              const on = p.meId !== null && r.member_ids.includes(p.meId);
              const who = listNames(r.member_ids.map((id) => p.names.get(id) ?? 'Someone'));
              return (
                <button key={r.emoji} type="button" className={on ? 'on' : undefined} disabled={!p.canPost} aria-pressed={on}
                  title={who} aria-label={`${r.emoji} ${r.member_ids.length}: ${who}`} onClick={() => p.onReact(m, r.emoji)}>
                  {r.emoji} <span>{r.member_ids.length}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        {p.selected ? (
          <div className="cact" role="toolbar" aria-label="Message actions">
            {p.canPost && !m.deleted ? (
              <div className="cqr">
                {QUICK_REACTIONS.map((e) => (
                  <button key={e} type="button" aria-label={`React ${e}`} onClick={() => { p.onReact(m, e); p.onSelect(null); }}>{e}</button>
                ))}
              </div>
            ) : null}
            {confirming ? (
              <div className="cbtns cdelask" role="group" aria-label="Delete message">
                <span className="t3" style={{ fontSize: 13.5, width: '100%' }}>{m.deleted ? 'Remove this from your chat?' : 'Delete message?'}</span>
                {canDelete ? (
                  <button type="button" className="btn bz sm" disabled={busy} onClick={async () => { setBusy(true); try { await p.onDelete(m); } finally { setBusy(false); } }}>
                    Delete for everyone
                  </button>
                ) : null}
                {canHide ? (
                  <button type="button" className={`btn ${canDelete ? 'bg' : 'bz'} sm`} disabled={busy} onClick={() => p.onHide(m)}>Delete for me</button>
                ) : null}
                <button type="button" className="btn bq sm" onClick={() => setConfirming(false)}>Cancel</button>
              </div>
            ) : (
              <div className="cbtns">
                {p.canPost && !m.deleted ? <button type="button" className="btn bg sm" onClick={() => p.onReply(m)}><IconReply /> Reply</button> : null}
                {m.body ? (
                  <button type="button" className="btn bg sm" onClick={() => { void navigator.clipboard?.writeText(m.body); p.onSelect(null); }}>Copy</button>
                ) : null}
                {canEdit && m.body !== undefined ? <button type="button" className="btn bg sm" onClick={() => p.onEdit(m)}>Edit</button> : null}
                {canDelete || canHide ? <button type="button" className="btn bz sm" onClick={() => setConfirming(true)}>Delete</button> : null}
              </div>
            )}
          </div>
        ) : null}
        {p.seen && p.seen.length > 0 ? <div className="cseen">Seen by {listNames(p.seen)}</div> : null}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ composer
interface Pending {
  key: string;
  preview: string;
  status: 'uploading' | 'ready' | 'error';
  image?: ChatImage;
  error?: string;
}

function Composer({
  sb, disabled, replyTo, topic, editing, onClearReply, onClearTopic, onCancelEdit, onSend, onSaveEdit,
}: {
  sb: SupabaseClient | null;
  disabled: boolean;
  replyTo: ChatMessage | null;
  topic: { id: number; title: string } | null;
  editing: ChatMessage | null;
  onClearReply: () => void;
  onClearTopic: () => void;
  onCancelEdit: () => void;
  onSend: (body: string, images: ChatImage[]) => Promise<boolean>;
  onSaveEdit: (m: ChatMessage, body: string) => Promise<boolean>;
}) {
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<Pending[]>([]);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const draftBeforeEdit = useRef('');

  useEffect(() => {
    if (editing) {
      draftBeforeEdit.current = text;
      setText(editing.body);
      requestAnimationFrame(() => area.current?.focus());
    }
    // Only when a different message starts being edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id]);
  useEffect(() => { if (replyTo || topic) area.current?.focus(); }, [replyTo, topic]);

  // Grow with the text, up to about six lines.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [text]);

  const addFiles = async (files: File[]) => {
    setError(null);
    if (!sb) return;
    const room = MAX_PHOTOS - photos.length;
    if (files.length > room) setError(`You can attach up to ${MAX_PHOTOS} photos.`);
    for (const file of files.slice(0, Math.max(room, 0))) {
      const key = crypto.randomUUID();
      const preview = URL.createObjectURL(file);
      setPhotos((ps) => [...ps, { key, preview, status: 'uploading' }]);
      try {
        const image = await uploadPhoto(sb, file);
        setPhotos((ps) => ps.map((x) => (x.key === key ? { ...x, status: 'ready', image } : x)));
      } catch (e) {
        const msg = e instanceof PhotoError ? e.message : 'The photo didn’t upload. Try again.';
        setPhotos((ps) => ps.map((x) => (x.key === key ? { ...x, status: 'error', error: msg } : x)));
      }
    }
  };

  const removePhoto = (key: string) => {
    setPhotos((ps) => {
      const x = ps.find((p) => p.key === key);
      if (x) {
        URL.revokeObjectURL(x.preview);
        if (x.image && sb) void removePhotos(sb, [x.image.path]);
      }
      return ps.filter((p) => p.key !== key);
    });
  };

  const uploading = photos.some((p) => p.status === 'uploading');
  const ready = photos.filter((p) => p.status === 'ready' && p.image).map((p) => p.image!);
  const canSend = !disabled && !sending && !uploading && (editing ? text.trim().length > 0 || editing.images.length > 0 : text.trim().length > 0 || ready.length > 0);

  const submit = async () => {
    if (!canSend) return;
    setSending(true);
    setError(null);
    try {
      if (editing) {
        if (await onSaveEdit(editing, text)) setText(draftBeforeEdit.current);
      } else if (await onSend(text, ready)) {
        photos.forEach((p) => URL.revokeObjectURL(p.preview));
        setPhotos([]);
        setText('');
        setEmojiOpen(false);
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSending(false);
      area.current?.focus();
    }
  };

  const insertEmoji = (e: string) => {
    const el = area.current;
    if (!el) { setText((t) => t + e); return; }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const next = text.slice(0, start) + e + text.slice(end);
    setText(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + e.length, start + e.length); });
  };

  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

  return (
    <div className="ccomp">
      {editing ? (
        <div className="cban">
          <span><b>Editing</b> {snippet(editing.body, 80)}</span>
          <button type="button" aria-label="Cancel editing" onClick={() => { setText(draftBeforeEdit.current); onCancelEdit(); }}><IconX /></button>
        </div>
      ) : null}
      {!editing && replyTo ? (
        <div className="cban">
          <span><IconReply /> Replying to <b>{replyTo.member_name ?? 'WWTB'}</b> <span className="t3">{snippet(replyTo.body || (replyTo.images.length ? '📷 Photo' : ''), 70)}</span></span>
          <button type="button" aria-label="Cancel reply" onClick={onClearReply}><IconX /></button>
        </div>
      ) : null}
      {!editing && topic ? (
        <div className="cban">
          <span>About <b>“{snippet(topic.title, 70)}”</b></span>
          <button type="button" aria-label="Not about this topic" onClick={onClearTopic}><IconX /></button>
        </div>
      ) : null}
      {photos.length > 0 && !editing ? (
        <div className="cprev">
          {photos.map((p) => (
            <div key={p.key} className={`cpv ${p.status}`} title={p.error}>
              <img src={p.preview} alt="" />
              {p.status === 'uploading' ? <span className="spin" aria-label="Uploading" /> : null}
              {p.status === 'error' ? <span className="cpe">!</span> : null}
              <button type="button" aria-label="Remove photo" onClick={() => removePhoto(p.key)}><IconX size={14} /></button>
            </div>
          ))}
        </div>
      ) : null}
      {error || photos.some((p) => p.error) ? (
        <div className="cerr" role="alert">{error ?? photos.find((p) => p.error)?.error}</div>
      ) : null}
      {emojiOpen ? (
        <div className="cemo gl" role="dialog" aria-label="Emoji">
          {EMOJI.map((e) => (
            <button key={e} type="button" onClick={() => insertEmoji(e)} aria-label={e}>{e}</button>
          ))}
        </div>
      ) : null}
      <div className="cbar">
        <button type="button" className="cic" aria-label="Emoji" aria-expanded={emojiOpen} disabled={disabled} onClick={() => setEmojiOpen((o) => !o)}><IconSmile /></button>
        {!editing ? (
          <button type="button" className="cic" aria-label="Add photos" disabled={disabled || photos.length >= MAX_PHOTOS || !sb} onClick={() => fileInput.current?.click()}><IconPhoto /></button>
        ) : null}
        <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => { void addFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
        <label className="sr" htmlFor="wwtb-chat-input">Message</label>
        <textarea
          id="wwtb-chat-input"
          ref={area}
          className="cin"
          rows={1}
          maxLength={MAX_BODY}
          placeholder={disabled ? 'Read only' : 'Message the team'}
          disabled={disabled}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !coarse && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
            if (e.key === 'Escape') {
              if (editing) { setText(draftBeforeEdit.current); onCancelEdit(); }
              else if (replyTo) onClearReply();
              setEmojiOpen(false);
            }
          }}
          onPaste={(e) => {
            const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
            if (files.length && !editing) { e.preventDefault(); void addFiles(files); }
          }}
        />
        <button type="button" className="csend" aria-label={editing ? 'Save edit' : 'Send'} disabled={!canSend} onClick={() => void submit()}>
          {editing ? 'Save' : <IconSend />}
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the screen
function topicFromUrl(): number | null {
  try {
    const url = new URL(window.location.href);
    const raw = url.searchParams.get('topic');
    if (!raw) return null;
    url.searchParams.delete('topic');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    const n = Number(raw);
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

interface ChatSnapshot {
  page: Omit<ChatPage, 'messages' | 'reads' | 'now'>;
  messages: ChatMessage[];
  reads: ChatRead[];
  urls: Map<string, string>;
}

export function ChatScreen() {
  const { api, me, base, signOut } = useWwtb();
  const sb = useMemo(() => browserSupabase(), []);
  // Back on the chat: show what was here a moment ago while the first load refreshes it.
  const snapKey = cacheKey(me, 'chat');
  const [snap] = useState(() => cachedValue<ChatSnapshot>(snapKey));
  const [page, setPage] = useState<Omit<ChatPage, 'messages' | 'reads' | 'now'> | null>(snap?.page ?? null);
  const [messages, setMessages] = useState<ChatMessage[]>(snap?.messages ?? []);
  const [reads, setReads] = useState<ChatRead[]>(snap?.reads ?? []);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [unreadAfter, setUnreadAfter] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [topic, setTopic] = useState<{ id: number; title: string } | null>(null);
  const [urls, setUrls] = useState<Map<string, string>>(snap?.urls ?? new Map());
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [newBelow, setNewBelow] = useState(0);
  const [olderBusy, setOlderBusy] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [flash, setFlash] = useState<number | null>(null);

  const list = useRef<HTMLDivElement>(null);
  const since = useRef<string | null>(null);
  const atBottom = useRef(true);
  const myRead = useRef(0);
  const keepOffset = useRef<number | null>(null);
  const firstScroll = useRef(true);
  const msgsRef = useRef<ChatMessage[]>([]);
  msgsRef.current = messages;
  /** Hidden with "Delete for me" here or on another device: kept out of every merge. */
  const hidden = useRef<Set<number>>(new Set());
  const hasMoreRef = useRef(false);
  hasMoreRef.current = page?.has_more ?? false;

  const meId = page?.me.member_id ?? me.memberId;
  const canPost = meId !== null;
  const names = useMemo(() => new Map((page?.members ?? []).map((m) => [m.id, m.name])), [page?.members]);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = list.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  const markRead = useCallback(async () => {
    const id = lastId(msgsRef.current);
    if (!canPost || id <= myRead.current || document.visibilityState !== 'visible' || !atBottom.current) return;
    myRead.current = id;
    try {
      announceUnread(await api.chatRead(id));
    } catch {
      // next look tries again
    }
  }, [api, canPost]);

  useEffect(() => {
    if (page) rememberValue<ChatSnapshot>(snapKey, { page, messages, reads, urls });
  }, [snapKey, page, messages, reads, urls]);

  // First load.
  const load = useCallback(async () => {
    try {
      const p = await api.chat(null, 50);
      setPage({ me: p.me, members: p.members, has_more: p.has_more, last_read_id: p.last_read_id });
      setMessages(withoutHidden(p.messages, hidden.current));
      setReads(p.reads);
      since.current = p.now;
      myRead.current = p.last_read_id;
      setUnreadAfter(lastId(p.messages) > p.last_read_id ? p.last_read_id : null);
      setLoadError(null);
    } catch (e) {
      setLoadError(errorText(e));
    }
  }, [api]);

  useEffect(() => {
    void load();
    const t = topicFromUrl();
    if (t) {
      void api.board().then((b) => {
        const found = b.topics.find((x) => x.id === t);
        setTopic({ id: t, title: found?.title ?? 'this topic' });
      }).catch(() => setTopic({ id: t, title: 'this topic' }));
    }
  }, [api, load]);

  // Keep in step.
  const poll = useCallback(async () => {
    if (!since.current) return;
    try {
      const u = await api.chatUpdates(since.current);
      since.current = u.now;
      setReads(u.reads);
      if (u.hidden?.length) {
        for (const id of u.hidden) hidden.current.add(id);
        setMessages((cur) => withoutHidden(cur, hidden.current));
        setSelected((s) => (s !== null && hidden.current.has(s) ? null : s));
      }
      if (u.messages.length) {
        const before = lastId(msgsRef.current);
        const freshFromOthers = u.messages.filter((m) => m.id > before && m.member_id !== meId).length;
        setMessages((cur) => withoutHidden(mergeMessages(cur, u.messages), hidden.current));
        if (freshFromOthers) {
          if (atBottom.current) requestAnimationFrame(() => scrollToBottom(true));
          else setNewBelow((n) => n + freshFromOthers);
        }
      }
    } catch {
      // a missed look is fine: the next one catches up (with overlap)
    }
  }, [api, meId, scrollToBottom]);

  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible') void poll(); }, POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') { void poll(); void markRead(); } };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, [poll, markRead]);

  useEffect(() => { void markRead(); }, [messages, markRead]);

  // Signed links for any photos not yet linked.
  useEffect(() => {
    if (!sb) return;
    const paths = messages.flatMap((m) => m.images.map((i) => i.path)).filter((p) => !urls.has(p));
    if (paths.length === 0) return;
    let live = true;
    void signedUrls(sb, paths).then((got) => {
      if (live && got.size) setUrls((cur) => new Map([...cur, ...got]));
    });
    return () => { live = false; };
  }, [messages, sb, urls]);

  // Scrolling: start at the first unread (or the bottom); keep place when older history loads.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || messages.length === 0) return;
    if (keepOffset.current !== null) {
      el.scrollTop = el.scrollHeight - keepOffset.current;
      keepOffset.current = null;
      return;
    }
    if (firstScroll.current) {
      firstScroll.current = false;
      const marker = el.querySelector('.cunread');
      if (marker) (marker as HTMLElement).scrollIntoView({ block: 'center' });
      else el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  const loadOlder = useCallback(async (): Promise<boolean> => {
    if (olderBusy || !hasMoreRef.current) return false;
    const first = msgsRef.current[0];
    if (!first) return false;
    setOlderBusy(true);
    try {
      const p = await api.chat(first.id, 50);
      if (list.current) keepOffset.current = list.current.scrollHeight - list.current.scrollTop;
      setMessages((cur) => withoutHidden(mergeMessages(cur, p.messages), hidden.current));
      setPage((pg) => (pg ? { ...pg, has_more: p.has_more } : pg));
      hasMoreRef.current = p.has_more;
      return p.messages.length > 0;
    } catch (e) {
      setActionError(errorText(e));
      return false;
    } finally {
      setOlderBusy(false);
    }
  }, [api, olderBusy]);

  const onScroll = () => {
    const el = list.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    atBottom.current = bottom;
    if (bottom) { setNewBelow(0); void markRead(); }
    if (el.scrollTop < 120 && hasMoreRef.current && !olderBusy) void loadOlder();
  };

  const jumpTo = useCallback(async (id: number) => {
    for (let i = 0; i < 20; i++) {
      const node = list.current?.querySelector(`[data-message-id="${id}"]`);
      if (node) {
        (node as HTMLElement).scrollIntoView({ block: 'center', behavior: 'smooth' });
        setFlash(id);
        setTimeout(() => setFlash((f) => (f === id ? null : f)), 1600);
        return;
      }
      if (!(await loadOlder())) break;
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    }
    setActionError('That message is too far back to find.');
  }, [loadOlder]);

  // ------------------------------------------------------------------ actions
  const run = async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    setActionError(null);
    try {
      return await fn();
    } catch (e) {
      setActionError(errorText(e));
      return null;
    }
  };
  /** For calls that return nothing (the database answers null): true when it worked. */
  const attempt = async (fn: () => Promise<unknown>): Promise<boolean> => {
    setActionError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setActionError(errorText(e));
      return false;
    }
  };

  const send = async (body: string, images: ChatImage[]) => {
    setActionError(null);
    const m = await api.chatSend(body, replyTo?.id ?? null, topic?.id ?? null, images);
    setMessages((cur) => mergeMessages(cur, [m]));
    myRead.current = Math.max(myRead.current, m.id);
    setUnreadAfter(null);
    setReplyTo(null);
    setTopic(null);
    atBottom.current = true;
    requestAnimationFrame(() => scrollToBottom(true));
    return true;
  };

  const saveEdit = async (target: ChatMessage, body: string) => {
    setActionError(null);
    const m = await api.chatEdit(target.id, body);
    setMessages((cur) => mergeMessages(cur, [m]));
    setEditing(null);
    return true;
  };

  const react = (m: ChatMessage, emoji: string) => {
    if (meId === null) return;
    // Shown at once; the next look brings the real state.
    setMessages((cur) => cur.map((x) => {
      if (x.id !== m.id) return x;
      const has = x.reactions.find((r) => r.emoji === emoji);
      const mine = has?.member_ids.includes(meId);
      let reactions = x.reactions.map((r) => (r.emoji !== emoji ? r : { ...r, member_ids: mine ? r.member_ids.filter((i) => i !== meId) : [...r.member_ids, meId] }));
      if (!has) reactions = [...reactions, { emoji, member_ids: [meId] }];
      return { ...x, reactions: reactions.filter((r) => r.member_ids.length > 0) };
    }));
    void run(() => api.chatReact(m.id, emoji)).then(() => poll());
  };

  const remove = async (m: ChatMessage) => {
    if (!(await attempt(() => api.chatDelete(m.id)))) return;
    if (sb && m.member_id === meId && m.images.length) void removePhotos(sb, m.images.map((i) => i.path));
    setSelected(null);
    await poll();
  };

  // "Delete for me": gone at once; put back if the database says no.
  const hide = (m: ChatMessage) => {
    hidden.current.add(m.id);
    setMessages((cur) => withoutHidden(cur, hidden.current));
    setSelected(null);
    if (replyTo?.id === m.id) setReplyTo(null);
    if (editing?.id === m.id) setEditing(null);
    void attempt(() => api.chatHide(m.id)).then((ok) => {
      if (ok) return;
      hidden.current.delete(m.id);
      setMessages((cur) => mergeMessages(cur, [m]));
    });
  };

  const summarize = async () => {
    setSummarizing(true);
    const m = await run(() => api.chatSummarize());
    setSummarizing(false);
    if (m) {
      setMessages((cur) => mergeMessages(cur, [m]));
      atBottom.current = true;
      requestAnimationFrame(() => scrollToBottom(true));
    }
  };

  // ------------------------------------------------------------------ render
  const rows = useMemo(() => buildRows(messages, { unreadAfter, meId }), [messages, unreadAfter, meId]);
  const myLast = useMemo(() => [...messages].reverse().find((m) => m.kind === 'text' && m.member_id === meId && !m.deleted)?.id ?? null, [messages, meId]);
  const members = page?.members ?? [];

  return (
    <Shell base={base} name={me.name} hue={me.hue} email={me.email} isAdmin={me.isAdmin} active="chat" onSignOut={signOut} fill>
      <div className="chat">
        <div className="chd">
          <div style={{ minWidth: 0 }}>
            <h1 className="cht">Team chat</h1>
            <div className="chs">
              <span className="cstack" aria-hidden="true">
                {members.slice(0, 6).map((m) => <Avatar key={m.id} name={m.name} hue={m.hue} size={22} />)}
              </span>
              <span className="t3">{members.map((m) => m.name).join(', ')}</span>
            </div>
          </div>
          {canPost ? (
            <button type="button" className="btn bg sm" onClick={() => void summarize()} disabled={summarizing || messages.length === 0}>
              <IconSparkle /> <span className="cfull">Catch me up</span><span className="cshort">Catch up</span>
            </button>
          ) : null}
        </div>

        <div className="clist" ref={list} onScroll={onScroll} aria-live="polite" aria-relevant="additions">
          {page === null ? (
            loadError ? (
              <div className="cempty"><div className="nt err">{loadError}</div><button type="button" className="btn bg sm" onClick={() => void load()}>Try again</button></div>
            ) : (
              <div className="cempty t3">Loading the chat…</div>
            )
          ) : (
            <>
              {page.has_more ? (
                <div className="csys"><button type="button" className="btn bq sm" disabled={olderBusy} onClick={() => void loadOlder()}>{olderBusy ? 'Loading…' : 'Earlier messages'}</button></div>
              ) : messages.length > 0 ? (
                <div className="csys"><span>This is the start of the team chat.</span></div>
              ) : null}
              {messages.length === 0 ? (
                <div className="cempty">
                  <b style={{ fontSize: 18 }}>Say hi to the team 👋</b>
                  <span className="t3">One room for all of WWTB. Share links, photos and thoughts on this week’s topics. Everything stays here.</span>
                </div>
              ) : null}
              {rows.map((r) =>
                r.kind === 'day' ? (
                  <div key={r.key} className="cday"><span>{r.label}</span></div>
                ) : r.kind === 'unread' ? (
                  <div key={r.key} className="cunread"><span>New messages</span></div>
                ) : (
                  <div key={r.key} className={flash === r.message.id ? 'cflash' : undefined}>
                    <Message
                      m={r.message}
                      mine={r.message.kind === 'text' && r.message.member_id !== null && r.message.member_id === meId}
                      first={r.first}
                      last={r.last}
                      meId={meId}
                      isAdmin={page.me.is_admin}
                      canPost={canPost}
                      names={names}
                      urls={urls}
                      selected={selected === r.message.id}
                      seen={r.message.id === myLast ? seenBy(r.message.id, reads, members, meId) : null}
                      onSelect={setSelected}
                      onReact={react}
                      onReply={(m) => { setReplyTo(m); setEditing(null); setSelected(null); }}
                      onEdit={(m) => { setEditing(m); setReplyTo(null); setSelected(null); }}
                      onDelete={remove}
                      onHide={hide}
                      onJump={(id) => void jumpTo(id)}
                      onPhoto={setLightbox}
                      onDiscuss={(t) => { setTopic(t); setEditing(null); }}
                    />
                  </div>
                ),
              )}
            </>
          )}
        </div>

        {newBelow > 0 ? (
          <button type="button" className="cjump" onClick={() => { scrollToBottom(true); setNewBelow(0); }}>
            <IconDown /> {newBelow} new
          </button>
        ) : null}

        {actionError ? (
          <div className="cerr cerr-top" role="alert">
            {actionError}
            <button type="button" aria-label="Dismiss" onClick={() => setActionError(null)}><IconX /></button>
          </div>
        ) : null}

        {page && !canPost ? (
          <div className="ccomp"><div className="nt">You’re reading as the admin. Link your account to the roster in Admin to post.</div></div>
        ) : (
          <Composer
            sb={sb}
            disabled={page === null}
            replyTo={replyTo}
            topic={topic}
            editing={editing}
            onClearReply={() => setReplyTo(null)}
            onClearTopic={() => setTopic(null)}
            onCancelEdit={() => setEditing(null)}
            onSend={send}
            onSaveEdit={saveEdit}
          />
        )}
      </div>

      {lightbox ? (
        <div className="clb" role="dialog" aria-label="Photo" aria-modal="true" onClick={() => setLightbox(null)}
          onKeyDown={(e) => e.key === 'Escape' && setLightbox(null)} tabIndex={-1} ref={(el) => el?.focus()}>
          <img src={lightbox} alt="" />
          <button type="button" className="rb" aria-label="Close photo" onClick={() => setLightbox(null)}><IconX size={20} /></button>
        </div>
      ) : null}
    </Shell>
  );
}
