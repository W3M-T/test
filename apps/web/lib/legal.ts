/**
 * Facts the legal pages state, in one place. Product constants come from @poddn/core, so the
 * policies can't drift from the product.
 */
export {
  ANON_DAILY_LIMIT, ANON_MIN_ACCOUNT_DAYS, ANON_MIN_AGE, BRAND, HANDLE_CHANGE_COOLDOWN_DAYS, MIN_AGE,
  MODERATION_SLA_HOURS, PAIRING_TTL_MINUTES, REPORT_REASONS, SAFETY_EMAIL, SUPPORT_EMAIL,
} from '@poddn/core';

/** Shown as "Last updated" on every legal page. Change it whenever a policy changes. */
export const LEGAL_UPDATED = 'December 9, 2026';
export const LEGAL = {
  /** Account deletion: public immediately; storage purged within this many days. */
  deletionPurgeDays: 30,
  /** Database backups roll off after this many days, which bounds how long deleted data can linger. */
  backupRetentionDays: 30,
  /** Content removed by moderators is kept privately for appeals and legal requests. */
  removedContentRetentionDays: 90,
  /** Reports and moderation decisions. */
  moderationRecordYears: 2,
  /** First-party product analytics. */
  analyticsRetentionMonths: 13,
  /** Server logs. */
  logRetentionDays: 30,
  /** Old @usernames keep redirecting for this long after a change. */
  handleRedirectDays: 90,
  entity: 'Pensy Group LLC',
  address: '624 Denver Avenue, Suite 300B, Tulsa, OK 74119, USA',
  governingState: 'Oklahoma',
  venue: 'Tulsa County, Oklahoma',
} as const;

/** Third parties that process data on Poddn's behalf. */
export const PROCESSORS = [
  { name: 'Supabase', purpose: 'Database, sign-in, file storage and realtime updates' },
  { name: 'Vercel', purpose: 'Website, sharing pages, device and Alexa endpoints, and an invisible bot check on sign-up and password reset (it looks at signals from your browser, not your account)' },
  { name: 'Railway', purpose: 'Audio processing (loudness levelling, waveforms, captions) and rendering share videos' },
  { name: 'Resend', purpose: 'Sending account emails (confirmation and password-reset codes) and the activity emails you choose in Settings' },
  { name: 'OpenAI', purpose: 'Speech-to-text transcription, automated content moderation, and suggesting titles, categories and tags from transcripts' },
  { name: 'Expo', purpose: 'Push notification delivery and app updates' },
  { name: 'Apple / Google / Mozilla / Microsoft', purpose: 'Push notification delivery to your phone or browser (through the browser maker’s push service), and Sign in with Apple / Google if you choose it' },
  { name: 'Amazon (Alexa)', purpose: 'Only if you use the Poddn Alexa skill' },
  { name: 'Sentry', purpose: 'Crash and error reports (if enabled)' },
] as const;

/**
 * Crisis lines, shown only in the Terms, the Privacy Policy and the kids' privacy and help
 * window on your own profile. Verified against each service's own site, December 2026.
 */
export interface CrisisLine {
  name: string;
  /** Who it's for, in a few words. */
  forWhom: string;
  how: { label: string; href: string }[];
  hours: string;
}

export const CRISIS_LINES: readonly CrisisLine[] = [
  { name: '988 Suicide & Crisis Lifeline', forWhom: 'thoughts of suicide, or any emotional crisis', hours: '24/7',
    how: [{ label: 'Call 988', href: 'tel:988' }, { label: 'Text 988', href: 'sms:988' }] },
  { name: 'Crisis Text Line', forWhom: 'any crisis, by text', hours: '24/7',
    how: [{ label: 'Text HOME to 741741', href: 'sms:741741?body=HOME' }] },
  { name: 'National Maternal Mental Health Hotline', forWhom: 'pregnant and new parents, and their families', hours: '24/7, English and Spanish',
    how: [{ label: 'Call or text 1-833-852-6262 (1-833-TLC-MAMA)', href: 'tel:18338526262' }] },
  { name: 'Postpartum Support International HelpLine', forWhom: 'postpartum depression and anxiety support (not for emergencies)', hours: 'volunteers reply to calls and texts',
    how: [{ label: 'Call or text 1-800-944-4773', href: 'tel:18009444773' }] },
  { name: 'Childhelp National Child Abuse Hotline', forWhom: 'if a child is being hurt, or you’re afraid you might hurt your child', hours: '24/7',
    how: [{ label: 'Call or text 1-800-422-4453', href: 'tel:18004224453' }] },
  { name: 'National Domestic Violence Hotline', forWhom: 'abuse at home', hours: '24/7',
    how: [{ label: 'Call 1-800-799-7233', href: 'tel:18007997233' }, { label: 'Text START to 88788', href: 'sms:88788?body=START' }] },
];
