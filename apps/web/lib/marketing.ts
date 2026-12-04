/**
 * Marketing pages (comparisons, "why now", use cases). Content lives here as data so the pages,
 * sitemap, llms.txt, JSON-LD and OG images all read one source. Facts must match the product:
 * pod lengths (formats.ts), follower count not ranked (ranking.ts), anonymous rules (safety.ts).
 */

export type PhotoKey = 'take' | 'thoughts' | 'heard' | 'kitchen' | 'hoodie' | 'nurse' | 'glasses' | 'founder' | 'carpenter' | 'fan';
export type Group = 'vs' | 'why' | 'for';

export type Block =
  | { type: 'compare'; title: string; them: string; rows: [string, string, string][] }
  | { type: 'points'; eyebrow?: string; title: string; items: [string, string][] }
  | { type: 'ranked'; title: string; items: [string, string][] }
  | { type: 'story'; title: string; paras: string[] }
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
  /** The quotable one-paragraph answer (what AI answers and featured snippets lift). */
  answer: string;
  blocks: Block[];
  faq: [string, string][];
  related: string[];
  /** Comparison pages name another product: show the trademark notice. */
  them?: string;
  updated: string;
}

const UPDATED = '2026-12-04';

export const MARKETING_PAGES: MarketingPage[] = [
  {
    path: '/vs/podcasts',
    group: 'vs',
    nav: 'vs. Podcasts',
    title: 'Poddn vs. Podcasts: Micro-Podcasting Without the Hour',
    description: 'Podcasts take mics, edits and an hour of your life. A pod takes a minute and your phone. Why micro-podcasting on Poddn beats starting a podcast.',
    keywords: ['micro podcast', 'start a podcast', 'podcast alternative', 'short podcast', 'podcast without equipment'],
    eyebrow: 'Poddn vs. podcasts',
    h1: ['Podcasts take hours.', 'Pods take a minute.'],
    lead: 'All of the voice. None of the production. Say the one thing worth saying and get heard today.',
    photo: { key: 'take', alt: 'A man on a rooftop at dusk recording a voice note on his phone, mid-sentence', position: 'center 30%' },
    answer:
      'Poddn is micro-podcasting: short voice posts called pods, from a few seconds to 15 minutes, recorded on your phone with no mic, editing or hosting. A traditional podcast asks for gear, a schedule and an audience you have to build first. A pod just asks for a take.',
    blocks: [
      {
        type: 'compare',
        title: 'Same voice. A fraction of the work.',
        them: 'Traditional podcast',
        rows: [
          ['Time to publish', 'About a minute', 'Hours per episode'],
          ['Gear', 'The phone in your pocket', 'Mics, interfaces, software'],
          ['Editing', 'None. Levelled and trimmed for you', 'Manual, or a paid editor'],
          ['Length', '3 seconds to 15 minutes', 'Usually 30 to 90 minutes'],
          ['Captions', 'Automatic on every pod', 'Extra tools, extra cost'],
          ['Getting heard', 'Reach earned per pod', 'Build an audience first'],
          ['Talking back', 'Listeners reply with their voice', 'Reviews somewhere else'],
        ],
      },
      {
        type: 'points',
        title: 'Why people trade shows for pods',
        items: [
          ['Consistency stops being a chore.', 'No weekly episode to fill. Post when you’ve got something.'],
          ['The best minute wins.', 'Every podcast hides a great minute inside an hour. A pod is just the minute.'],
          ['Your audience finds you.', 'Follower count isn’t in the ranking. Your first pod can land.'],
        ],
      },
      { type: 'line', text: 'You don’t need a show.', em: 'You need a take.' },
    ],
    faq: [
      ['Is a pod the same as a podcast?', 'Same spirit, smaller unit. A pod is one voice post: a quick thought, a take, or a deep dive up to 15 minutes. No series, no schedule, no feed to manage.'],
      ['Do I need a microphone?', 'No. Your phone’s mic is plenty. Poddn levels the volume, trims the silence and adds captions automatically.'],
      ['Should podcasters use Poddn?', 'Yes. Pods are the fastest way to test an idea, drop a take between episodes and get heard by people who haven’t found your show yet.'],
      ['Is Poddn free?', 'Yes. Listening and posting are free.'],
    ],
    related: ['/micro-podcasting', '/why-micro-podcasting-now', '/vs/tiktok'],
    updated: UPDATED,
  },
  {
    path: '/vs/tiktok',
    group: 'vs',
    nav: 'vs. TikTok',
    title: 'Poddn vs. TikTok: Say It Without Showing Your Face',
    description: 'TikTok wants your face, your lighting and your edits. Poddn just wants your take. Voice-first social for people with something to say.',
    keywords: ['tiktok alternative', 'social media without video', 'faceless content', 'audio social app', 'voice social network'],
    eyebrow: 'Poddn vs. TikTok',
    h1: ['TikTok wants your face.', 'Poddn wants your take.'],
    lead: 'No camera. No ring light. No trending audio. Just what you think, in your own voice.',
    photo: { key: 'hoodie', alt: 'A man in a hoodie recording a voice note on a rain-wet street at night, face turned away' },
    answer:
      'Poddn is a voice-first alternative to TikTok. Instead of short videos, people post pods: spoken takes from a few seconds to 15 minutes. There is no camera, no editing and no performance. The feed rewards what you say, not how you look saying it.',
    blocks: [
      {
        type: 'compare',
        title: 'Same endless feed. Nothing to film.',
        them: 'TikTok',
        rows: [
          ['What you post', 'Your voice', 'Video'],
          ['Camera', 'Never', 'Always'],
          ['Prep', 'Hit record', 'Lighting, outfit, retakes, edits'],
          ['What wins', 'The idea', 'The visuals and the trend'],
          ['How you take it in', 'Earbuds, glasses, speakers', 'Eyes on a screen'],
          ['Replies', 'Voice replies and duets', 'Comments and video replies'],
        ],
      },
      {
        type: 'points',
        title: 'What you get back when the camera’s gone',
        items: [
          ['Your face stays yours.', 'Say something bold without it following your face around the internet.'],
          ['Your hands stay free.', 'Listen while you walk, drive, cook or work. Scroll fatigue, cured.'],
          ['Your best idea wins.', 'Not your lighting. Not your editing. The idea.'],
        ],
      },
      { type: 'line', text: 'Seen is cheap.', em: 'Heard is earned.' },
    ],
    faq: [
      ['Is Poddn like TikTok for audio?', 'That’s the short version: a fast, endless feed of voices instead of videos. Swipe to the next pod, reply with your own voice.'],
      ['Do I have to show my face on Poddn?', 'Never. There’s no camera anywhere in Poddn. Adults can even post anonymously, within our community rules.'],
      ['Why would I switch from TikTok?', 'You don’t have to quit anything. Poddn is where your opinions go when you don’t feel like being on camera, which for most people is most of the time.'],
      ['Is Poddn free?', 'Yes. Listening and posting are free.'],
    ],
    related: ['/vs/x', '/not-an-influencer', '/screen-free-social'],
    them: 'TikTok',
    updated: UPDATED,
  },
  {
    path: '/vs/x',
    group: 'vs',
    nav: 'vs. X & Threads',
    title: 'Poddn vs. X and Threads: Hot Takes in a Human Voice',
    description: 'Text loses tone and invites pile-ons. On Poddn takes are spoken, replies are voices, and reach isn’t rationed by follower count.',
    keywords: ['twitter alternative', 'x alternative', 'threads alternative', 'hot takes app', 'voice tweets'],
    eyebrow: 'Poddn vs. X and Threads',
    h1: ['Text gets skimmed.', 'Voice gets heard.'],
    lead: 'Same urge to say what you think. Without the lost tone, the out-of-context screenshots or the follower-count gatekeeping.',
    answer:
      'Poddn is a voice-based alternative to X (Twitter) and Threads. Instead of typing posts, you speak pods: short voice takes with automatic captions. Tone survives, replies come back as real voices, and every pod earns its own reach regardless of follower count.',
    blocks: [
      {
        type: 'compare',
        title: 'Same instinct. Better medium.',
        them: 'X / Threads',
        rows: [
          ['What you post', 'Your voice, with captions', 'Text'],
          ['Tone', 'Comes through, sarcasm included', 'Up for interpretation'],
          ['Replies', 'Voice replies, duets, comments', 'Text replies and quotes'],
          ['Starting at zero followers', 'Your first pod can still land', 'Big accounts start ahead'],
          ['Hands-free', 'Earbuds, glasses, Alexa', 'Built for screens'],
        ],
      },
      {
        type: 'points',
        title: 'Why a voice beats a text box',
        items: [
          ['You can hear when someone means it.', 'Conviction, humor, doubt. Voice carries what text flattens.'],
          ['Bad faith is harder out loud.', 'Cruelty is easy in a reply box. It’s a lot harder in your own voice.'],
          ['Dunks become conversations.', 'Voice replies turn a pile-on into a back-and-forth people actually want to hear.'],
        ],
      },
      { type: 'line', text: 'Say it like you mean it.', em: 'Because you do.' },
    ],
    faq: [
      ['Is Poddn a Twitter alternative?', 'For people who love sharing takes, yes. It’s the same quick, opinionated feed, spoken instead of typed.'],
      ['Can people read pods instead of listening?', 'Every pod gets automatic captions and a transcript, so it’s searchable and skimmable. But the voice is the point.'],
      ['Can I argue back?', 'Please do. Reply with your own voice, or duet the pod so listeners hear both sides back to back.'],
      ['Does follower count matter on Poddn?', 'Not for reach. Follower count isn’t a ranking input. Each pod earns its own audience.'],
    ],
    related: ['/vs/tiktok', '/vs/clubhouse', '/not-an-influencer'],
    them: 'X and Threads',
    updated: UPDATED,
  },
  {
    path: '/vs/clubhouse',
    group: 'vs',
    nav: 'vs. Clubhouse & Spaces',
    title: 'Poddn vs. Clubhouse and Live Audio Rooms: No Schedule',
    description: 'Live audio rooms make you show up on time and wait for the mic. Poddn pods are there when you are: record anytime, listen anytime.',
    keywords: ['clubhouse alternative', 'twitter spaces alternative', 'social audio app', 'asynchronous audio', 'audio social network'],
    eyebrow: 'Poddn vs. Clubhouse & Spaces',
    h1: ['No stage. No schedule.', 'No waiting for the mic.'],
    lead: 'Live rooms proved people love hearing each other. Then they asked everyone to be free at the same time.',
    photo: { key: 'heard', alt: 'A woman walking at dusk with earbuds in, smiling at what she hears', position: 'center 25%' },
    answer:
      'Poddn is asynchronous social audio. Unlike live rooms on Clubhouse or X Spaces, there is nothing to schedule or attend: you record a pod whenever the thought hits, and listeners hear it whenever they want, on their phone, earbuds, smart glasses or Alexa.',
    blocks: [
      {
        type: 'compare',
        title: 'Everything good about live audio. Minus the meeting.',
        them: 'Live audio rooms',
        rows: [
          ['When it happens', 'Whenever you hit record', 'At a scheduled time'],
          ['Getting the mic', 'It’s always yours', 'Raise a hand and wait'],
          ['Missed it?', 'It’s in the feed', 'Depends if it was recorded'],
          ['Length', 'Seconds to 15 minutes', 'Often an hour or more'],
          ['Finding the good part', 'Every pod is the good part', 'Sit through the room'],
        ],
      },
      {
        type: 'points',
        title: 'Social audio, on your time',
        items: [
          ['Talk on your time.', 'The thought hits at 11pm? Say it at 11pm.'],
          ['Listen on theirs.', 'Pods line up back to back, like a radio station made of people.'],
          ['No hand-raising.', 'Nobody has to bring you on stage. Every pod is your stage.'],
        ],
      },
      { type: 'line', text: 'Audio social didn’t fail.', em: 'The schedule did.' },
    ],
    faq: [
      ['Is Poddn a Clubhouse alternative?', 'Yes, built the other way around: instead of live rooms, it’s a feed of short voice posts you can hear anytime.'],
      ['Is anything on Poddn live?', 'No. Nothing to schedule, nothing to miss. Pods are recorded, captioned and ready when you are.'],
      ['Can I have a conversation on Poddn?', 'Yes. Reply to any pod with your own voice, or duet it. Conversations build pod by pod.'],
      ['Where can I listen?', 'Phone, web, earbuds, smart glasses, Alexa and Meta Quest. The screen is optional.'],
    ],
    related: ['/vs/podcasts', '/why-micro-podcasting-now', '/screen-free-social'],
    them: 'Clubhouse and X Spaces',
    updated: UPDATED,
  },
  {
    path: '/micro-podcasting',
    group: 'why',
    nav: 'Micro-podcasting',
    title: 'Micro-Podcasting: 10 Reasons Short-Form Audio Wins',
    description: 'Micro-podcasting is the podcast shrunk to its best minute: one take, one voice. The top 10 reasons it’s beating long-form shows and video.',
    keywords: ['micro podcasting', 'micro podcast', 'short form audio', 'short podcasts', 'what is micro podcasting'],
    eyebrow: 'Micro-podcasting',
    h1: ['The top 10 reasons', 'micro-podcasting wins.'],
    lead: 'The podcast, shrunk to its best minute. Here’s why the short version is taking over.',
    photo: { key: 'thoughts', alt: 'A woman on a night bus with earbuds in, lost in thought' },
    answer:
      'Micro-podcasting means publishing short, single-take audio, from a few seconds to a few minutes, instead of long produced episodes. On Poddn these are called pods. They are faster to make, easier to finish, and built for earbuds, smart glasses and a world drowning in generated content.',
    blocks: [
      {
        type: 'ranked',
        title: 'The top 10',
        items: [
          ['It respects everyone’s time.', 'Short pods get finished. Hour-long episodes get “saved for later.”'],
          ['The barrier is a button.', 'No gear, no editing, no hosting. If you can leave a voice note, you can micro-podcast.'],
          ['A voice is proof of a human.', 'Generated text and video are everywhere. A real voice with a real opinion is the scarce thing.'],
          ['It fits in the gaps.', 'The commute, the queue, the walk to the car. Micro-podcasts live where long shows can’t.'],
          ['Ears are free real estate.', 'Earbuds, smart glasses and speakers reach people when screens can’t.'],
          ['Consistency gets easy.', 'Daily is simple when an “episode” takes a minute.'],
          ['New voices can break through.', 'On Poddn, reach is earned per pod. Follower count isn’t in the ranking.'],
          ['Conversations beat broadcasts.', 'Voice replies and duets turn one take into a thread of people talking.'],
          ['Captions make it findable.', 'Every pod is transcribed, so a good point gets found by people and by search.'],
          ['Nobody has to be an influencer.', 'No brand, no niche. Just something to say. Everyone has that.'],
        ],
      },
      { type: 'line', text: 'Long-form had its hour.', em: 'This is the minute.' },
    ],
    faq: [
      ['What is a micro-podcast?', 'A short, single-take audio post: one idea, one voice, usually a few minutes or less. On Poddn, they’re called pods.'],
      ['How long is a micro-podcast?', 'On Poddn, a quick thought runs up to 30 seconds, a take up to 90 seconds, an extended thought up to 5 minutes and a deep dive up to 15.'],
      ['Where can I start a micro-podcast?', 'Poddn is built for it. Record a pod and it lands in a feed of real listeners, captioned and levelled automatically.'],
      ['Do micro-podcasts replace podcasts?', 'They do something podcasts can’t: get one idea heard today. Plenty of podcasters post pods between episodes.'],
    ],
    related: ['/vs/podcasts', '/why-micro-podcasting-now', '/public-voice-notes'],
    updated: UPDATED,
  },
  {
    path: '/why-micro-podcasting-now',
    group: 'why',
    nav: 'Why now',
    title: 'Why Micro-Podcasting Works Now (and Didn’t Before)',
    description: 'Audio social was tried before. It stalled on gear, schedules and screens. Here’s what changed, and why everyone with an opinion has an audience now.',
    keywords: ['why audio social failed', 'future of podcasting', 'voice social media', 'audio social trends', 'micro podcasting trend'],
    eyebrow: 'Why now',
    h1: ['Audio social was early.', 'Now it’s on time.'],
    lead: 'Voice posts were tried before. They stalled for reasons that no longer exist.',
    answer:
      'Earlier audio-social products struggled because recording took effort, live rooms needed everyone online at once, and listening still meant a screen. Today phones record clean audio, earbuds and smart glasses make listening hands-free, captions make voice searchable, and generated content has made real human opinions scarce. That is the opening Poddn is built for.',
    blocks: [
      {
        type: 'points',
        eyebrow: 'Then',
        title: 'What held it back',
        items: [
          ['Recording was work.', 'Good audio meant a mic, a quiet room and an hour in an editor.'],
          ['Live meant scheduled.', 'Audio rooms asked everyone to be free at the same time. Life said no.'],
          ['Listening meant a screen.', 'You still had to pull out your phone and tap through.'],
          ['Reach went to the famous.', 'New voices talked to empty rooms while big accounts got the airtime.'],
        ],
      },
      {
        type: 'points',
        eyebrow: 'Now',
        title: 'What changed',
        items: [
          ['Phones became studios.', 'Phones and earbuds capture clean audio, and Poddn levels and trims it for you.'],
          ['Ears went always-on.', 'Earbuds, smart glasses and smart speakers made listening hands-free.'],
          ['Captions made voice skimmable.', 'Automatic transcripts make a spoken take as searchable as a written one.'],
          ['AI made humans scarce.', 'When anyone can generate a post, a real voice with a real opinion is worth more.'],
        ],
      },
      { type: 'line', text: 'Everybody has an opinion.', em: 'Now everybody has an audience.' },
    ],
    faq: [
      ['Why did audio social apps fade before?', 'Mostly friction. Live rooms needed everyone at the same time, recording took effort, and great moments vanished when the room ended.'],
      ['What makes Poddn different?', 'It’s asynchronous, short and screen-optional: record a pod anytime, listen anytime, on any device, with reach earned per pod instead of per follower.'],
      ['Do I need to be a creator to use Poddn?', 'No. Poddn is for anyone with an opinion, which is everyone.'],
      ['Is now really different?', 'The hardware is in everyone’s ears, captions are automatic, and feeds are full of generated content. Human voices have never stood out more.'],
    ],
    related: ['/micro-podcasting', '/not-an-influencer', '/vs/clubhouse'],
    updated: UPDATED,
  },
  {
    path: '/not-an-influencer',
    group: 'why',
    nav: 'Not an influencer',
    title: 'Not an Influencer? Good. You Still Have an Opinion.',
    description: 'You don’t want to be famous. You just want to say what you think and be heard. Poddn is social for people with opinions, not personal brands.',
    keywords: ['share opinions online', 'social media for normal people', 'post without being an influencer', 'opinion app', 'voice opinions'],
    eyebrow: 'For the rest of us',
    h1: ['You don’t want to be an influencer.', 'You still have an opinion.'],
    lead: 'No brand. No niche. No posting schedule. Just the thing you’ve been saying in the car all week.',
    photo: { key: 'nurse', alt: 'A nurse on her break, sitting on a bench outside a hospital at dusk, speaking into her phone' },
    answer:
      'Poddn is a voice social network for people who have opinions but no interest in becoming influencers. You post short voice takes called pods: no camera, no persona, and no follower count to grow before anyone hears you. Every pod earns its own reach.',
    blocks: [
      {
        type: 'points',
        title: 'Opinions were never the problem. The influencer tax was.',
        items: [
          ['No camera.', 'Nobody needs to see your kitchen, your face or your outfit.'],
          ['No persona.', 'Sound like you. That’s the whole strategy.'],
          ['No grind.', 'Post when you’ve got something. Disappear when you don’t.'],
          ['No head start needed.', 'Follower count isn’t in the ranking. Your first pod can find its people.'],
        ],
      },
      {
        type: 'story',
        title: 'The best takes come from people who aren’t trying.',
        paras: [
          'The nurse with thoughts on hospital staffing. The mechanic who knows which cars to avoid. The teacher who has watched every parenting trend come and go.',
          'None of them want a following. All of them have something worth hearing. That’s who Poddn is for.',
        ],
      },
      { type: 'line', text: 'Influence is optional.', em: 'Opinions aren’t.' },
    ],
    faq: [
      ['Do I need followers to be heard on Poddn?', 'No. Follower count isn’t a ranking input. Each pod earns its own reach.'],
      ['Can I post anonymously?', 'Adults 18+ with accounts at least 3 days old can post up to 3 anonymous pods a day. Moderators can still see who posted, so the rules still apply.'],
      ['What would I even talk about?', 'Whatever you keep bringing up at dinner. Work, sports, money, relationships, the thing that annoyed you this morning.'],
      ['Isn’t it weird to post my voice?', 'For about one pod. Then it’s the most natural way to say what you think.'],
    ],
    related: ['/vs/tiktok', '/for/experts', '/public-voice-notes'],
    updated: UPDATED,
  },
  {
    path: '/screen-free-social',
    group: 'why',
    nav: 'Screen-free social',
    title: 'Screen-Free Social Media on Earbuds, Glasses and Alexa',
    description: 'Social media you can hear with your phone in your pocket. Poddn plays a feed of real voices on earbuds, smart glasses, Alexa and Meta Quest.',
    keywords: ['screen free social media', 'social media for smart glasses', 'audio feed', 'hands free social media', 'alexa social app'],
    eyebrow: 'Screen-free social',
    h1: ['Social media.', 'Phone in your pocket.'],
    lead: 'A feed of real people talking, on your earbuds, your glasses, your kitchen speaker. Look up. Keep listening.',
    photo: { key: 'glasses', alt: 'A man in smart glasses and earbuds walking across a city bridge at blue hour, smiling as he listens' },
    answer:
      'Poddn is screen-free social media. Its feed is made of short voice posts called pods that play back to back like radio, so you can listen on earbuds, smart glasses, Alexa or Meta Quest without looking at a screen, and skip, like or reply by voice.',
    blocks: [
      {
        type: 'points',
        title: 'One feed. Every device you already own.',
        items: [
          ['Earbuds', 'Next and back on your buds move through the feed.'],
          ['Smart glasses', 'Pair once and your feed follows you out the door.'],
          ['Alexa', 'Your feed in the kitchen while your hands are busy.'],
          ['Meta Quest', 'A listening room in VR, controllers optional.'],
        ],
      },
      {
        type: 'points',
        title: 'Why your eyes deserve the day off',
        items: [
          ['Scroll less. Absorb more.', 'Audio leaves room to walk, cook, drive and think.'],
          ['Your voice does the tapping.', 'Say “next,” “like that” or “who’s this” and keep moving.'],
          ['People, not pixels.', 'Every pod is a real person’s voice. No filters to measure yourself against.'],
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
    related: ['/vs/tiktok', '/vs/clubhouse', '/for/sports-fans'],
    updated: UPDATED,
  },
  {
    path: '/public-voice-notes',
    group: 'why',
    nav: 'Public voice notes',
    title: 'Public Voice Notes: Your Best Ones Deserve an Audience',
    description: 'You already send voice notes. Poddn makes them public, captioned and heard by people who care. Your best voice notes, with an audience.',
    keywords: ['public voice notes', 'voice note app', 'share voice messages', 'voice memo social', 'voice notes social media'],
    eyebrow: 'Voice notes, unlocked',
    h1: ['Your best voice notes', 'are stuck in group chats.'],
    lead: 'You already talk to your phone every day. What if the good ones reached more than three friends?',
    photo: { key: 'kitchen', alt: 'A woman at a kitchen counter at night laughing as she records a voice note' },
    answer:
      'Poddn is a social network of public voice notes. You record a pod the same way you’d send a voice message, and instead of disappearing into a group chat, it’s captioned, cleaned up and played to listeners who care about the topic.',
    blocks: [
      {
        type: 'points',
        title: 'Same habit. Bigger room.',
        items: [
          ['Same thumb, same mic.', 'If you can send a voice note, you can post a pod.'],
          ['Cleaned up for you.', 'Volume levelled, silence trimmed, captions added. Automatically.'],
          ['Heard by the right people.', 'Topics put your pod in front of listeners who actually care.'],
          ['Replies come back as voices.', 'It feels like the group chat, with a few more people in it.'],
        ],
      },
      { type: 'line', text: 'You were already podcasting.', em: 'You just had three listeners.' },
    ],
    faq: [
      ['What’s the difference between a voice note and a pod?', 'Audience. A voice note goes to a chat. A pod goes to a feed of listeners: captioned, levelled and easy to reply to.'],
      ['Are pods private?', 'Pods are public by design. Don’t post anything you wouldn’t want strangers to hear.'],
      ['How long can a pod be?', 'From 3 seconds up to 15 minutes: a quick thought to a deep dive.'],
      ['Can I delete a pod?', 'Anytime. It disappears from every feed and its audio is deleted.'],
    ],
    related: ['/not-an-influencer', '/micro-podcasting', '/vs/podcasts'],
    updated: UPDATED,
  },
  {
    path: '/for/founders',
    group: 'for',
    nav: 'For founders',
    title: 'Poddn for Founders: Build in Public, Out Loud',
    description: 'Investors and customers don’t want another thread. They want to hear conviction. Founders use Poddn to build in public in their own voice.',
    keywords: ['build in public', 'founder content', 'startup podcast', 'founder voice notes', 'startup updates'],
    eyebrow: 'For founders',
    h1: ['Build in public.', 'Out loud.'],
    lead: 'Your conviction doesn’t fit in a thread. Let people hear it.',
    photo: { key: 'founder', alt: 'A founder walking down a sidewalk in the morning with a coffee, recording a voice note' },
    answer:
      'Poddn lets founders build in public with short voice posts called pods: a 90-second update, a lesson learned, a take on the market. Voice carries conviction that text can’t, captions make every pod searchable, and customers can reply in their own voice.',
    blocks: [
      {
        type: 'points',
        title: 'The pods founders post',
        items: [
          ['The Monday update.', 'What shipped, what broke, what’s next. Ninety seconds.'],
          ['The lesson that cost you.', 'The hire, the pivot, the pricing mistake. What people actually want to hear.'],
          ['The contrarian take.', 'Your market believes one wrong thing. Say it.'],
          ['The thank-you.', 'Name the customer who made your week. Out loud lands harder.'],
        ],
      },
      {
        type: 'points',
        title: 'Why voice wins for founders',
        items: [
          ['Conviction is audible.', 'People can hear when you believe it. That’s the whole pitch.'],
          ['Fast beats polished.', 'A minute between meetings beats the blog post you never finish.'],
          ['Feedback talks back.', 'Customers and peers reply in their own voice. Real signal, no surveys.'],
        ],
      },
      { type: 'line', text: 'Your pitch has a voice.', em: 'Use it.' },
    ],
    faq: [
      ['Why should founders use Poddn?', 'Because building in public works better when people can hear you. Pods are fast, carry conviction and reach listeners who don’t follow you yet.'],
      ['What do founders post?', 'Weekly updates, hard lessons, market takes and customer wins. Anything you’d tell a smart friend over coffee.'],
      ['Is Poddn good for B2B?', 'Business, startups, money and career are core topics on Poddn, so your takes land with people who care about them.'],
      ['Can I talk about my startup anonymously?', 'Adults can post up to 3 anonymous pods a day, handy for the honest stuff, within our community rules.'],
    ],
    related: ['/for/experts', '/micro-podcasting', '/vs/x'],
    updated: UPDATED,
  },
  {
    path: '/for/experts',
    group: 'for',
    nav: 'For experts',
    title: 'Poddn for Experts: Your Know-How in 90 Seconds',
    description: 'Nurses, mechanics, teachers, carpenters, lawyers: the people who know things rarely have time to post. Poddn turns expertise into 90-second pods.',
    keywords: ['share expertise', 'expert content', 'professional voice notes', 'thought leadership audio', 'trades content'],
    eyebrow: 'For people who know things',
    h1: ['Twenty years of experience.', 'Ninety seconds to share it.'],
    lead: 'The best advice online should come from people who’ve done the job. Most of them don’t have time to write it down.',
    photo: { key: 'carpenter', alt: 'A veteran carpenter leaning on his workbench, speaking into his phone in a sunlit workshop' },
    answer:
      'Poddn gives working experts (tradespeople, clinicians, teachers, lawyers, engineers) a fast way to share what they know: short voice posts called pods, recorded in a minute with no writing or editing. Expertise sounds different out loud, and listeners can tell.',
    blocks: [
      {
        type: 'points',
        title: 'Expertise sounds different out loud.',
        items: [
          ['No writing required.', 'Explain it like you would to an apprentice. That’s the pod.'],
          ['Credibility is audible.', 'Listeners hear the difference between someone who read about it and someone who did it.'],
          ['Your field, your feed.', 'Topics from health to money to career put your pod in front of people who care.'],
        ],
      },
      {
        type: 'story',
        title: 'The internet is full of advice from people who’ve never done the job.',
        paras: [
          'The carpenter who knows why that shelf will sag. The nurse who knows which symptom actually matters. The accountant who knows the deduction everyone misses.',
          'That knowledge lives in break rooms and on job sites. Poddn puts it where people can hear it.',
        ],
      },
      { type: 'line', text: 'You earned the experience.', em: 'Let it be heard.' },
    ],
    faq: [
      ['Why should professionals post on Poddn?', 'A minute of your voice beats an hour of writing. Pods are the fastest way to share what you know with people who want to hear it.'],
      ['Do I need to be a content creator?', 'No. You need to know your stuff. Poddn handles the audio cleanup and the captions.'],
      ['Can I give professional advice?', 'Share experience and perspective freely. For regulated advice (medical, legal, financial), keep it general and follow your profession’s rules.'],
      ['Will my pods reach the right people?', 'Pods are tagged by topic, and reach is earned per pod, not by how many followers you already have.'],
    ],
    related: ['/not-an-influencer', '/for/founders', '/micro-podcasting'],
    updated: UPDATED,
  },
  {
    path: '/for/sports-fans',
    group: 'for',
    nav: 'For sports fans',
    title: 'Poddn for Sports Fans: Your Take Before the Post-Game Show',
    description: 'Final whistle, hot take, now. Poddn is where sports fans say what they think in their own voice, and other fans argue back with theirs.',
    keywords: ['sports hot takes', 'sports talk app', 'sports podcast', 'fan opinions', 'sports radio alternative'],
    eyebrow: 'For sports fans',
    h1: ['Your take.', 'Before the post-game show.'],
    lead: 'Final whistle. Hot take. Out loud, in your own voice, while it still matters.',
    photo: { key: 'fan', alt: 'A sports fan in a blue jersey outside a stadium at night, shouting a take into his phone' },
    answer:
      'Poddn is a voice-first home for sports talk. Fans post pods, short spoken takes, right after the game, and other fans reply with their own voices or duet the take. It’s sports radio where everyone gets the mic.',
    blocks: [
      {
        type: 'points',
        title: 'Sports talk was always meant to be heard.',
        items: [
          ['Seconds, not paragraphs.', 'The take is freshest at the final whistle. Say it then.'],
          ['Arguments with actual voices.', 'Reply to or duet a take you can’t stand. Listeners hear both sides back to back.'],
          ['Listen on the way out.', 'Earbuds in, walking to the car, hearing what every other fan thought.'],
        ],
      },
      {
        type: 'points',
        title: 'The pods fans post',
        items: [
          ['The overreaction.', 'Fire the coach. Trade everyone. Thirty seconds of pure emotion.'],
          ['The film-room breakdown.', 'Five minutes on why one play decided everything.'],
          ['The prediction.', 'On the record, in your own voice. Receipts included.'],
        ],
      },
      { type: 'line', text: 'Sports radio,', em: 'except everyone gets the mic.' },
    ],
    faq: [
      ['Is Poddn good for sports talk?', 'It’s built for it: fast voice takes, voice replies and duets, and a Sports topic full of fans who want to argue.'],
      ['Can I start a sports micro-podcast?', 'Every pod is a micro-podcast. Post after every game and you’ve got a show, without the production.'],
      ['Can I hear sports takes hands-free?', 'Yes. Pods play back to back on earbuds, smart glasses or Alexa.'],
      ['Do I need followers for my takes to be heard?', 'No. Reach is earned per pod, not per follower.'],
    ],
    related: ['/screen-free-social', '/vs/x', '/micro-podcasting'],
    updated: UPDATED,
  },
];

export const HUB_PATH = '/why-poddn';

export const GROUP_LABELS: Record<Group, string> = {
  vs: 'Poddn vs. everything else',
  why: 'Why now',
  for: 'Made for',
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

/** Slugs for a `/vs/[slug]` or `/for/[slug]` route. */
export function slugsIn(group: 'vs' | 'for'): { slug: string }[] {
  return pagesIn(group).map((p) => ({ slug: p.path.split('/').pop()! }));
}

/** Plain-text rendering of a page (llms-full.txt). */
export function pageAsText(p: MarketingPage): string {
  const out: string[] = [`# ${p.h1.join(' ')}`, '', p.lead, '', `In short: ${p.answer}`, ''];
  for (const b of p.blocks) {
    if (b.type === 'compare') {
      out.push(`## ${b.title}`, '', `| | Poddn | ${b.them} |`, '| --- | --- | --- |', ...b.rows.map((r) => `| ${r.join(' | ')} |`), '');
    } else if (b.type === 'points' || b.type === 'ranked') {
      out.push(`## ${b.title}`, '', ...b.items.map(([t, d], i) => `${b.type === 'ranked' ? `${i + 1}.` : '-'} ${t} ${d}`), '');
    } else if (b.type === 'story') {
      out.push(`## ${b.title}`, '', ...b.paras.flatMap((x) => [x, '']));
    } else {
      out.push(`> ${b.text} ${b.em}`, '');
    }
  }
  out.push('## FAQ', '', ...p.faq.flatMap(([q, a]) => [`**${q}** ${a}`, '']));
  return out.join('\n');
}
