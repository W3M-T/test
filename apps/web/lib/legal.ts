/**
 * Facts the legal pages state, in one place. Product constants come from @poddn/core; the
 * retention numbers below are proposed defaults (docs/OPERATIONAL_SCOPE.md §5 Q15) and must be
 * confirmed by counsel before launch.
 */
export {
  ANON_DAILY_LIMIT, ANON_MIN_ACCOUNT_DAYS, ANON_MIN_AGE, BRAND, HANDLE_CHANGE_COOLDOWN_DAYS, MIN_AGE,
  MODERATION_SLA_HOURS, PAIRING_TTL_MINUTES, REPORT_REASONS, SAFETY_EMAIL, SUPPORT_EMAIL,
} from '@poddn/core';

export const LEGAL_DRAFT_DATE = 'December 2026 (draft)';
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
  dmcaAgent: '[Designated DMCA agent — name, address and registration number to be filled in]',
  entity: '[Legal entity name and registered address]',
  governingLaw: '[Governing law / venue — to be decided with counsel]',
} as const;

/** Third parties that process data on Poddn's behalf. */
export const PROCESSORS = [
  { name: 'Supabase', purpose: 'Database, sign-in, file storage and realtime updates' },
  { name: 'Vercel', purpose: 'Website, sharing pages, device and Alexa endpoints' },
  { name: 'Railway', purpose: 'Audio processing service (loudness levelling, waveforms, captions)' },
  { name: 'OpenAI', purpose: 'Speech-to-text transcription and automated content moderation' },
  { name: 'Anthropic', purpose: 'Suggesting titles and topics from transcripts' },
  { name: 'Expo', purpose: 'Push notification delivery and app updates' },
  { name: 'Apple / Google', purpose: 'Push notification delivery to your phone' },
  { name: 'Amazon (Alexa)', purpose: 'Only if you use the Poddn Alexa skill' },
  { name: 'Sentry', purpose: 'Crash and error reports (if enabled)' },
] as const;
