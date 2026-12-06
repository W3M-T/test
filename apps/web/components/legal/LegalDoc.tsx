/**
 * Frame for legal/trust documents: title, date and a section index.
 * Plain anchors only (no next/link) so it renders anywhere, including tests.
 */
import type { ReactNode } from 'react';
import { LEGAL_UPDATED } from '@/lib/legal';

export function LegalDoc({ title, intro, sections, children }: {
  title: string;
  intro?: ReactNode;
  sections?: { id: string; label: string }[];
  children: ReactNode;
}) {
  return (
    <article className="prose" data-legal-doc>
      <h1>{title}</h1>
      <p className="updated">Last updated: {LEGAL_UPDATED}</p>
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
