'use client';
import { useId, useState } from 'react';

/** The first couple of sentences (up to ~240 characters), cut at a sentence end when there is one. */
export function transcriptPreview(text: string, maxSentences = 2, maxChars = 240): { preview: string; truncated: boolean } {
  const t = text.trim().replace(/\s+/g, ' ');
  const sentences = t.match(/[^.!?]+[.!?]+["”’)]*\s*/g) ?? [];
  let preview = sentences.slice(0, maxSentences).join('').trim();
  if (!preview || preview.length > maxChars) {
    preview = t.length > maxChars ? `${t.slice(0, maxChars).replace(/\s+\S*$/, '')}…` : t;
  }
  return { preview, truncated: preview.replace(/…$/, '').length < t.length };
}

/** A pod's transcript: a short preview with Read more / Show less. */
export function Transcript({ text }: { text: string | null }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!text) return <p className="transcript">Transcript is being prepared…</p>;
  const { preview, truncated } = transcriptPreview(text);
  return (
    <>
      <p className="transcript" id={id}>{open || !truncated ? text : preview}</p>
      {truncated && (
        <button type="button" className="mod-link" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} style={{ marginTop: 8 }}>
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </>
  );
}
