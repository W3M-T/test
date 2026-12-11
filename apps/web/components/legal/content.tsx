/**
 * Poddn legal + trust documents. Every number comes from @poddn/core or lib/legal.ts so the
 * policies can't drift from the product. Kids' privacy and getting help live in Care.tsx and
 * appear only in the Terms, the Privacy Policy and the window on your own profile.
 */
import { formatDuration, MAX_BLURB_MS } from '@poddn/core';
import {
  ANON_DAILY_LIMIT, ANON_MIN_ACCOUNT_DAYS, ANON_MIN_AGE, BRAND, HANDLE_CHANGE_COOLDOWN_DAYS, LEGAL, MIN_AGE,
  MODERATION_SLA_HOURS, PAIRING_TTL_MINUTES, PROCESSORS, REPORT_REASONS, SAFETY_EMAIL, SUPPORT_EMAIL,
} from '@/lib/legal';
import { GettingHelp, KidsPrivacy } from './Care';
import { H2, LegalDoc } from './LegalDoc';

const N = BRAND.name;
const mail = (addr: string, subject?: string) => (
  <a href={`mailto:${addr}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`}>{addr}</a>
);
const maxLength = formatDuration(MAX_BLURB_MS).replace(/:00$/, ' minutes');

// ------------------------------------------------------------------ privacy
export function PrivacyContent() {
  return (
    <LegalDoc
      title="Privacy Policy"
      intro={<p>{N} is a voice network for parents and caregivers. Your voice is personal, so this policy explains exactly what we collect, why, who helps us process it, how long we keep it, and the controls you have.</p>}
      sections={[
        { id: 'collect', label: 'What we collect' }, { id: 'use', label: 'How we use it' }, { id: 'voice', label: 'Your voice' },
        { id: 'anonymous', label: 'Anonymous posts' }, { id: 'devices', label: 'Devices & Alexa' }, { id: 'processors', label: 'Who processes it' },
        { id: 'retention', label: 'How long we keep it' }, { id: 'rights', label: 'Your rights' }, { id: 'kids', label: 'Kids’ privacy' },
        { id: 'help', label: 'Getting help' }, { id: 'contact', label: 'Contact' },
      ]}
    >
      <H2 id="collect">What we collect</H2>
      <ul>
        <li><b>Account:</b> your email address (for confirming your account and password resets), a securely hashed password, username (the only name we show; we don’t ask for your real name), optional photo, bio, website and social links, and the interests (tags) you pick, and your date of birth (used only to check you meet our minimum age; it is never shown to anyone).</li>
        <li><b>Sign in with Google or Apple (optional):</b> if you choose it, we receive an account ID and your email address from Google or Apple (Google also includes the name on your Google account; we don’t ask Apple for your name), and use them only to sign you in and link that sign-in to your {N} account. Your {N} profile still shows only your username. We don’t receive your password or access anything else in your Google or Apple account (no contacts, files, mail or calendar). With Apple’s “Hide My Email” we only get a private relay address. You can stop using it at any time by signing in with your email instead, or delete your account.</li>
        <li><b>What you post:</b> recordings (pods, voice replies, duets), the automatic transcript and captions, titles, captions, the category and tags, whether you posted anonymously, and text comments.</li>
        <li><b>How you use {N}:</b> what you listen to and for how long, pods you read with the sound off (counted separately from listens), skips, likes, saves, shares, follows, searches, reports and blocks. These signals power your feed.</li>
        <li><b>Devices:</b> when you pair glasses, a speaker or a headset we store a hashed device token and, for Alexa, the Alexa account identifier Amazon gives us. We store push-notification tokens for your phone, and the push address of each browser you turn notifications on in.</li>
        <li><b>Kept in your browser, not sent to us:</b> on the website, small first-party cookies remember whether you were last listening or recording and where you were in the pod you were hearing, so you can pick up where you left off. One more remembers whether you last had the sound on or off, and your caption size is kept in your browser’s storage. A recording you haven’t posted yet is kept in your browser’s storage until you post it, record again, log out, or after 7 days.</li>
        <li><b>How you found us:</b> on the website we count visits by the page someone lands on, the name of the site that sent them (for example google.com, never the full address) and any campaign tag in the link. We don’t set a cookie or an ID for this. The first of these is kept in your browser’s storage for 30 days, and if you sign up in that time it is saved with your account so we know which places bring people to {N}.</li>
        <li><b>Technical:</b> app version, device type, crash reports and server logs (IP address, request time) used for security and debugging.</li>
      </ul>
      <p>We don’t collect your contacts, precise location, or anything from your microphone except while you are recording or have turned on voice commands.</p>

      <H2 id="use">How we use it</H2>
      <ul>
        <li>To run the service: store and play your pods, show them to listeners, deliver notifications, and let paired devices act for you.</li>
        <li>To rank the feed. Ranking uses how people listen (completion, replays, replies, follows), the categories and tags you’re interested in, and freshness. Follower count is not a ranking input.</li>
        <li>To keep people safe: automated screening of transcripts, titles, captions, comments and profile text, plus human review of reports.</li>
        <li>To understand and improve {N} with first-party analytics stored in our own database. We don’t use third-party advertising trackers and we don’t sell or rent your personal information.</li>
        <li>Authorized {N} staff can see account details (including your email address) and activity in internal tools, only to support you, keep people safe and run the service. Staff never see your password, and your date of birth is never shown.</li>
      </ul>

      <H2 id="voice">Your voice</H2>
      <p>Recordings are levelled for volume, trimmed of silence and transcribed so every pod has captions. A voice can identify you, so we treat recordings as personal data:</p>
      <ul>
        <li>We do not create voiceprints and we do not use your voice to identify you.</li>
        <li>We don’t use your recordings or transcripts to train AI models, and our AI processors are configured so they aren’t used to train theirs.</li>
        <li>Anyone can listen to public pods. Don’t post things you wouldn’t want heard by strangers.</li>
      </ul>

      <H2 id="anonymous">Anonymous posts</H2>
      <p>Anonymous pods show “Anonymous” instead of your username to every other user. {N} still stores which account posted them. Our moderators can see the author when they review a report, and we can disclose it when the law requires (for example a valid court order) or to prevent imminent harm. Anonymous posts never appear on your profile and can’t be followed.</p>

      <H2 id="devices">Devices and Alexa</H2>
      <p>Pairing uses a 6-digit code that expires after {PAIRING_TTL_MINUTES} minutes. Once paired, a device can play your feed and like, save, follow or comment for you. Unpair any device in the app under Settings → Devices. If you use the {N} Alexa skill, Amazon processes your voice requests under Amazon’s privacy notice; we receive the request text (for example “like this”) and an Alexa account identifier, never the audio of what you said to Alexa.</p>

      <H2 id="processors">Who processes it</H2>
      <p>We use service providers that process data only on our instructions:</p>
      <table>
        <thead><tr><th>Provider</th><th>What for</th></tr></thead>
        <tbody>{PROCESSORS.map((p) => <tr key={p.name}><td>{p.name}</td><td>{p.purpose}</td></tr>)}</tbody>
      </table>
      <p>We may disclose information if required by law, to enforce our Terms, to protect someone’s safety, or as part of a merger or acquisition (with notice to you).</p>

      <H2 id="retention">How long we keep it</H2>
      <table>
        <thead><tr><th>Data</th><th>Kept</th></tr></thead>
        <tbody>
          <tr><td>Your account and posts</td><td>Until you delete them or your account</td></tr>
          <tr><td>After account deletion</td><td>Hidden immediately; files and records purged within {LEGAL.deletionPurgeDays} days; backups roll off after {LEGAL.backupRetentionDays} days</td></tr>
          <tr><td>Content removed by moderators</td><td>{LEGAL.removedContentRetentionDays} days privately (for appeals and legal requests), longer only under a legal hold</td></tr>
          <tr><td>Reports and moderation decisions</td><td>{LEGAL.moderationRecordYears} years</td></tr>
          <tr><td>Product analytics</td><td>{LEGAL.analyticsRetentionMonths} months</td></tr>
          <tr><td>Server logs</td><td>{LEGAL.logRetentionDays} days</td></tr>
          <tr><td>Old usernames</td><td>Redirect to your new one for {LEGAL.handleRedirectDays} days</td></tr>
        </tbody>
      </table>

      <H2 id="rights">Your rights and controls</H2>
      <ul>
        <li><b>Download your data:</b> in the app (Settings → Account) or at <a href="/account/export">/account/export</a>.</li>
        <li><b>Delete your account:</b> in the app (Settings → Account) or at <a href="/account/delete">/account/delete</a>.</li>
        <li><b>Correct</b> your profile anytime; <b>delete</b> any pod or comment you posted.</li>
        <li>Depending on where you live (for example under GDPR or CCPA/CPRA) you may also have the right to object, restrict processing, and complain to a data protection authority. Email {mail(SUPPORT_EMAIL, 'Privacy request')} and we’ll respond within 30 days.</li>
      </ul>

      <H2 id="kids">Kids’ privacy</H2>
      <KidsPrivacy />

      <H2 id="help">Getting help</H2>
      <GettingHelp />

      <H2 id="contact">Contact</H2>
      <p>{N} is operated by {LEGAL.entity}, {LEGAL.address}. Privacy questions: {mail(SUPPORT_EMAIL, 'Privacy question')}. We’ll post changes here and notify you in the app before material changes take effect.</p>
    </LegalDoc>
  );
}

// ------------------------------------------------------------------ terms
export function TermsContent() {
  return (
    <LegalDoc
      title="Terms of Service"
      intro={<p>These terms are an agreement between you and {LEGAL.entity} (“{N}”, “we”). By creating an account or using {N} — in the app, on the web, through Alexa, glasses or a headset — you agree to them.</p>}
      sections={[
        { id: 'eligibility', label: 'Who can use Poddn' }, { id: 'account', label: 'Your account' }, { id: 'content', label: 'Your content' },
        { id: 'rules', label: 'Rules' }, { id: 'kids', label: 'Kids’ privacy' }, { id: 'voices', label: 'Voices & AI' }, { id: 'anonymous', label: 'Anonymous posting' },
        { id: 'moderation', label: 'Moderation & appeals' }, { id: 'help', label: 'Getting help' }, { id: 'ip', label: 'Copyright' }, { id: 'ending', label: 'Ending' },
        { id: 'legal', label: 'Legal terms' },
      ]}
    >
      <H2 id="eligibility">Who can use {N}</H2>
      <p>You must be at least {MIN_AGE} years old (or older if your country requires it) and able to agree to these terms. You can’t use {N} if we’ve banned you before or if the law prohibits it.</p>

      <H2 id="account">Your account</H2>
      <ul>
        <li>You log in with your email or username and a password. Keep your password private and your email account secure: anyone with access to your email can reset your password.</li>
        <li>Usernames follow our rules (3–24 characters; reserved and brand names aren’t available) and can be changed once every {HANDLE_CHANGE_COOLDOWN_DAYS} days. We may reclaim usernames that impersonate, infringe a trademark or sit unused.</li>
        <li>You’re responsible for what happens through your account, including from devices you’ve paired.</li>
      </ul>

      <H2 id="content">Your content</H2>
      <p>You own what you post. You give {N} a worldwide, non-exclusive, royalty-free licence to host, store, transcode, transcribe, caption, translate, display, distribute and promote your content in connection with operating and improving the service (including on partner surfaces like Alexa and in share previews). This licence ends when you delete the content or your account, except for copies other people have already shared within {N}, backups that roll off on schedule, and content we must keep for legal reasons.</p>
      <p>You promise you have the rights to what you post, including the voices, music and other material in it. Pods can be up to {maxLength} long.</p>

      <H2 id="rules">Rules</H2>
      <p>Follow the <a href="/guidelines">Community Guidelines</a>. In short: no harassment, hate, threats, sexual content involving minors, sexual content without consent, promotion of self-harm, illegal activity, spam, impersonation, or infringing content. Don’t interfere with the service, scrape it, manipulate the feed (for example fake listens or coordinated accounts), or access accounts that aren’t yours.</p>

      <H2 id="kids">Your kids’ privacy</H2>
      <KidsPrivacy />

      <H2 id="voices">Voices and AI</H2>
      <ul>
        <li><b>No voice cloning or impersonation.</b> Don’t post audio that uses an AI-synthesized, cloned or edited voice of a real person, or that imitates someone to mislead listeners.</li>
        <li>Don’t use {N} content to train voice-cloning or other AI models, or to build a voiceprint of anyone.</li>
        <li>Synthetic voices are allowed only when clearly disclosed in the caption and not imitating a real person.</li>
      </ul>

      <H2 id="anonymous">Anonymous posting</H2>
      <p>Anonymous posting is a privilege for adults ({ANON_MIN_AGE}+) with accounts at least {ANON_MIN_ACCOUNT_DAYS} days old, limited to {ANON_DAILY_LIMIT} anonymous pods per day. Anonymous is not a shield: our moderators can see who posted, abuse in anonymous posts counts against your account, and you may lose the ability to post anonymously.</p>

      <H2 id="moderation">Moderation, enforcement and appeals</H2>
      <p>We use automated screening and human review. We may remove content, limit its distribution, issue warnings, suspend or ban accounts, and preserve or report content to authorities when the law requires. We aim to review reports within {MODERATION_SLA_HOURS} hours. If we take action you’ll be told why in the app; you can appeal by emailing {mail(SAFETY_EMAIL, 'Appeal')} within 30 days, and a different person will review it.</p>

      <H2 id="help">Getting help</H2>
      <GettingHelp />

      <H2 id="ip">Copyright</H2>
      <p>We respond to copyright complaints and remove infringing content. See <a href="/safety#copyright">how to send a complaint</a>. Repeat infringers lose their accounts.</p>

      <H2 id="ending">Ending</H2>
      <p>You can delete your account anytime in the app or at <a href="/account/delete">/account/delete</a>. We may suspend or end access if you break these terms or create risk for others, with notice where reasonable.</p>

      <H2 id="legal">Legal terms</H2>
      <ul>
        <li>{N} is provided “as is”. To the extent the law allows, we disclaim implied warranties and aren’t liable for indirect or consequential damages; our total liability is limited to the greater of $100 or what you paid us in the last 12 months.</li>
        <li>You’ll indemnify us for claims arising from content you post or your violation of these terms.</li>
        <li>These terms are governed by the laws of the State of {LEGAL.governingState}, without regard to its conflict-of-law rules. Any dispute will be resolved only in the state or federal courts located in {LEGAL.venue}, and you and we consent to their jurisdiction. If the law where you live gives you the right to bring a claim in your local courts, these terms don’t take that away.</li>
        <li>We’ll give notice in the app before material changes. Continuing to use {N} after they take effect means you accept them.</li>
        <li>Apple, Google and Amazon aren’t parties to these terms and have no responsibility for {N}.</li>
      </ul>
      <p>Questions: {mail(SUPPORT_EMAIL, 'Terms question')}. Legal notices: {LEGAL.entity}, {LEGAL.address}.</p>
    </LegalDoc>
  );
}

// ------------------------------------------------------------------ community guidelines
export function GuidelinesContent() {
  return (
    <LegalDoc
      title="Community Guidelines"
      intro={<p>{N} works because people say what they actually think. Disagreement is welcome; cruelty isn’t. These rules apply to pods, voice replies, duets, comments, usernames, profile photos, bios and profile links — named or anonymous.</p>}
      sections={[
        { id: 'respect', label: 'Respect people' }, { id: 'safety', label: 'Safety' }, { id: 'honest', label: 'Be real' },
        { id: 'sensitive', label: 'Sensitive content' }, { id: 'anonymous', label: 'Anonymous' }, { id: 'enforcement', label: 'Enforcement' },
      ]}
    >
      <H2 id="respect">Respect people</H2>
      <ul>
        <li><b>No harassment or bullying:</b> no targeted insults, pile-ons, sharing someone’s private information (doxxing), or wishing harm on anyone.</li>
        <li><b>No hate:</b> no attacks on people based on race, ethnicity, national origin, religion, caste, sexual orientation, sex, gender identity, disability or serious disease, and no hateful slurs or symbols.</li>
        <li><b>Talk about ideas, not targets.</b> “I think this policy is wrong” is fine. Recording a rant about a named private person is not.</li>
      </ul>

      <H2 id="safety">Safety</H2>
      <ul>
        <li><b>No threats or incitement to violence,</b> and no glorifying violent extremists or attacks.</li>
        <li><b>Zero tolerance for child sexual exploitation.</b> Any sexualization of minors is removed, the account is banned, and we report it to the National Center for Missing &amp; Exploited Children (NCMEC).</li>
        <li><b>No promotion of suicide, self-harm or eating disorders.</b> Talking about your own struggles is allowed and matters.</li>
        <li><b>No illegal activity</b> or sale of regulated goods (drugs, weapons, counterfeit items).</li>
      </ul>

      <H2 id="honest">Be real</H2>
      <ul>
        <li><b>Be yourself.</b> No impersonating people, brands or organizations, and no AI-cloned or synthesized voices of real people.</li>
        <li><b>No spam or manipulation:</b> no fake listens, follow-for-follow rings, mass-posting the same pitch, or misleading links.</li>
        <li><b>No harmful misinformation</b> that could cause real-world harm (for example false health claims, or false claims about how to vote).</li>
        <li><b>Respect copyright:</b> don’t post music, audio or recordings you don’t have the right to share.</li>
      </ul>

      <H2 id="sensitive">Sensitive content</H2>
      <p>No sexually explicit content. Mature topics (relationships, health, politics, faith) are welcome when discussed thoughtfully. Graphic descriptions of violence should have a clear purpose such as news or education.</p>

      <H2 id="anonymous">Anonymous posting</H2>
      <p>Anonymous pods exist so people can share hard things safely — not to attack others. They follow every rule above, our moderators can see who posted them, and abuse in an anonymous post counts against your account. Available to people {ANON_MIN_AGE}+ with accounts at least {ANON_MIN_ACCOUNT_DAYS} days old, up to {ANON_DAILY_LIMIT} per day.</p>

      <H2 id="enforcement">How we enforce</H2>
      <p>Depending on severity and history we may remove content, limit how far it spreads, warn you, suspend you (for example 1–90 days) or ban you. Severe violations (child safety, credible threats) mean an immediate ban. You’ll be told what happened and why, and you can appeal at {mail(SAFETY_EMAIL, 'Appeal')}. See <a href="/safety">Safety</a> for how to report.</p>
    </LegalDoc>
  );
}

// ------------------------------------------------------------------ safety center
export function SafetyContent() {
  return (
    <LegalDoc
      title="Safety on Poddn"
      intro={<p>How to report and block, and how we handle the most serious cases.</p>}
      sections={[
        { id: 'report', label: 'Report' }, { id: 'block', label: 'Block' },
        { id: 'anonymous', label: 'Anonymous posts' }, { id: 'csam', label: 'Child safety' }, { id: 'law', label: 'Law enforcement' }, { id: 'copyright', label: 'Copyright' },
      ]}
    >
      <H2 id="report">Report something</H2>
      <p>Use the <b>⋯</b> menu on any pod, comment or profile and choose <b>Report</b>. Reports are confidential — the person you report isn’t told who reported them. You can report for:</p>
      <ul>{REPORT_REASONS.map((r) => <li key={r.id}>{r.label}</li>)}</ul>
      <p>Child safety, self-harm and violent threats jump to the front of the queue. We aim to review every report within {MODERATION_SLA_HOURS} hours. Can’t use the app? Email {mail(SAFETY_EMAIL, 'Report')} with the link.</p>

      <H2 id="block">Block someone</H2>
      <p>Blocking hides their posts and comments from you, stops them following you or replying to you, and removes existing follows both ways. They aren’t notified. You can unblock anytime in Settings → Blocked accounts. You can also block an anonymous author from their post — you’ll stop hearing their anonymous pods without ever learning who they are.</p>

      <H2 id="anonymous">Anonymous posts and accountability</H2>
      <p>Anonymous posts hide the author from other users, not from {N}. Moderators can see who posted when reviewing a report, and we may disclose an author’s identity in response to valid legal process or to prevent imminent harm.</p>

      <H2 id="csam">Child safety</H2>
      <p>We have zero tolerance for child sexual abuse material (CSAM) or any sexualization of minors. Such content is removed, the account is permanently banned, the material is preserved as required by law, and we report it to the National Center for Missing &amp; Exploited Children (NCMEC). Report it in the app with “Child safety” or email {mail(SAFETY_EMAIL, 'URGENT child safety')}. Never download or re-share it, even to report it.</p>

      <H2 id="law">Law enforcement requests</H2>
      <p>We require valid legal process to disclose user information, except in emergencies involving imminent risk of death or serious injury. Send requests to {mail(SAFETY_EMAIL, 'Law enforcement request')}. We notify users of requests where legally permitted.</p>

      <H2 id="copyright">Copyright complaints</H2>
      <p>If you believe content on {N} infringes your copyright, email {mail(SAFETY_EMAIL, 'Copyright complaint')} or write to {LEGAL.entity}, {LEGAL.address}. Include:</p>
      <ol>
        <li>Your physical or electronic signature.</li>
        <li>Identification of the copyrighted work.</li>
        <li>The link to the pod or profile you’re reporting.</li>
        <li>Your contact information.</li>
        <li>A statement that you have a good-faith belief the use isn’t authorized by the owner, its agent or the law.</li>
        <li>A statement, under penalty of perjury, that the notice is accurate and you’re authorized to act for the owner.</li>
      </ol>
      <p>If your content was removed by mistake, email the same address to ask us to review it. Accounts with repeated infringement are terminated.</p>
    </LegalDoc>
  );
}

// ------------------------------------------------------------------ support
export function SupportContent() {
  return (
    <LegalDoc
      title="Support"
      intro={<p>Most things are fixable in a minute. If not, we’re a short email away.</p>}
      sections={[
        { id: 'signin', label: 'Signing in' }, { id: 'posting', label: 'Posting' }, { id: 'devices', label: 'Devices' },
        { id: 'account', label: 'Your account' }, { id: 'contact', label: 'Contact us' },
      ]}
    >
      <H2 id="signin">Signing in</H2>
      <ul>
        <li>Log in with your email or username and your password.</li>
        <li>Forgot it? Choose “Forgot password?” and we email a 6-digit code to set a new one. It can take a minute; check spam and promotions folders.</li>
        <li>Codes expire after an hour. Request a new one if it’s been a while.</li>
      </ul>
      <H2 id="posting">Posting</H2>
      <ul>
        <li>After you post, your pod shows “Processing…” while we level the volume and add captions — usually under a minute.</li>
        <li>Some posts are held for a quick human review before they go live. You’ll get a notification either way.</li>
        <li>Usernames can be changed once every {HANDLE_CHANGE_COOLDOWN_DAYS} days in Edit profile.</li>
      </ul>
      <H2 id="devices">Glasses, Alexa and headsets</H2>
      <ul>
        <li>Earbuds and Bluetooth glasses need no setup: use next / previous to move through pods.</li>
        <li>For Alexa say “Alexa, ask {N} to link my account”, then enter the code at <a href="/link">/link</a> or in the app under Settings → Devices. Codes last {PAIRING_TTL_MINUTES} minutes.</li>
      </ul>
      <H2 id="account">Your account</H2>
      <ul>
        <li><a href="/account/export">Download your data</a> · <a href="/account/delete">Delete your account</a></li>
        <li>Reporting and blocking: see <a href="/safety">Safety</a>. Rules: <a href="/guidelines">Community Guidelines</a>.</li>
      </ul>
      <H2 id="contact">Contact us</H2>
      <p>General help: {mail(SUPPORT_EMAIL, 'Help')}. Safety, appeals and legal: {mail(SAFETY_EMAIL)}. Include your @username and the app version (Settings → About) so we can help faster.</p>
    </LegalDoc>
  );
}
