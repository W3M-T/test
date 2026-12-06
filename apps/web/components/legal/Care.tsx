/**
 * Kids' privacy and getting help. Shown in exactly three places, by design: the Terms, the
 * Privacy Policy and the window on your own profile page (CareNotice). Nowhere else.
 * Plain markup (no client hooks) so the legal pages render it on the server.
 */
import { ANON_MIN_AGE, BRAND, CRISIS_LINES, MIN_AGE, SAFETY_EMAIL } from '@/lib/legal';

const N = BRAND.name;

export function KidsPrivacy() {
  return (
    <div data-care="kids">
      <p>{N} is for parents and caregivers. It isn’t made for kids.</p>
      <ul>
        <li>
          <b>{MIN_AGE} and up only.</b> You must be at least {MIN_AGE} to have an account ({ANON_MIN_AGE}+ to post anonymously). We don’t knowingly
          collect information from anyone under {MIN_AGE}. If we learn an account belongs to someone under {MIN_AGE}, we delete it. Think a child
          has an account? Email <a href={`mailto:${SAFETY_EMAIL}?subject=${encodeURIComponent('Underage account')}`}>{SAFETY_EMAIL}</a>.
        </li>
      </ul>
      <p><b>When you talk about your kids, protect their privacy.</b> Public pods can be heard and shared by anyone, and your kids will grow up. On {N}:</p>
      <ul>
        <li>Use a first name or a nickname, never a child’s full name.</li>
        <li>Don’t say where a child goes to school, daycare or camp, what team they play on, or where you live.</li>
        <li>Don’t share a child’s diagnosis or other health details together with anything that could identify them.</li>
        <li>Don’t post recordings of other families’ children.</li>
      </ul>
      <p>
        We remove pods that identify a child or share a child’s private details, and it counts against your account. If it’s something you’d
        rather your child never heard, leave out the details or post anonymously.
      </p>
    </div>
  );
}

export function GettingHelp() {
  return (
    <div data-care="help">
      <p>{N} is a community, not an emergency or medical service. Nobody is listening in real time, so please don’t use a pod to ask for urgent help.</p>
      <p className="callout urgent"><b>If anyone is in immediate danger, call 911</b> (or your local emergency number).</p>
      <ul className="crisis-lines">
        {CRISIS_LINES.map((l) => (
          <li key={l.name}>
            <b>{l.name}</b>: {l.forWhom}.{' '}
            {l.how.map((h, i) => (
              <span key={h.href}>{i > 0 && ' · '}<a href={h.href}>{h.label}</a></span>
            ))}{' '}
            <span className="hours">({l.hours})</span>
          </li>
        ))}
      </ul>
      <p>
        Outside the US, find a helpline at <a href="https://findahelpline.com" rel="noopener noreferrer">findahelpline.com</a>. If a pod makes you
        worried that someone is in danger, report it (⋯ → Report), and call emergency services if it’s urgent.
      </p>
    </div>
  );
}
