/**
 * Marketing pages: who Poddn is for (every kind of parent), how it compares, roundups, essays on
 * the human voice, and why voice. Content lives here (and in marketing-guides.ts and
 * marketing-voice.ts) as data so the pages, sitemap, llms.txt, JSON-LD and OG images all read one
 * source.
 * Facts must match the product: pod lengths (formats.ts), categories and parent tags (topics.ts),
 * follower count not ranked (ranking.ts), age and anonymous rules (safety.ts).
 * Facts about other products must come from their own listing or site, be listed in `sources`,
 * and carry the date they were checked (`checked`). Never state what you could not confirm.
 */
import { GUIDE_PAGES } from './marketing-guides';
import { VOICE_PAGES } from './marketing-voice';

export type PhotoKey =
  | 'night' | 'stroller' | 'porch' | 'pickup' | 'stairs' | 'bench' | 'backyard'
  | 'laundromat' | 'couch' | 'homework' | 'stove' | 'playground' | 'kitchen'
  | 'stoop' | 'barbershop' | 'scrubs';
export type Group = 'for' | 'vs' | 'best' | 'voice' | 'why';

/**
 * One entry in a roundup (`picks`). `good` and `weak` are both required: a roundup that only
 * praises isn't one. Poddn's own entry sets `us` and has no `url`.
 */
export interface Pick {
  name: string;
  /** The product's own site or store listing. */
  url?: string;
  /** "Best for …" */
  best: string;
  body: string[];
  good: string[];
  weak: string[];
  facts: [string, string][];
  us?: boolean;
}

/**
 * `prose` paragraphs, pick bodies and matrix notes are rich text: `[label](/path)` links and
 * `**bold**`. Everything else is plain.
 */
export type Block =
  | { type: 'compare'; title: string; them: string; rows: [string, string, string][] }
  | { type: 'points'; eyebrow?: string; title: string; items: [string, string][] }
  | { type: 'ranked'; title: string; items: [string, string][] }
  | { type: 'story'; title: string; paras: string[] }
  | { type: 'prose'; eyebrow?: string; title: string; paras: string[] }
  | { type: 'picks'; title: string; intro?: string; items: Pick[] }
  /** Several products side by side. `cols[0]` labels the row headers; Poddn is `cols[1]`. */
  | { type: 'matrix'; title: string; cols: string[]; rows: string[][]; note?: string }
  | { type: 'line'; text: string; em: string };

export interface MarketingPage {
  path: string;
  group: Group;
  /** Short label for link lists and breadcrumbs. */
  nav: string;
  /** <title>: used as-is when it names Poddn, otherwise the layout adds "· Poddn". */
  title: string;
  description: string;
  keywords: string[];
  eyebrow: string;
  h1: [string, string];
  lead: string;
  photo?: { key: PhotoKey; alt: string; position?: string };
  /** Parent tags (topics.ts) whose pods the page links to: "Hear #Moms". */
  tags?: string[];
  /** The quotable one-paragraph answer (what AI answers and featured snippets lift). */
  answer: string;
  blocks: Block[];
  faq: [string, string][];
  related: string[];
  /** Pages that name other products: show the trademark notice. */
  them?: string;
  /** Roundups say who wrote them and that Poddn is one of the entries. */
  byline?: string;
  disclosure?: string;
  /** The day the facts were last checked against `sources`. */
  checked?: string;
  /** Where the facts come from: other products' own listings and sites, unless `cites` says otherwise. */
  sources?: [label: string, url: string][];
  /** `sources` are published studies and surveys, not product listings. */
  cites?: 'research';
  /** First published (defaults to `updated`). */
  published?: string;
  updated: string;
}

/** When the parent pages first went live, and when they last changed. */
export const PARENTS_LAUNCH = '2026-12-06';
const UPDATED = PARENTS_LAUNCH;
/** The pages for Black parents, moms and dads. */
const BLACK_FAMILIES = '2026-12-11';
/** Pages that gained an honest “when the other one is better” section. */
const REVISED = '2026-12-09';

const FREE: [string, string] = ['Is Poddn free?', 'Yes. Listening and posting are free.'];
const ANON: [string, string] = [
  'Can I post anonymously?',
  'Adults 18+ with accounts at least 3 days old can post up to 3 anonymous pods a day. Moderators can still see who posted, so the rules still apply.',
];

const CORE_PAGES: MarketingPage[] = [
  // ------------------------------------------------------------------ every kind of parent
  {
    path: '/for/moms',
    group: 'for',
    nav: 'Moms',
    title: 'Poddn for Moms: Say It to Moms Who Get It',
    description: 'The 2am feed, the pickup-line rant, the win nobody at home noticed. Moms on Poddn share short voice notes with moms who’ve been there. No camera.',
    keywords: ['mom community app', 'moms voice notes', 'mom support group', 'mom advice', 'app for moms'],
    eyebrow: 'For moms',
    h1: ['Say it out loud.', 'Moms here get it.'],
    lead: 'The 2am feed, the pickup-line rant, the win nobody at home noticed. Press record and say it to moms who’ve been there.',
    photo: { key: 'pickup', alt: 'A mom in a parked car in the school pickup line, recording a voice note, a child’s backpack on the passenger seat' },
    tags: ['moms'],
    answer:
      'Poddn is a voice network for parents where moms post short voice notes called pods, from a few seconds to 3 minutes: vents, tips, wins and questions. There is no camera, so kids never end up on screen, and only your @username is shown. Other moms reply with their own voice.',
    blocks: [
      {
        type: 'points',
        title: 'What moms post',
        items: [
          ['The vent.', 'Bedtime took two hours. Again. Thirty seconds and it’s out of your head.'],
          ['The tip.', 'The trick that finally got them to eat something green.'],
          ['The win.', 'First night in their own bed. Somebody should hear about it.'],
          ['The question.', 'Is this normal? Ask, and moms answer in their own voices.'],
        ],
      },
      {
        type: 'points',
        title: 'Why voice works for moms',
        items: [
          ['Hands busy, still heard.', 'Record in the car, listen while you fold laundry. No typing with a baby on your hip.'],
          ['Your kids stay off camera.', 'There’s no camera anywhere in Poddn. Nothing to film, nothing to blur.'],
          ['No influencer energy.', 'No aesthetic to keep up. Follower count isn’t in the ranking, so your first pod can land.'],
        ],
      },
      { type: 'line', text: 'Somebody’s been there.', em: 'Ask them.' },
    ],
    faq: [
      ['Is Poddn only for moms?', 'No. Poddn is for every kind of parent: moms, dads, grandparents, step-parents, single parents, foster and adoptive parents and guardians. Use #Moms to find and share mom pods.'],
      ['Do I have to show my face or my kids?', 'Never. There’s no camera in Poddn. Only your @username is shown, and you never need to say your kids’ names.'],
      ANON,
      FREE,
    ],
    related: ['/for/dads', '/for/black-moms', '/for/single-parents', '/vs/peanut'],
    updated: UPDATED,
  },
  {
    path: '/for/dads',
    group: 'for',
    nav: 'Dads',
    title: 'Poddn for Dads: Where Dads Actually Talk',
    description: 'The worry you didn’t say at dinner, the fix that finally worked, the game-day pride. Dads on Poddn talk it out in short voice notes. No camera.',
    keywords: ['dad community app', 'dads support group', 'fatherhood advice', 'app for dads', 'dad voice notes'],
    eyebrow: 'For dads',
    h1: ['Dads talk too.', 'Usually in the car.'],
    lead: 'The worry you didn’t say at dinner, the thing that finally worked, the game-day pride. Say it to other dads, in your own voice.',
    photo: { key: 'stairs', alt: 'A dad sitting on the stairs of a quiet house at night, speaking softly into his phone to record a voice note, a nightlight glowing down the hall' },
    tags: ['dads'],
    answer:
      'Poddn is a voice network for parents where dads post short voice notes called pods, up to 3 minutes. Dads vent, trade tips, share wins and ask questions without typing a long post or being on camera, and other dads reply with their own voices.',
    blocks: [
      {
        type: 'points',
        title: 'What dads post',
        items: [
          ['The car-ride vent.', 'Said out loud on the drive home, so it doesn’t come through the door with you.'],
          ['The fix.', 'How you finally got the car seat in. The bedtime routine that stuck.'],
          ['The proud minute.', 'First goal, first bike ride, first time they said sorry on their own.'],
          ['The honest question.', 'The one you wouldn’t post with your name on it. Adults can ask it anonymously.'],
        ],
      },
      {
        type: 'points',
        title: 'Why dads stick around',
        items: [
          ['No essay required.', 'Talk like you would to a friend. That’s the whole pod.'],
          ['Other dads answer.', 'Use #Dads and hear from people who are in it too.'],
          ['Nobody films anything.', 'No camera, no kids on screen. Just voices.'],
        ],
      },
      { type: 'line', text: 'Dads have plenty to say.', em: 'This is where they say it.' },
    ],
    faq: [
      ['Is Poddn for dads?', 'Yes. Poddn is for every kind of parent, and #Dads is one of its parent tags. Dads, step-dads, grandpas and guardians are all welcome.'],
      ['What do dads talk about on Poddn?', 'Sleep, discipline, sports, school, money, co-parenting, being a dad at all. Pods go in Venting, Tips, Wins, Questions or Funny.'],
      ['Do I need to show my face?', 'No. There is no camera in Poddn. Only your @username is shown.'],
      FREE,
    ],
    related: ['/for/moms', '/for/black-dads', '/for/step-parents', '/best/apps-for-parents-to-talk'],
    updated: UPDATED,
  },
  {
    path: '/for/grandparents',
    group: 'for',
    nav: 'Grandparents',
    title: 'Poddn for Grandparents: Your Wisdom, Out Loud',
    description: 'Grandparents have seen every phase twice. On Poddn they share advice and stories in short voice notes, and hear what parents face now. No typing.',
    keywords: ['grandparents community', 'app for grandparents', 'grandparenting advice', 'grandparents raising grandchildren', 'grandparent voice notes'],
    eyebrow: 'For grandparents',
    h1: ['You raised a family.', 'Now they’re asking you.'],
    lead: 'Grandparents have seen every phase twice. Share what you know, hear what parents are going through now, and talk with other grandparents.',
    photo: { key: 'bench', alt: 'A grandfather on a park bench recording a voice note with a smile, a small child on a scooter in the distance' },
    tags: ['grandparents'],
    answer:
      'Poddn is a voice network for every kind of parent, grandparents included. Grandparents post short voice notes called pods, up to 3 minutes, with no typing and no camera. Use #Grandparents to share advice, stories and questions, and to hear from other grandparents.',
    blocks: [
      {
        type: 'points',
        title: 'What grandparents post',
        items: [
          ['The perspective.', 'It felt like the end of the world then, too. Here’s how it turned out.'],
          ['The tip that still works.', 'The lullaby, the recipe, the trick for long car rides.'],
          ['The question.', 'How do you help without overstepping? Ask the parents and grandparents who’ve been there.'],
          ['The brag.', 'The grandkid who said something brilliant this week. We want to hear it.'],
        ],
      },
      {
        type: 'points',
        title: 'Why voice suits grandparents',
        items: [
          ['No small keyboards.', 'Press one button and talk. Captions are added for you.'],
          ['Hear the next generation.', 'Listen to what parents are dealing with now, in their own words.'],
          ['Raising grandkids?', 'Grandparents raising their grandchildren find each other through #Guardians and #Grandparents.'],
        ],
      },
      { type: 'line', text: 'Experience is the best advice.', em: 'Share yours.' },
    ],
    faq: [
      ['Is Poddn just for young parents?', 'No. Poddn is for every kind of parent, and #Grandparents is one of its parent tags.'],
      ['Is Poddn hard to use?', 'If you can leave a voicemail, you can post a pod. Press record, talk, press post. Volume and captions are handled for you.'],
      ['I’m raising my grandkids. Is there a place for me?', 'Yes. Kinship carers use #Guardians and #Grandparents to find each other. See the page for guardians and kinship carers.'],
      FREE,
    ],
    related: ['/for/guardians', '/for/moms', '/public-voice-notes'],
    updated: UPDATED,
  },
  {
    path: '/for/step-parents',
    group: 'for',
    nav: 'Step-parents',
    title: 'Poddn for Step-Parents: Blended Families, Real Talk',
    description: 'Finding your place, two households, holidays on a schedule. Step-parents and blended families talk it through on Poddn in short voice notes.',
    keywords: ['step parent support', 'blended family advice', 'stepmom community', 'stepdad community', 'step parenting app'],
    eyebrow: 'For step-parents',
    h1: ['Blended families are complicated.', 'Talk to people who get it.'],
    lead: 'Finding your place, two households, holidays on a schedule. Step-parents and blended families talk it through here.',
    photo: { key: 'backyard', alt: 'A dad on the back steps at dusk recording a voice note while two kids kick a ball on the lawn behind him' },
    tags: ['stepparents'],
    answer:
      'Poddn is a voice network for every kind of parent, including step-parents and blended families. You post short voice notes called pods, up to 3 minutes, and hear from other step-parents through #Step-parents. Adults can post anonymously for the conversations that are hard to have with your name on them.',
    blocks: [
      {
        type: 'points',
        title: 'What step-parents post',
        items: [
          ['The where-do-I-fit.', 'Not the parent, not a stranger. Others have figured out the middle.'],
          ['The two-household logistics.', 'Schedules, handoffs, different rules at each house. Tips that actually help.'],
          ['The small breakthrough.', 'They asked you to read the bedtime story. That’s a win worth sharing.'],
          ['The hard question.', 'Ask it anonymously if it’s sensitive. Adults can post up to 3 anonymous pods a day.'],
        ],
      },
      {
        type: 'points',
        title: 'Why it helps to say it out loud',
        items: [
          ['Your voice carries the nuance.', 'Tone matters when it’s complicated. Voice keeps it.'],
          ['Kids stay out of it.', 'No camera, and you never have to use names.'],
          ['People who live it.', '#Step-parents puts you with step-moms, step-dads and blended families.'],
        ],
      },
      { type: 'line', text: 'There’s no manual for this.', em: 'There are people who’ve done it.' },
    ],
    faq: [
      ['Is Poddn for step-parents?', 'Yes. Poddn welcomes every kind of parent, and #Step-parents is one of its parent tags, alongside #Moms, #Dads, #Single parents and more.'],
      ['Can I talk about my blended family without being identified?', 'Only your @username is shown, never your real name. Adults 18+ with accounts at least 3 days old can also post up to 3 anonymous pods a day.'],
      ['What about co-parenting?', 'It comes up a lot. Use #Step-parents or #Relationships, and keep the other household’s private details out of it.'],
      FREE,
    ],
    related: ['/for/single-parents', '/for/dads', '/vs/facebook-groups'],
    updated: UPDATED,
  },
  {
    path: '/for/single-parents',
    group: 'for',
    nav: 'Single parents',
    title: 'Poddn for Single Parents: Solo, Not Alone',
    description: 'No one to tag in, still people to talk to. Single parents on Poddn share short voice notes and listen hands-free between everything else.',
    keywords: ['single parent support', 'single mom community', 'single dad community', 'solo parenting', 'app for single parents'],
    eyebrow: 'For single parents',
    h1: ['Parenting solo.', 'Not alone.'],
    lead: 'When there’s no one to tag in, there are still people to talk to. Record a pod on the way to work and hear from parents doing it solo too.',
    photo: { key: 'laundromat', alt: 'A mom folding small children’s clothes at a laundromat in the evening, pausing to record a voice note, her little girl beside her' },
    tags: ['singleparents'],
    answer:
      'Poddn is a voice network for every kind of parent. Single parents post short voice notes called pods, up to 3 minutes, and find each other through #Single parents. It fits the gaps in a busy day: record in a minute, then listen hands-free while you cook, drive or do the laundry.',
    blocks: [
      {
        type: 'points',
        title: 'Built for the gaps in your day',
        items: [
          ['A minute is enough.', 'Pods run from a few seconds to 3 minutes. Say it between drop-off and work.'],
          ['Listen with your hands full.', 'Pods play back to back on earbuds, so the laundry gets done and you still get the company.'],
          ['Answers in real voices.', 'Ask a question and other parents reply with their own voice.'],
        ],
      },
      {
        type: 'points',
        title: 'What single parents post',
        items: [
          ['The 9pm debrief.', 'The day is done. Say it out loud to people who get it.'],
          ['The system that works.', 'Meal prep, morning routines, how you make it to everything.'],
          ['The win.', 'You did it all again today. That counts.'],
          ['The question.', 'Money, dating, the school form with two parent lines. Ask.'],
        ],
      },
      { type: 'line', text: 'You do the job of two.', em: 'You deserve to be heard.' },
    ],
    faq: [
      ['Is there a community for single parents on Poddn?', 'Yes. #Single parents is one of Poddn’s parent tags, so you can find and share pods from people parenting solo.'],
      ['I don’t have time for another app.', 'That’s why pods are short. Record in a minute; listen with your phone in your pocket.'],
      ANON,
      FREE,
    ],
    related: ['/for/moms', '/screen-free-social', '/for/step-parents'],
    updated: UPDATED,
  },
  {
    path: '/for/foster-and-adoptive-parents',
    group: 'for',
    nav: 'Foster & adoptive',
    title: 'Poddn for Foster and Adoptive Parents',
    description: 'Foster and adoptive families share what the paperwork never covers, in short voice notes. No camera, so there’s never a child’s photo to worry about.',
    keywords: ['foster parent support', 'adoptive parent community', 'foster care community', 'adoption support group', 'foster parents app'],
    eyebrow: 'For foster and adoptive parents',
    h1: ['Families are made', 'in lots of ways.'],
    lead: 'Foster parents and adoptive families share what the paperwork never covers, and find people who understand the journey.',
    photo: { key: 'couch', alt: 'Two dads on a couch in the evening, one recording a voice note while the other listens and smiles, their child peeking over the cushions' },
    tags: ['foster', 'adoption'],
    answer:
      'Poddn is a voice network for every kind of parent, including foster and adoptive families. Parents post short voice notes called pods, up to 3 minutes, and find each other through #Foster and #Adoption. There is no camera, so there’s never a child’s photo to worry about, which matters for kids in care.',
    blocks: [
      {
        type: 'points',
        title: 'Privacy first, always',
        items: [
          ['No camera, ever.', 'Many foster families can’t share photos of the kids in their care. On Poddn there’s nothing to share.'],
          ['Keep details out.', 'Talk about the experience, not the child. You never need names, schools or case details.'],
          ['Anonymous when it’s heavy.', 'Adults can post up to 3 anonymous pods a day for the conversations that need it.'],
        ],
      },
      {
        type: 'points',
        title: 'What foster and adoptive parents post',
        items: [
          ['The first night.', 'What it felt like, and what helped.'],
          ['The tip.', 'Bedtime routines, school meetings, the bag that should always be packed.'],
          ['The win.', 'A court date that went well. The first time they reached for your hand.'],
          ['The question.', 'How do you talk about birth family? Ask parents who’ve done it.'],
        ],
      },
      { type: 'line', text: 'Every family has a story.', em: 'Tell yours, your way.' },
    ],
    faq: [
      ['Is Poddn safe for foster families?', 'There’s no camera anywhere in Poddn and only your @username is shown. Keep identifying details about children out of your pods, and follow your agency’s rules.'],
      ['Is there a place for adoptive parents?', 'Yes. #Adoption and #Foster are both parent tags, so you can find and share pods from families like yours.'],
      ANON,
      FREE,
    ],
    related: ['/for/guardians', '/vs/facebook-groups', '/for/step-parents'],
    updated: UPDATED,
  },
  {
    path: '/for/guardians',
    group: 'for',
    nav: 'Guardians & kinship carers',
    title: 'Poddn for Guardians and Kinship Carers',
    description: 'Grandparents raising grandkids, aunts and uncles raising nieces and nephews, legal guardians. Find each other on Poddn, in short voice notes.',
    keywords: ['kinship care support', 'legal guardian support', 'grandparents raising grandchildren', 'kinship carers community', 'guardian parenting'],
    eyebrow: 'For guardians and kinship carers',
    h1: ['You stepped up.', 'You’re not the only one.'],
    lead: 'Grandparents raising grandkids, aunts and uncles raising nieces and nephews, legal guardians of every kind. Find each other here.',
    photo: { key: 'homework', alt: 'A grandmother at a kitchen table covered in school worksheets and a backpack, recording a voice note with a warm smile' },
    tags: ['guardians'],
    answer:
      'Poddn is a voice network for every kind of parent, including guardians and kinship carers: grandparents, aunts, uncles, older siblings and family friends raising children. Post short voice notes called pods, up to 3 minutes, and find others in the same spot through #Guardians.',
    blocks: [
      {
        type: 'points',
        title: 'What guardians post',
        items: [
          ['The surprise chapter.', 'You didn’t plan to raise kids again. Here’s what that’s like.'],
          ['The paperwork tip.', 'School enrollment, doctor’s forms, the things nobody explains.'],
          ['The good day.', 'Homework done without a fight. Laughter at dinner. Share it.'],
          ['The question.', 'How do you explain it to the kids? Ask people who’ve been there.'],
        ],
      },
      {
        type: 'points',
        title: 'Why voice helps',
        items: [
          ['Easy to use.', 'Press record and talk. Captions and volume are handled for you.'],
          ['People in the same spot.', '#Guardians and #Grandparents connect kinship carers with each other.'],
          ['Kids stay private.', 'No camera, no kids on screen, no names needed.'],
        ],
      },
      { type: 'line', text: 'Family is who shows up.', em: 'You did.' },
    ],
    faq: [
      ['What is a kinship carer?', 'A relative or close family friend raising a child whose parents can’t. On Poddn, guardians and kinship carers use #Guardians.'],
      ['Is Poddn for people who aren’t the parent?', 'Yes. Poddn is for every kind of parent and anyone raising a kid: guardians, grandparents, step-parents, foster carers and more.'],
      ANON,
      FREE,
    ],
    related: ['/for/grandparents', '/for/foster-and-adoptive-parents', '/for/single-parents'],
    updated: UPDATED,
  },
  {
    path: '/for/black-parents',
    group: 'for',
    nav: 'Black parents',
    title: 'Poddn for Black Parents: It Takes a Village',
    description: 'A voice-first parenting network made with Black families in mind. Moms, dads, grandmas and aunties share short voice pods. No camera, ever.',
    keywords: ['Black parenting community', 'app for Black parents', 'Black parents support group', 'Black families', 'it takes a village parenting', 'Black parenting advice'],
    eyebrow: 'For Black parents',
    h1: ['Raised by a village.', 'Raising one too.'],
    lead: 'Moms, dads, grandmas, granddads, aunties and the cousin who always shows up. Poddn is a voice-first place to talk it out, pass it on and hear back from parents who get it.',
    photo: { key: 'stoop', alt: 'A Black mom sitting on her front steps at dusk under the porch light, recording a voice note with a soft smile, a child’s bike by the railing' },
    answer:
      'Poddn is a voice-first parenting network made with Black families in mind. Parents, grandparents and the whole village post short voice notes called pods, up to 3 minutes: vents, tips, wins, questions and the funny stuff. There is no camera, so kids never end up on screen, and only your @username is shown. Other parents reply with their own voice.',
    blocks: [
      {
        type: 'points',
        title: 'What the village posts',
        items: [
          ['The vent.', 'The school called again. The day that took everything you had. Say it out loud and let it go.'],
          ['The tip.', 'Each one, teach one. Wash day with a tender-headed four-year-old, the bedtime that finally stuck, how you’re handling the big conversations.'],
          ['The win.', 'Honor roll, first steps, the first time they stood up for themselves. Somebody should hear about it.'],
          ['The question.', 'Is this normal? Ask, and parents answer in their own voices.'],
        ],
      },
      {
        type: 'points',
        title: 'Why voice fits',
        items: [
          ['It’s how we’ve always passed it on.', 'Front porches, kitchen tables, the Sunday call with Grandma. Advice has always travelled by voice. Poddn just makes the circle bigger.'],
          ['Call and response.', 'Post a pod and parents answer with their own voice, not just a thumbs-up.'],
          ['Your kids stay off camera.', 'There’s no camera anywhere in Poddn. Nothing to film, nothing to blur, no kids’ faces online.'],
          ['No influencer energy.', 'Follower count isn’t in the ranking, so your first pod can find its people.'],
        ],
      },
      {
        type: 'prose',
        title: 'The whole village is welcome.',
        paras: [
          'Grandmothers raising grandkids. Aunties who raised half the block. Dads doing it solo. Godparents, play cousins, step-parents, foster parents. If you help raise a child, you’re family here.',
          'Find your corner: [Black moms](/for/black-moms), [Black dads](/for/black-dads), [grandparents](/for/grandparents) and [guardians and kinship carers](/for/guardians).',
        ],
      },
      { type: 'line', text: 'Pull up a chair.', em: 'Your village is talking.' },
    ],
    faq: [
      ['Is Poddn only for Black parents?', 'No. Poddn is for every kind of parent, and everybody is welcome. It’s made with Black families in mind, from the photos to the way the village shows up for each other.'],
      ['Do I have to show my face or my kids?', 'Never. There’s no camera in Poddn. Only your @username is shown, and you never need to say your kids’ names.'],
      ['Can grandparents, aunties and uncles join?', 'Yes. Grandparents, aunties, uncles, godparents and anyone else helping raise a child are welcome.'],
      ANON,
      FREE,
    ],
    related: ['/for/black-moms', '/for/black-dads', '/for/grandparents'],
    updated: BLACK_FAMILIES,
  },
  {
    path: '/for/black-moms',
    group: 'for',
    nav: 'Black moms',
    title: 'Poddn for Black Moms: Say It to Moms Who Get It',
    description: 'The double shift, wash day, the pickup line and the win nobody noticed. Say it to moms who get it, in short voice notes. No camera, ever.',
    keywords: ['Black moms community', 'app for Black moms', 'Black moms support group', 'Black motherhood', 'Black mom advice'],
    eyebrow: 'For Black moms',
    h1: ['You hold everybody up.', 'Who holds you?'],
    lead: 'The double shift, wash day, the pickup line and the win nobody at home noticed. Press record and say it to moms who get it, then hear them answer back.',
    photo: { key: 'scrubs', alt: 'A Black mom in nurse’s scrubs on her lunch break in her parked car, recording a voice note, a child’s drawing on the dashboard' },
    tags: ['moms'],
    answer:
      'Poddn is a voice-first parenting network, made with Black families in mind, where moms post short voice notes called pods, up to 3 minutes: vents, tips, wins and questions. There is no camera, so kids never end up on screen, and only your @username is shown. Other moms reply with their own voice.',
    blocks: [
      {
        type: 'points',
        title: 'What moms post',
        items: [
          ['The vent.', 'Thirty seconds in the car between work and pickup, and it’s out of your head.'],
          ['The tip.', 'Wash-day routines, the lunchbox that finally comes home empty, how you got the baby to sleep past five.'],
          ['The win.', 'They read the whole page by themselves. Somebody should hear about it.'],
          ['The question.', 'Is this normal? Ask, and moms answer in their own voices.'],
        ],
      },
      {
        type: 'points',
        title: 'For the strong one who needs a minute',
        items: [
          ['Hands busy, still heard.', 'Record on your lunch break, listen while you cook. No typing with a baby on your hip.'],
          ['Your kids stay off camera.', 'There’s no camera anywhere in Poddn. Nothing to film, nothing to blur.'],
          ['Anonymous when it’s heavy.', 'Some things you’d rather not put your name on. Adults 18+ can post up to 3 anonymous pods a day once their account is 3 days old.'],
        ],
      },
      {
        type: 'prose',
        title: 'You don’t have to carry it alone.',
        paras: [
          'Strong is a lot to be every day. Poddn is somewhere to put some of it down: say what you’d say to your sister or your best friend, and hear from moms who’ve been there.',
          'Bring the whole village: [Black dads](/for/black-dads), [grandparents](/for/grandparents) and [single parents](/for/single-parents) are here too.',
        ],
      },
      { type: 'line', text: 'Somebody’s been there.', em: 'Ask her.' },
    ],
    faq: [
      ['Is Poddn only for Black moms?', 'No. Poddn is for every kind of parent, and everybody is welcome. It’s made with Black families in mind. Use #Moms to find and share mom pods.'],
      ['Do I have to show my face or my kids?', 'Never. There’s no camera in Poddn. Only your @username is shown, and you never need to say your kids’ names.'],
      ANON,
      FREE,
    ],
    related: ['/for/black-parents', '/for/black-dads', '/for/single-parents'],
    updated: BLACK_FAMILIES,
  },
  {
    path: '/for/black-dads',
    group: 'for',
    nav: 'Black dads',
    title: 'Poddn for Black Dads: Where Dads Actually Talk',
    description: 'The worry you didn’t say at dinner, the barbershop talk, the game-day pride. Black dads talk it out in short voice notes on Poddn. No camera, ever.',
    keywords: ['Black dads community', 'app for Black dads', 'Black fathers support group', 'Black fatherhood', 'Black dad advice'],
    eyebrow: 'For Black dads',
    h1: ['Present. Proud.', 'And finally heard.'],
    lead: 'The worry you didn’t say at dinner, the thing that finally worked, the pride when they get it. Say it to other dads, in your own voice.',
    photo: { key: 'barbershop', alt: 'A Black dad in a barbershop waiting chair recording a voice note while his son gets a haircut behind him' },
    tags: ['dads'],
    answer:
      'Poddn is a voice-first parenting network, made with Black families in mind, where dads post short voice notes called pods, up to 3 minutes. Dads vent, trade tips, share wins and ask questions without typing a long post or being on camera, and other dads reply with their own voices.',
    blocks: [
      {
        type: 'points',
        title: 'What dads post',
        items: [
          ['The vent.', 'Said it in the car instead of at dinner. Now it’s out.'],
          ['The tip.', 'Each one, teach one: the homework fight that finally stopped, the first fade at home, how you talk to your kids about the world.'],
          ['The win.', 'Made every game this season. Somebody should hear about it.'],
          ['The question.', 'Is this normal? Ask, and dads answer in their own voices.'],
        ],
      },
      {
        type: 'prose',
        title: 'The barbershop, in your pocket.',
        paras: [
          'Some of the best fatherhood advice ever given was said in a barber’s chair, on a sideline or in a driveway with the engine still running. Not typed. Said.',
          'Poddn keeps it that way: no camera, no long posts, just dads talking. Listen while you drive, answer with your own voice, and find [the whole village](/for/black-parents) when you need it.',
        ],
      },
      {
        type: 'points',
        title: 'Why dads stick around',
        items: [
          ['Hands on the wheel, ears open.', 'Pods play back to back like radio, so you can listen on the commute.'],
          ['Your kids stay off camera.', 'There’s no camera anywhere in Poddn. Only your @username is shown.'],
          ['No following needed.', 'Follower count isn’t in the ranking. Your first pod can land.'],
        ],
      },
      { type: 'line', text: 'Say it like you’d say it.', em: 'Out loud.' },
    ],
    faq: [
      ['Is Poddn only for Black dads?', 'No. Poddn is for every kind of parent, and everybody is welcome. It’s made with Black families in mind. Use #Dads to find and share dad pods.'],
      ['Do I have to be on camera?', 'Never. There’s no camera in Poddn. Only your @username is shown, and you never need to say your kids’ names.'],
      ANON,
      FREE,
    ],
    related: ['/for/black-parents', '/for/black-moms', '/for/dads'],
    updated: BLACK_FAMILIES,
  },

  // ------------------------------------------------------------------ comparisons
  {
    path: '/vs/tiktok',
    group: 'vs',
    nav: 'vs. TikTok',
    title: 'Poddn vs. TikTok: Talk Parenting Without Filming Your Kids',
    description: 'Parenting content on TikTok usually means filming your kids. Poddn has no camera: parents share vents, tips and wins in their own voice instead.',
    keywords: ['tiktok alternative for parents', 'parenting without posting kids', 'kids privacy social media', 'faceless parenting content', 'voice app for parents'],
    eyebrow: 'Poddn vs. TikTok',
    h1: ['TikTok wants your kids on camera.', 'Poddn just wants your voice.'],
    lead: 'Say the real stuff about parenting without filming your family. No camera, no ring light, no kids on screen.',
    photo: { key: 'playground', alt: 'A mom in a hijab on a playground bench with a coffee, speaking into her phone as a voice note, not filming' },
    answer:
      'Poddn is a voice-only alternative to TikTok for parents. Instead of videos, parents post pods: short voice notes up to 3 minutes. There is no camera anywhere in the app, so children never appear on screen, and the feed rewards what you say, not how it looks.',
    blocks: [
      {
        type: 'compare',
        title: 'Same endless feed. Nothing to film.',
        them: 'TikTok',
        rows: [
          ['What you post', 'Your voice', 'Video'],
          ['Camera', 'None, anywhere', 'Always'],
          ['Your kids', 'Never on screen', 'Often the content'],
          ['Prep', 'Press record', 'Lighting, retakes, edits'],
          ['How you take it in', 'Earbuds, hands free', 'Eyes on a screen'],
          ['Replies', 'Voice replies from parents', 'Comments from anyone'],
        ],
      },
      {
        type: 'points',
        title: 'What you get back when the camera’s gone',
        items: [
          ['Your kids’ privacy.', 'Their tantrums, bath times and bad days stay theirs.'],
          ['Your hands.', 'Listen while you cook, drive or push the stroller.'],
          ['Your honesty.', 'It’s easier to say the hard stuff when nobody’s filming.'],
        ],
      },
      {
        type: 'prose',
        title: 'When TikTok is the better pick',
        paras: [
          'If you like making videos, TikTok is the better tool, and we’d never tell you otherwise. It’s where the parenting jokes, the lunchbox ideas and the how-to-swaddle clips live, and some things really are easier to show than to say.',
          'Poddn is for the other stuff. The things you’d say to a friend in the car, where a camera would only get in the way and your kid’s face has no business being involved. You can keep watching TikTok and still want a place like that.',
        ],
      },
      { type: 'line', text: 'Their childhood isn’t content.', em: 'Your voice is enough.' },
    ],
    faq: [
      ['Is Poddn like TikTok for parents?', 'It’s a fast, endless feed like TikTok, made of parents’ voices instead of videos. Swipe to the next pod and reply with your own voice.'],
      ['Will my kids appear on Poddn?', 'No. There is no camera in Poddn, and you never need to say their names.'],
      ['Can I share a pod on TikTok or Instagram?', 'Yes. Any public pod can be shared as a captioned vertical video. It shows the pod’s title, captions and waveform, never a face.'],
      FREE,
    ],
    related: ['/vs/facebook-groups', '/best/apps-for-parents-to-talk', '/not-an-influencer'],
    them: 'TikTok',
    published: PARENTS_LAUNCH,
    updated: REVISED,
  },
  {
    path: '/vs/facebook-groups',
    group: 'vs',
    nav: 'vs. Facebook groups',
    title: 'Poddn vs. Facebook Parent Groups: Hear Real Parents',
    description: 'Parent groups are long text threads. On Poddn, parents talk it out in short voice notes you can hear, from every kind of parent. No real names shown.',
    keywords: ['facebook parent group alternative', 'mom group alternative', 'parenting community app', 'parent support group online', 'parenting forum alternative'],
    eyebrow: 'Poddn vs. Facebook groups',
    h1: ['Parent groups are walls of text.', 'Poddn is parents talking.'],
    lead: 'Same questions, same late-night worries. Answered by real voices you can hear, not a thread of 200 comments.',
    answer:
      'Poddn is a voice-first alternative to Facebook parent groups. Instead of typing a post into a group, parents record pods, short voice notes up to 3 minutes, tagged for every kind of parent: moms, dads, grandparents, step-parents, single parents, foster and adoptive parents and guardians. Replies come back as voices, so tone comes through.',
    blocks: [
      {
        type: 'compare',
        title: 'Same village. Better acoustics.',
        them: 'Facebook groups',
        rows: [
          ['How you ask', 'Say it in a minute', 'Type a long post'],
          ['Tone', 'You can hear it', 'Lost in text'],
          ['Answers', 'Voice replies and comments', 'Comment threads'],
          ['Finding your people', 'Parent tags for every kind of family', 'Join group after group'],
          ['Hands free', 'Earbuds, glasses, Alexa', 'Built for screens'],
          ['Your name', 'Never shown. @username only', 'Usually on your profile'],
        ],
      },
      {
        type: 'points',
        title: 'Why parents like it out loud',
        items: [
          ['Kinder in your own voice.', 'Judgment is easy in a comment box. It’s a lot harder out loud.'],
          ['Faster to ask, faster to answer.', 'A minute to ask. Parents answer the same way.'],
          ['Less scrolling, more listening.', 'Pods play back to back while you get on with your day.'],
        ],
      },
      {
        type: 'prose',
        title: 'When a Facebook group is the better pick',
        paras: [
          'For anything local, stay where you are. The town parents’ group knows which daycare has a spot and who’s giving away a crib. Poddn can’t tell you either of those things, because it isn’t organized by place.',
          'Poddn is for the conversations that don’t belong next to your real name and your neighbors: the doubt, the bad day, the win that would sound like bragging. Different rooms for different talk. There are more options in our [roundup of places parents talk](/best/apps-for-parents-to-talk).',
        ],
      },
      { type: 'line', text: 'Same questions.', em: 'Real voices.' },
    ],
    faq: [
      ['Is Poddn a replacement for parent groups?', 'Use both if you like. Poddn is where you go to hear and be heard: short voice pods from parents, organized by category and parent tags.'],
      ['Can I ask parenting questions on Poddn?', 'Yes. Questions is one of the five categories, alongside Venting, Tips, Wins and Funny. Other parents reply with their own voice or a comment.'],
      ['Is my real name shown?', 'No. People on Poddn are shown by @username only.'],
      FREE,
    ],
    related: ['/vs/reddit', '/vs/peanut', '/public-voice-notes'],
    them: 'Facebook',
    published: PARENTS_LAUNCH,
    updated: REVISED,
  },
  {
    path: '/vs/podcasts',
    group: 'vs',
    nav: 'vs. Podcasts',
    title: 'Poddn vs. Parenting Podcasts: Parents, Not Just Hosts',
    description: 'A parenting podcast is a host and an hour. Poddn is many parents, a minute each, and a mic for you too. Why short voice pods fit parent life.',
    keywords: ['parenting podcast alternative', 'short parenting podcasts', 'micro podcast for parents', 'parenting audio app', 'parent voice notes'],
    eyebrow: 'Poddn vs. parenting podcasts',
    h1: ['Podcasts give you a host.', 'Poddn gives you parents.'],
    lead: 'Love parenting podcasts? Pods are the other half: real parents, a minute at a time, and a mic for you too.',
    photo: { key: 'stroller', alt: 'A dad pushing a stroller down a tree-lined sidewalk in the morning, talking into his phone', position: 'center 30%' },
    answer:
      'Poddn is micro-podcasting for parents: short voice posts called pods, from a few seconds to 3 minutes, from every kind of parent. A parenting podcast is a host or two for an hour. Poddn is many parents, a minute each, and you can reply or post your own with no mic, editing or hosting.',
    blocks: [
      {
        type: 'compare',
        title: 'Keep your shows. Add the parents next door.',
        them: 'Parenting podcast',
        rows: [
          ['Who’s talking', 'Every kind of parent', 'A host and guests'],
          ['Length', '3 seconds to 3 minutes', 'Usually 30 to 90 minutes'],
          ['Talking back', 'Reply with your voice', 'Reviews somewhere else'],
          ['Posting your own', 'Press record', 'Gear, edits, hosting'],
          ['Captions', 'Automatic on every pod', 'Extra tools, extra cost'],
        ],
      },
      {
        type: 'points',
        title: 'Why parents like the short version',
        items: [
          ['Fits nap time.', 'Finish a pod before the baby wakes up.'],
          ['Real life, not a script.', 'Parents talking from the car, the kitchen, the pickup line.'],
          ['Your turn to talk.', 'Hear something you relate to? Reply with your own voice.'],
        ],
      },
      {
        type: 'prose',
        title: 'When a podcast is the better pick',
        paras: [
          'When you want an expert and an hour. A good parenting podcast gives you someone who has thought about one problem for twenty years, and a long drive to take it in. Pods can’t do depth like that, and they aren’t trying to.',
          'Pods are for the minute in between: one parent, one thought, and the chance to answer back. If you’re wondering where short audio fits in general, we looked at [the micro-podcasting apps that are still around](/best/micro-podcasting-apps).',
        ],
      },
      { type: 'line', text: 'You don’t need a show.', em: 'You need a minute.' },
    ],
    faq: [
      ['Is a pod the same as a podcast?', 'Same spirit, smaller unit. A pod is one voice post: a quick thought up to 30 seconds, a take up to 90 seconds, or an extended thought up to 3 minutes.'],
      ['Do I need a microphone?', 'No. Your phone’s mic is plenty. Poddn levels the volume, trims the silence and adds captions automatically.'],
      ['Can parenting podcasters use Poddn?', 'Yes. Pods are a quick way to test an idea between episodes and hear what parents think.'],
      FREE,
    ],
    related: ['/best/micro-podcasting-apps', '/vs/tiktok', '/screen-free-social'],
    published: PARENTS_LAUNCH,
    updated: REVISED,
  },

  // ------------------------------------------------------------------ why voice
  {
    path: '/screen-free-social',
    group: 'why',
    nav: 'Hands full, ears free',
    title: 'Hands-Free Social for Parents: Earbuds, Glasses, Alexa',
    description: 'Parenting doesn’t leave a hand for scrolling. Poddn plays parents’ voices back to back on earbuds, smart glasses and Alexa while you cook, drive and fold.',
    keywords: ['hands free social media', 'screen free social media', 'audio app for parents', 'less screen time parents', 'alexa social app'],
    eyebrow: 'Hands full, ears free',
    h1: ['Hands full.', 'Ears free.'],
    lead: 'Parenting doesn’t leave a hand for scrolling. Poddn plays parents’ voices back to back while you cook, drive, feed and fold.',
    photo: { key: 'stove', alt: 'A mom stirring a pot on the stove, talking into her phone to record a voice note' },
    answer:
      'Poddn is screen-free social for parents. Its feed is short voice posts called pods that play back to back like radio, so you can listen on earbuds, smart glasses, Alexa or Meta Quest without looking at a screen, and skip, like or reply by voice.',
    blocks: [
      {
        type: 'points',
        title: 'One feed. Every device you already own.',
        items: [
          ['Earbuds', 'Next and back on your buds move through the feed.'],
          ['Smart glasses', 'Pair once and your feed comes with you on the school run.'],
          ['Alexa', 'Your feed in the kitchen while your hands are busy.'],
          ['Meta Quest', 'A listening room in VR, controllers optional.'],
        ],
      },
      {
        type: 'points',
        title: 'Why your eyes deserve the day off',
        items: [
          ['Less phone in front of the kids.', 'They see you cooking and laughing, not staring at a screen.'],
          ['Your voice does the tapping.', 'Say “next,” “like that” or “who’s this” and keep moving.'],
          ['People, not pixels.', 'Real parents’ voices. No filters to measure yourself against.'],
        ],
      },
      { type: 'line', text: 'Look up.', em: 'Keep listening.' },
    ],
    faq: [
      ['Can I use Poddn without looking at my phone?', 'Yes. Pods play back to back, and earbuds, smart glasses and voice commands handle skipping, liking and replying.'],
      ['Which devices work with Poddn?', 'Phones, the web, Bluetooth earbuds, smart glasses, Alexa devices and Meta Quest.'],
      ['Do I need special hardware?', 'No. Any earbuds work. Glasses, Alexa and Quest are bonuses.'],
      ['Is it still social if I’m not looking?', 'More than ever. You hear real voices, react by voice and reply with your own.'],
    ],
    related: ['/for/single-parents', '/vs/tiktok', '/vs/podcasts'],
    updated: UPDATED,
  },
  {
    path: '/public-voice-notes',
    group: 'why',
    nav: 'Voice notes for parents',
    title: 'Voice Notes for Parents, Heard by Parents',
    description: 'You already send voice notes about the kids. Poddn makes the good ones public, captioned and heard by parents who need them. Your voice notes, with a village.',
    keywords: ['voice notes for parents', 'parent voice messages', 'voice memo social', 'share parenting advice', 'voice notes social media'],
    eyebrow: 'Voice notes, unlocked',
    h1: ['Your best parenting voice notes', 'are stuck in the family chat.'],
    lead: 'You already send voice notes about the kids every day. The good ones could help a parent you’ve never met.',
    photo: { key: 'kitchen', alt: 'A mom at a kitchen counter at night laughing as she records a voice note' },
    answer:
      'Poddn is a network of public voice notes for parents. You record a pod the same way you’d send a voice message, and instead of disappearing into a group chat, it’s captioned, cleaned up and played to parents who care about the topic.',
    blocks: [
      {
        type: 'points',
        title: 'Same habit. Bigger village.',
        items: [
          ['Same thumb, same mic.', 'If you can send a voice note, you can post a pod.'],
          ['Cleaned up for you.', 'Volume levelled, silence trimmed, captions added. Automatically.'],
          ['Heard by the right parents.', 'Categories and parent tags put your pod in front of people in the same season.'],
          ['Replies come back as voices.', 'Like the group chat, with a few more people who get it.'],
        ],
      },
      { type: 'line', text: 'You were already doing this.', em: 'Now other parents can hear it.' },
    ],
    faq: [
      ['What’s the difference between a voice note and a pod?', 'Audience. A voice note goes to a chat. A pod goes to a feed of parents: captioned, levelled and easy to reply to.'],
      ['Are pods private?', 'Pods are public by design. Don’t post anything you wouldn’t want strangers to hear, and keep your kids’ names and schools out of it.'],
      ['How long can a pod be?', 'From 3 seconds up to 3 minutes.'],
      ['Can I delete a pod?', 'Anytime. It disappears from every feed and its audio is deleted.'],
    ],
    related: ['/vs/facebook-groups', '/for/grandparents', '/not-an-influencer'],
    updated: UPDATED,
  },
  {
    path: '/not-an-influencer',
    group: 'why',
    nav: 'Not an influencer',
    title: 'Not a Parenting Influencer? Good. Say It Anyway.',
    description: 'You don’t want to be a mom or dad influencer. You just have something to say. Poddn is for parents with experience, not personal brands. No camera.',
    keywords: ['parenting advice from real parents', 'not a mom influencer', 'social media for normal parents', 'share parenting experience', 'parent opinions'],
    eyebrow: 'For the rest of us',
    h1: ['You’re not a parenting influencer.', 'You still have something to say.'],
    lead: 'No brand. No aesthetic nursery. No kids on camera. Just the thing you’ve been saying in the car all week.',
    photo: { key: 'night', alt: 'A tired mom sitting on the kitchen floor at night, smiling as she records a voice note, toys on the tiles' },
    answer:
      'Poddn is a voice network for parents who have something to say but no interest in becoming influencers. You post short voice notes called pods: no camera, no persona, and no follower count to grow before anyone hears you. Every pod earns its own reach.',
    blocks: [
      {
        type: 'points',
        title: 'Advice was never the problem. The influencer tax was.',
        items: [
          ['No camera.', 'Nobody needs to see your kitchen, your face or your kids.'],
          ['No persona.', 'Sound like you. That’s the whole strategy.'],
          ['No grind.', 'Post when you’ve got something. Disappear when you don’t.'],
          ['No head start needed.', 'Follower count isn’t in the ranking. Your first pod can find its people.'],
        ],
      },
      {
        type: 'story',
        title: 'The best parenting advice comes from people who aren’t selling anything.',
        paras: [
          'The grandma who raised five. The step-dad who figured out the two-house schedule. The foster mom who knows what the first night is really like.',
          'None of them want a following. All of them have something worth hearing. That’s who Poddn is for.',
        ],
      },
      { type: 'line', text: 'Influence is optional.', em: 'Experience isn’t.' },
    ],
    faq: [
      ['Do I need followers to be heard on Poddn?', 'No. Follower count isn’t a ranking input. Each pod earns its own reach.'],
      ANON,
      ['What would I even talk about?', 'Whatever you keep bringing up at dinner: sleep, school, screens, money, the thing that happened at pickup.'],
      ['Isn’t it weird to post my voice?', 'For about one pod. Then it’s the most natural way to say what you think.'],
    ],
    related: ['/vs/tiktok', '/for/grandparents', '/public-voice-notes'],
    updated: UPDATED,
  },
];

/** Every page, in hub and footer order within its group. */
export const MARKETING_PAGES: MarketingPage[] = [...CORE_PAGES, ...GUIDE_PAGES, ...VOICE_PAGES];

export const HUB_PATH = '/why-poddn';

/** Hub, llms.txt and footer order. */
export const GROUPS: Group[] = ['for', 'vs', 'best', 'voice', 'why'];

export const GROUP_LABELS: Record<Group, string> = {
  for: 'For every kind of parent',
  vs: 'Poddn vs. everything else',
  best: 'Honest roundups',
  voice: 'The human voice',
  why: 'Why voice',
};

export function marketingPage(path: string): MarketingPage | undefined {
  return MARKETING_PAGES.find((p) => p.path === path);
}

export function marketingPageOrThrow(path: string): MarketingPage {
  const p = marketingPage(path);
  if (!p) throw new Error(`Unknown marketing page: ${path}`);
  return p;
}

export function pagesIn(group: Group): MarketingPage[] {
  return MARKETING_PAGES.filter((p) => p.group === group);
}

/** Slugs for a `/vs/[slug]`, `/for/[slug]`, `/best/[slug]` or `/voice/[slug]` route. */
export function slugsIn(group: 'vs' | 'for' | 'best' | 'voice'): { slug: string }[] {
  return pagesIn(group).map((p) => ({ slug: p.path.split('/').pop()! }));
}

/** The roundup entries on a page, in order (ItemList JSON-LD). */
export function picksOf(p: MarketingPage): Pick[] {
  return p.blocks.flatMap((b) => (b.type === 'picks' ? b.items : []));
}

const RICH = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g;

export type RichPart = { text: string; href?: string; bold?: boolean };

/** Split rich text into plain runs, links and bold runs. */
export function richParts(input: string): RichPart[] {
  const out: RichPart[] = [];
  let last = 0;
  for (const m of input.matchAll(RICH)) {
    if (m.index > last) out.push({ text: input.slice(last, m.index) });
    out.push(m[1] !== undefined ? { text: m[1], href: m[2] } : { text: m[3]!, bold: true });
    last = m.index + m[0].length;
  }
  if (last < input.length) out.push({ text: input.slice(last) });
  return out;
}

/** Rich text with the markup removed (JSON-LD, word counts). */
export function plainText(input: string): string {
  return richParts(input).map((p) => p.text).join('');
}

/** Site paths a page links to from inside its copy. */
export function inlineLinks(p: MarketingPage): string[] {
  const texts = p.blocks.flatMap((b) =>
    b.type === 'prose' ? b.paras : b.type === 'picks' ? [b.intro ?? '', ...b.items.flatMap((i) => i.body)] : b.type === 'matrix' ? [b.note ?? ''] : [],
  );
  return texts.flatMap((t) => richParts(t).flatMap((x) => (x.href?.startsWith('/') ? [x.href] : [])));
}

/** Plain-text rendering of a page (llms-full.txt). Rich text stays as Markdown. */
export function pageAsText(p: MarketingPage): string {
  const out: string[] = [`# ${p.h1.join(' ')}`, '', p.lead, '', `In short: ${p.answer}`, ''];
  if (p.byline) out.push(`By ${p.byline}.${p.disclosure ? ` ${p.disclosure}` : ''}${p.checked ? ` ${p.cites === 'research' ? 'Studies and surveys' : 'Facts about other products'} checked ${p.checked}.` : ''}`, '');
  for (const b of p.blocks) {
    if (b.type === 'compare') {
      out.push(`## ${b.title}`, '', `| | Poddn | ${b.them} |`, '| --- | --- | --- |', ...b.rows.map((r) => `| ${r.join(' | ')} |`), '');
    } else if (b.type === 'matrix') {
      out.push(`## ${b.title}`, '', `| ${b.cols.join(' | ')} |`, `| ${b.cols.map(() => '---').join(' | ')} |`, ...b.rows.map((r) => `| ${r.join(' | ')} |`), '');
      if (b.note) out.push(b.note, '');
    } else if (b.type === 'points' || b.type === 'ranked') {
      out.push(`## ${b.title}`, '', ...b.items.map(([t, d], i) => `${b.type === 'ranked' ? `${i + 1}.` : '-'} ${t} ${d}`), '');
    } else if (b.type === 'story' || b.type === 'prose') {
      out.push(`## ${b.title}`, '', ...b.paras.flatMap((x) => [x, '']));
    } else if (b.type === 'picks') {
      out.push(`## ${b.title}`, '');
      if (b.intro) out.push(b.intro, '');
      b.items.forEach((it, i) => {
        out.push(`### ${i + 1}. ${it.name}: ${it.best}`, '', ...it.body.flatMap((x) => [x, '']));
        out.push(`Good: ${it.good.join('; ')}.`, `Not so good: ${it.weak.join('; ')}.`, ...it.facts.map(([k, v]) => `${k}: ${v}.`));
        if (it.url) out.push(`Link: ${it.url}`);
        out.push('');
      });
    } else {
      out.push(`> ${b.text} ${b.em}`, '');
    }
  }
  out.push('## FAQ', '', ...p.faq.flatMap(([q, a]) => [`**${q}** ${a}`, '']));
  if (p.sources?.length) out.push('## Sources', '', ...p.sources.map(([label, url]) => `- ${label}: ${url}`), '');
  return out.join('\n');
}
