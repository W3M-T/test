/**
 * Frame for legal/trust documents: title, draft banner, date and a section index.
 * Plain anchors only (no next/link) so it renders anywhere, including tests.
 */
import type { ReactNode } from 'react';
import { LEGAL_DRAFT_DATE } from '@/lib/legal';

export const DRAFT_BANNER_TEXT = 'Draft — pending legal review. This page describes how Poddn is designed to work and will be finalized before public launch.';

export function LegalDoc({ title, intro, sections, children }: {
  title: string;
  intro?: ReactNode;
  sections?: { id: string; label: string }[];
  children: ReactNode;
}) {
  return (
    <article className="prose" data-legal-doc>
      <h1>{title}</h1>
      <p className="updated">Last updated: {LEGAL_DRAFT_DATE}</p>
      <div className="draft-banner" role="note" data-draft-banner>
        <strong>Draft</strong>
        <span>{DRAFT_BANNER_TEXT.replace(/^Draft — p/, 'P')}</span>
      </div>
      {intro}
      {sections && sections.length > 0 && (
        <nav aria-label="On this page">
          <ul className="legal-toc">
            {sections.map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.label}</a></li>)}
          </ul>
        </nav>
      )}
      {children}
    </article>
  );
}

export function H2({ id, children }: { id: string; children: ReactNode }) {
  return <h2 id={id}>{children}</h2>;
}
