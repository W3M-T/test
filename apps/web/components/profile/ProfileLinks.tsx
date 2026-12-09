/**
 * "Find me elsewhere": someone's website and socials, right under their bio. It answers "I love
 * what they said, where else can I find them?".
 *
 * Every link leaves Poddn, and says so: an arrow on each chip, a new tab, and
 * rel="nofollow ugc noopener noreferrer" (people's own links earn no search credit from us and
 * learn nothing about the page they came from). Only canonical https links are drawn
 * (profileLinks in @poddn/core checks them again, whatever the server sent).
 */
import { EXTERNAL_GLYPH, profileLinks, type ProfileLink } from '@poddn/core';

export const LINK_REL = 'nofollow ugc noopener noreferrer';

/** A 24×24 line icon from path data (the same data the phone app draws). */
export function Glyph({ paths, size = 18 }: { paths: readonly string[]; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {paths.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

const title = (l: ProfileLink) => (l.key === 'website' ? `Website: ${l.handle}` : `${l.name}: ${l.handle}`);

export function ProfileLinks({ profile, handle }: { profile: { website?: unknown; socials?: unknown }; handle: string }) {
  const links = profileLinks(profile);
  if (links.length === 0) return null;
  return (
    <nav className="find-me" aria-label={`Find @${handle} elsewhere`}>
      <h2>Find me elsewhere</h2>
      <ul>
        {links.map((l) => (
          <li key={l.key}>
            <a
              href={l.url}
              target="_blank"
              rel={LINK_REL}
              className={`find-chip${l.key === 'website' ? ' site' : ''}`}
              title={`${title(l)} (opens in a new tab)`}
              data-link={l.key}
            >
              <Glyph paths={l.glyph} />
              <span className="find-label">{l.label}</span>
              <span className="sr-only">{l.key === 'website' ? ', website' : `, ${l.handle}`}, opens in a new tab</span>
              <span className="find-out"><Glyph paths={EXTERNAL_GLYPH} size={14} /></span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
