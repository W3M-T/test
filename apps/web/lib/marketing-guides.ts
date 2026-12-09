/**
 * Roundups, the newer comparisons and "What is Poddn?". Same shape as the pages in marketing.ts,
 * which collects them into MARKETING_PAGES.
 *
 * These pages name other products, so they follow three rules:
 *  1. Every fact about another product comes from its own store listing or site (`sources`), and
 *     the page says when that was checked (`checked`). Re-check and bump both dates together.
 *  2. Every roundup entry says what the product is good at and where it falls short, ours included.
 *  3. Nothing here is a test result, a user count of ours, a quote from a user or a review. We
 *     haven't run any of those, so the copy doesn't claim them.
 */
import type { MarketingPage } from './marketing';

/** First published. */
const PUBLISHED = '2026-12-09';
/** Last day the facts about other products were checked (US App Store lookups, official sites). */
const CHECKED = 'December 9, 2026';

const BYLINE = 'the Poddn team';
const DISCLOSURE = 'We make Poddn, which is one of the apps on this list. We’ve said where the others are better.';
const FREE: [string, string] = ['Is Poddn free?', 'Yes. Listening and posting are free.'];

const store = (id: number) => `https://apps.apple.com/us/app/id${id}`;

export const GUIDE_PAGES: MarketingPage[] = [
  // ------------------------------------------------------------------ comparisons
  {
    path: '/vs/peanut',
    group: 'vs',
    nav: 'vs. Peanut',
    title: 'Poddn vs. Peanut: Which Parent App Fits You?',
    description: 'Peanut helps moms meet moms nearby. Poddn is every kind of parent talking out loud, no camera. What each does best, and when to use both.',
    keywords: ['peanut app alternative', 'apps like peanut', 'peanut app for dads', 'mom friends app', 'parent community app'],
    eyebrow: 'Poddn vs. Peanut',
    h1: ['Peanut finds you a mom friend.', 'Poddn finds you a voice.'],
    lead: 'They sound similar and they’re after different things. One is for meeting people. The other is for being heard. Plenty of parents will want both.',
    photo: { key: 'bench', alt: 'A grandfather on a park bench talking on his phone and smiling, a small child on a scooter in the distance' },
    answer:
      'Peanut and Poddn solve different problems. Peanut is an app for women that helps moms meet other moms nearby, with swipe-to-match, groups and chat, mostly in text. Poddn is a voice-only network for every kind of parent, dads and grandparents included, where people post short recordings called pods and reply out loud. Choose Peanut to make local mom friends, choose Poddn to talk and listen hands-free, and use both if you want both.',
    blocks: [
      {
        type: 'compare',
        title: 'Different jobs, side by side.',
        them: 'Peanut',
        rows: [
          ['Made for', 'Every kind of parent', 'Women, through all stages of motherhood'],
          ['The main thing you do', 'Record and listen to voice pods', 'Swipe to meet moms nearby, then chat'],
          ['How you talk', 'Out loud', 'Mostly text'],
          ['Friends near you', 'No. It isn’t location based', 'Yes. That’s the point'],
          ['Who you are', '@username only', 'A selfie-verified profile'],
          ['Asking anonymously', 'Up to 3 anonymous pods a day, adults only', 'Incognito Mode'],
          ['Hands free', 'Earbuds, glasses, Alexa', 'Built for a screen'],
          ['Cost', 'Free', 'Free, with optional Peanut Plus'],
        ],
      },
      {
        type: 'points',
        title: 'Which one, when',
        items: [
          ['Peanut, if you want a friend nearby.', 'You’ve moved, or everyone you know is still at work, and you want an actual person to push a stroller with. Peanut is built for exactly that, and it’s good at it.'],
          ['Poddn, if you want to say it out loud.', 'You don’t need a new friend tonight. You need to say the thing and hear someone say “same.” And you’d rather talk than type.'],
          ['Poddn, if you’re not a mom.', 'Dads, grandparents, step-parents and guardians are raising kids too. Poddn has a tag, and a welcome, for each of you.'],
          ['Both, honestly.', 'One gets you a coffee date. The other gets you through the drive home from it.'],
        ],
      },
      {
        type: 'prose',
        title: 'What Peanut got right',
        paras: [
          'Credit where it’s due. Peanut worked out years ago that new moms are lonely in a very specific way, and built something its listing says more than 5 million women have joined. Checking every profile with a selfie is a smart answer to a real safety problem.',
          'Where we went a different way is the format. Typing a careful post takes two hands and a quiet minute, and parents rarely have either. Voice takes the minute you’ve already got: the pickup line, the walk back from the bus stop, the ten minutes after bedtime when you’re too tired to type and too wound up to sleep.',
          'We also wanted the door open wider. A lot of parenting happens outside the mom-of-a-baby years: a dad on his own, a grandmother raising her daughter’s kids, a step-parent working out where they fit. If that’s you, [there’s a page for you](/why-poddn).',
        ],
      },
      { type: 'line', text: 'Find your people.', em: 'Then hear them.' },
    ],
    faq: [
      ['Is Poddn an alternative to Peanut?', 'It can be, but they do different jobs. Peanut is for meeting mom friends near you. Poddn is for talking and listening in short voice recordings. Many parents could use both.'],
      ['Can dads use Peanut?', 'Peanut describes itself as an app connecting women through all stages of motherhood. Poddn is for every kind of parent, including dads, grandparents, step-parents and guardians.'],
      ['Does Poddn help me meet parents near me?', 'No. Poddn isn’t location based. You find parents by category and by tags such as #Moms, #Dads or #Toddlers.'],
      ['Are Poddn’s pods the same as Peanut’s Pods?', 'No. In 2021 Peanut launched live audio rooms that it called Pods. A pod on Poddn is a short recording, up to 3 minutes, that you can listen to whenever you like.'],
      ['Can I post anonymously on both?', 'Peanut has an Incognito Mode. On Poddn, adults 18 and over with accounts at least 3 days old can post up to 3 anonymous pods a day.'],
      FREE,
    ],
    related: ['/best/apps-for-parents-to-talk', '/for/moms', '/for/dads'],
    them: 'Peanut',
    checked: CHECKED,
    sources: [
      ['Peanut on the App Store', store(1178656034)],
      ['TechCrunch on Peanut’s live audio rooms (2021)', 'https://techcrunch.com/2021/04/27/social-networking-app-for-women-peanut-adds-live-audio-rooms'],
    ],
    published: PUBLISHED,
    updated: PUBLISHED,
  },
  {
    path: '/vs/reddit',
    group: 'vs',
    nav: 'vs. Reddit',
    title: 'Poddn vs. Reddit for Parents: r/Parenting, Out Loud',
    description: 'Reddit’s parenting communities are the best archive of answers there is. Poddn is where you hear a parent say it. How they differ, and when each wins.',
    keywords: ['reddit parenting alternative', 'r/parenting', 'parenting advice forum', 'anonymous parenting advice', 'parenting community'],
    eyebrow: 'Poddn vs. Reddit',
    h1: ['Reddit has every answer.', 'Poddn has the voice saying it.'],
    lead: 'r/Parenting at 3am is one of the internet’s good things. It’s also a wall of text from strangers you can’t hear. Here’s when to reach for which.',
    photo: { key: 'night', alt: 'A tired mom sitting on the kitchen floor at night, smiling as she records a voice note, toys on the tiles' },
    answer:
      'Reddit’s parenting communities, such as r/Parenting, r/Mommit and r/daddit, are text forums with a huge searchable archive, open to anyone. Poddn is a voice-only network just for parents, where people post short recordings called pods and answer each other out loud. Reddit is better for finding an existing answer fast. Poddn is better for being heard, hearing tone and listening hands-free.',
    blocks: [
      {
        type: 'compare',
        title: 'Read it, or hear it.',
        them: 'Reddit',
        rows: [
          ['What it’s made of', 'Voice pods, up to 3 minutes', 'Text posts and comment threads'],
          ['Who answers', 'Parents', 'Anyone'],
          ['Years of old answers', 'Not yet. We’re new', 'Unbeatable'],
          ['Tone', 'You can hear it', 'You have to guess'],
          ['Your name', '@username', 'Username'],
          ['Sorting', 'Each pod earns its own reach', 'Upvotes and downvotes'],
          ['Hands free', 'Earbuds, glasses, Alexa', 'Reading and typing'],
          ['Cost', 'Free', 'Free'],
        ],
      },
      {
        type: 'points',
        title: 'Which one, when',
        items: [
          ['Reddit, when you need the answer now.', 'It’s 3am and you need to know whether this rash, this regression or this refusal to nap is normal. Someone asked last year. Search it.'],
          ['Poddn, when you need a person.', 'You already know it’s normal. You just want to say out loud that it’s hard, and hear a human being say they’ve been there.'],
          ['Reddit, when you want twenty opinions.', 'Threads are great at collecting every angle on a decision, including the ones you didn’t want.'],
          ['Poddn, when your hands are full.', 'You can’t read a thread while you’re driving or doing bath time. You can listen.'],
        ],
      },
      {
        type: 'prose',
        title: 'The thing text can’t do',
        paras: [
          'Here’s a sentence: “Have you tried a consistent bedtime?” Read it in a comment and it lands like a slap. Hear a tired dad say the same words, laughing a little at himself because he knows how it sounds, and it’s just a guy trying to help.',
          'That’s most of the difference. Reddit’s parenting communities are full of kind, smart people, and the format still strips the kindness out. On Poddn the same advice arrives with a voice attached, and it’s a lot harder to be cruel out loud.',
          'We’re not going to pretend we beat the archive. Years of answers, sorted by thousands of votes, is a remarkable thing, and we don’t have it. **Keep Reddit for looking things up.** Come here when looking it up isn’t what you need.',
        ],
      },
      { type: 'line', text: 'Look it up there.', em: 'Talk it out here.' },
    ],
    faq: [
      ['Is Poddn like Reddit for parents?', 'Both are places where parents ask questions and share experiences under a username. Reddit is text threads open to anyone. Poddn is short voice recordings from parents, with voice replies.'],
      ['Which is better for parenting advice, Reddit or Poddn?', 'Reddit is better for finding an existing answer quickly, because of its large searchable archive. Poddn is better when you want to hear from other parents in their own voices, or listen hands-free.'],
      ['Can I be anonymous on both?', 'Both show a username rather than your real name. On Poddn, adults 18 and over can also post up to 3 fully anonymous pods a day once their account is 3 days old.'],
      ['Does Poddn have upvotes and downvotes?', 'No. You can like, save, share or reply to a pod. There is no downvote.'],
      FREE,
    ],
    related: ['/vs/facebook-groups', '/best/apps-for-parents-to-talk', '/for/dads'],
    them: 'Reddit',
    published: PUBLISHED,
    updated: PUBLISHED,
  },

  // ------------------------------------------------------------------ roundups
  {
    path: '/best/apps-for-parents-to-talk',
    group: 'best',
    nav: 'Best apps for parents to talk',
    title: '7 Best Apps for Parents to Talk to Other Parents',
    description: 'Where parents actually talk: Peanut, Reddit, Facebook groups, What to Expect, Pattr, Mumsnet and Poddn. What each is best at, and where it falls short.',
    keywords: ['best apps for parents', 'apps for parents to connect', 'parenting community app', 'apps to talk to other moms', 'apps for dads', 'peanut app alternatives'],
    eyebrow: 'Roundup · Parent communities',
    h1: ['Seven places parents actually talk.', 'And which one you need tonight.'],
    lead: 'There’s no best parenting app. There’s the one that fits what you need right now: a friend down the street, an answer at 3am, or somebody to just hear you out.',
    photo: { key: 'porch', alt: 'A grandmother on a porch swing at golden hour with earbuds in, smiling at what she hears', position: 'center 30%' },
    answer:
      'The best app for talking to other parents depends on what you need. For meeting mom friends nearby, Peanut. For a searchable answer to almost any parenting question, Reddit. For your own town and school, Facebook groups. For pregnancy and a baby’s first year, What to Expect. For a dads-only space, Pattr. For blunt advice from UK parents, Mumsnet. For saying it out loud and hearing real voices back, with no camera and every kind of parent welcome, Poddn.',
    blocks: [
      {
        type: 'prose',
        title: 'First: what do you actually need?',
        paras: [
          'Most lists of parenting apps rank them as if they were all doing the same job. They aren’t. A tracker that tells you the baby is the size of an avocado is a different thing from a group for your street, and both are different from somewhere to say “bedtime took two hours and I cried in the hallway.”',
          'So before the list, three questions. **Do you need people nearby, or people in the same season?** A local group can lend you a car seat. A stranger three time zones away with a kid the same age can tell you it’s normal. **Do you need an answer, or do you need to be heard?** Search is good at the first one and useless at the second. **And how do you want to show up?** Under your real name, a username, or nothing at all.',
          'Your answers pick the app. We’ve listed ours first because it’s ours, and the rest by what they’re best at.',
        ],
      },
      {
        type: 'picks',
        title: 'The seven',
        items: [
          {
            name: 'Poddn',
            us: true,
            best: 'Best for saying it out loud and hearing voices back',
            body: [
              'This one’s ours. Poddn is the only place on this list where nobody types the main thing. You press record and talk for up to three minutes: a vent, a tip, a win, a question or something funny. Other parents answer in their own voices. You can hear when somebody is being kind. You can hear when they’re laughing with you.',
              'It’s built for every kind of parent, not only moms: dads, grandparents, step-parents, single parents, foster and adoptive parents, guardians. And there’s no camera anywhere in it, so the honest stuff about family life never comes with a picture of your kid attached.',
              'The catch: Poddn is new. The community is smaller than anything else here, and it won’t find you a friend on your street. Think of it as the place for being heard, alongside whichever of the others handles your logistics.',
            ],
            good: ['Voice, so tone and warmth come through', 'Every kind of parent, with a tag for each', 'No camera, and only your @username is shown', 'Hands-free on earbuds, smart glasses and Alexa', 'Adults can post anonymously when it’s heavy'],
            weak: ['New, with a smaller community than the rest', 'Not local: no neighborhood or school groups', 'No years-deep archive of old answers yet'],
            facts: [['Who it’s for', 'Every kind of parent'], ['How you talk', 'Voice pods and voice replies'], ['Cost', 'Free']],
          },
          {
            name: 'Peanut',
            url: 'https://www.peanut-app.io',
            best: 'Best for making mom friends near you',
            body: [
              'Peanut is the big one for moms, and it has earned that. Its listing says more than 5 million women have joined. The core idea is borrowed from dating apps: you swipe to meet moms nearby who are at a similar stage, match, and chat.',
              'Around that there are groups for newborn care, toddler moms and many more, a place to ask questions, and an Incognito Mode for the things you’d rather not ask with your face next to them. Profiles are checked with selfie verification. There’s a closer look in [Poddn vs. Peanut](/vs/peanut).',
            ],
            good: ['Real, local friendships, not only online ones', 'Selfie-verified profiles', 'Incognito Mode for anonymous questions', 'Groups for most stages of motherhood'],
            weak: ['Built for women, so dads, grandpas and many guardians aren’t who it’s for', 'Mostly swiping and text, which wants your eyes and thumbs', 'Finding friends faster is a paid add-on, Peanut Plus'],
            facts: [['Who it’s for', 'Women, through all stages of motherhood'], ['How you talk', 'Text, groups and one-to-one chat'], ['Cost', 'Free, with an optional paid plan']],
          },
          {
            name: 'Reddit',
            url: 'https://www.reddit.com/r/Parenting/',
            best: 'Best for a straight answer at 3am',
            body: [
              'Reddit isn’t a parenting app. It’s just where an enormous amount of parenting conversation happens: r/Parenting, r/Mommit, r/daddit, r/NewParents, and a community for nearly any situation you can name.',
              'Its superpower is the archive. Whatever is happening in your house at 3am has happened to somebody else, and they wrote it down, and forty people answered. You post under a username, so people are honest. Sometimes more honest than you wanted. We compare the two in [Poddn vs. Reddit](/vs/reddit).',
            ],
            good: ['Almost any question has already been asked and answered', 'Usernames, not real names', 'A community for nearly every kind of family', 'Free'],
            weak: ['Anyone can answer, parent or not, kind or not', 'Long text threads are hard to read with a baby on your arm', 'Tone is easy to misread in writing'],
            facts: [['Who it’s for', 'Everyone'], ['How you talk', 'Text posts and comment threads'], ['Cost', 'Free']],
          },
          {
            name: 'Facebook groups',
            url: 'https://www.facebook.com/groups/',
            best: 'Best for your own town and school',
            body: [
              'If you want to know which pediatrician is taking new patients, whether the splash pad is open, or who’s selling a double stroller, the local parents’ group on Facebook is still hard to beat. Most towns, schools and neighborhoods seem to have one.',
              'The trade-off is that it’s you in there. Your name, your photo, and quite possibly your neighbor, your boss and your mother-in-law reading along. That’s fine for stroller questions. It’s less fine for the things that are actually keeping you up. More in [Poddn vs. Facebook groups](/vs/facebook-groups).',
            ],
            good: ['Truly local: your town, your school, your street', 'Great for practical stuff, hand-me-downs and recommendations', 'Most parents already have an account'],
            weak: ['Your profile and name come with you', 'Comment threads can turn judgmental fast', 'A group is only as good as whoever runs it'],
            facts: [['Who it’s for', 'Everyone, group by group'], ['How you talk', 'Text posts, photos and comments'], ['Cost', 'Free']],
          },
          {
            name: 'What to Expect',
            url: 'https://www.whattoexpect.com',
            best: 'Best for pregnancy and the first year',
            body: [
              'What to Expect is a pregnancy and baby tracker first: week-by-week development, a feeding and diaper log, expert-reviewed articles. Its listing says more than 15 million parents trust it. Attached to all of that is a community where you can talk with other parents.',
              'If you’re pregnant or have a new baby, this may be the most useful single download on the list, because the conversation sits right beside the tracking. BabyCenter, from the same company, is a close alternative.',
            ],
            good: ['Tracker, articles and community in one place', 'Strong on pregnancy and a baby’s first year', 'Free'],
            weak: ['Centered on pregnancy and babies, so there’s less once kids are older', 'The community is text', 'A lot of app if all you want to do is talk'],
            facts: [['Who it’s for', 'Expecting and new parents'], ['How you talk', 'Text community'], ['Cost', 'Free']],
          },
          {
            name: 'Pattr',
            url: 'https://pattr.app',
            best: 'Best for dads who want a dads-only room',
            body: [
              'Most parenting spaces are, in practice, mom spaces. Pattr is a newer app that’s only for dads: groups covering everything from newborn nights to the teenage years, questions, polls, and anonymous posting for when you need to speak freely. Its own pitch: “No experts. No judgement. No pressure. Just dads supporting dads.”',
              'It’s young, so go in expecting a start-up community, not a crowd. Group chat and unlimited posting and commenting sit behind a paid Pro tier.',
            ],
            good: ['Made for dads, on purpose', 'Anonymous posting', 'Groups by stage of fatherhood'],
            weak: ['New and small', 'Group chat and unlimited posting need Pattr Pro', 'Text based'],
            facts: [['Who it’s for', 'Dads'], ['How you talk', 'Text posts, comments and polls'], ['Cost', 'Free, with a paid Pro tier']],
          },
          {
            name: 'Mumsnet',
            url: 'https://www.mumsnet.com',
            best: 'Best for blunt advice, especially in the UK',
            body: [
              'Mumsnet calls itself the UK’s most popular website for parents. It’s a classic forum: long threads, usernames, and a reputation for saying what it thinks.',
              'People go for tried-and-tested tips and, as its listing puts it, “straight-talking advice on real-world dilemmas.” You’ll get more opinions than you asked for, which is either exactly what you want or not at all.',
            ],
            good: ['Large and long established', 'Usernames, not real names', 'Covers far more than babies: school, money, relationships, work'],
            weak: ['UK centered, so some advice won’t travel', 'Blunt by culture', 'Threads can run very long'],
            facts: [['Who it’s for', 'Parents, mostly in the UK'], ['How you talk', 'Text forum threads'], ['Cost', 'Free']],
          },
        ],
      },
      {
        type: 'matrix',
        title: 'All seven at a glance',
        cols: ['', 'Poddn', 'Peanut', 'Reddit', 'Facebook groups', 'What to Expect', 'Pattr', 'Mumsnet'],
        rows: [
          ['Made for', 'Every kind of parent', 'Women and moms', 'Everyone', 'Everyone', 'Expecting and new parents', 'Dads', 'UK parents'],
          ['How you talk', 'Voice', 'Text and chat', 'Text threads', 'Text and photos', 'Text', 'Text and polls', 'Text threads'],
          ['Best at', 'Being heard', 'Local mom friends', 'Finding an answer', 'Your town', 'Pregnancy and year one', 'A dads-only room', 'Straight talk'],
          ['Cost', 'Free', 'Free, paid option', 'Free', 'Free', 'Free', 'Free, paid option', 'Free'],
        ],
        note: 'Details about other apps come from their own store listings and sites, checked December 9, 2026. Things change, so check before you rely on them.',
      },
      {
        type: 'ranked',
        title: 'Five things that make a parent community worth your time',
        items: [
          ['People in your season.', 'A dad of teenagers and a mom of a newborn love their kids the same and need completely different rooms. Look for a way to find your stage and your kind of family.'],
          ['A way to say the hard thing.', 'The questions that matter most are the ones you won’t ask under your full name. A username or an anonymous option isn’t a nice-to-have.'],
          ['Your kids stay yours.', 'Whatever you post about them now, they inherit later. The best spaces let you talk about parenting without building a public record of your child.'],
          ['Somebody’s minding the room.', 'Every community has a bad day. What matters is whether there are rules, a report button, and a person who reads the reports.'],
          ['It fits the gaps.', 'You don’t have an hour. You have the pickup line and the ten minutes after bedtime. If it can’t be used one-handed, or no-handed, you won’t use it.'],
        ],
      },
      {
        type: 'prose',
        title: 'Use more than one',
        paras: [
          'Nobody’s village was ever one building. The parents who seem least alone usually have a few of these going: a local group for logistics, a big archive for the 3am search, and one place where they can say the true thing and have someone say “same.”',
          'If that last one is your gap, it’s the one we built. Here’s [what Poddn is, in five things](/what-is-poddn), and the pages for [moms](/for/moms), [dads](/for/dads), [grandparents](/for/grandparents) and [every other kind of parent](/why-poddn).',
        ],
      },
      { type: 'line', text: 'Somebody’s been there.', em: 'Go find them.' },
    ],
    faq: [
      ['What is the best app for parents to talk to other parents?', 'It depends on what you need. Peanut is best for meeting mom friends nearby, Reddit for searchable answers, Facebook groups for your town and school, What to Expect for pregnancy and the first year, Pattr for dads, Mumsnet for UK parents, and Poddn for talking and listening in real voices with no camera.'],
      ['Is there an app like Peanut for dads?', 'Pattr is a community app only for dads. Poddn is for every kind of parent, dads included, and has a #Dads tag. Reddit’s r/daddit is another place dads talk.'],
      ['Where can I ask parenting questions anonymously?', 'Reddit and Mumsnet use usernames instead of real names. Peanut has an Incognito Mode and Pattr offers anonymous posting. On Poddn only your @username is shown, and adults 18 and over can post up to 3 fully anonymous pods a day once their account is 3 days old.'],
      ['Is there a parenting app that doesn’t involve posting photos of my kids?', 'Yes. Poddn has no camera at all: everything is voice. Reddit and Mumsnet are mostly text.'],
      ['Are these apps free?', 'All seven are free to join. Peanut and Pattr sell optional paid upgrades. Poddn is free to listen and free to post.'],
      ['Which is best for grandparents, step-parents or guardians?', 'Many parenting apps are built around moms of young children. Poddn has parent tags for grandparents, step-parents, single parents, foster and adoptive parents and guardians, and Reddit has communities for most family situations.'],
    ],
    related: ['/vs/peanut', '/vs/reddit', '/what-is-poddn'],
    them: 'Peanut, Reddit, Facebook, What to Expect, BabyCenter, Pattr and Mumsnet',
    byline: BYLINE,
    disclosure: DISCLOSURE,
    checked: CHECKED,
    sources: [
      ['Peanut on the App Store', store(1178656034)],
      ['What to Expect on the App Store', store(289560144)],
      ['BabyCenter on the App Store', store(386022579)],
      ['Pattr on the App Store', store(6747350318)],
      ['Mumsnet on the App Store', store(437769914)],
    ],
    published: PUBLISHED,
    updated: PUBLISHED,
  },
  {
    path: '/best/micro-podcasting-apps',
    group: 'best',
    nav: 'Best micro-podcasting apps',
    title: 'The 5 Best Micro-Podcasting Apps That Still Exist',
    description: 'Most micro-podcasting apps from the short-audio boom are gone. We checked the App Store in December 2026. Five are still running. Here’s who each is for.',
    keywords: ['micro-podcasting apps', 'best micro podcast app', 'microcast app', 'micropodcast', 'short audio app', 'voice social app'],
    eyebrow: 'Roundup · Micro-podcasting',
    h1: ['Most micro-podcasting apps are gone.', 'Here are five that aren’t.'],
    lead: 'We looked up the short-audio apps that other lists still recommend. A lot of them have left the App Store. These five are running, and they are not interchangeable.',
    answer:
      'Micro-podcasting is posting short voice recordings, usually under five minutes, instead of producing full podcast episodes. In December 2026 the micro-podcasting apps still running include Poddn (for parents, pods up to 3 minutes), Vocial (for anyone, 5 seconds to 5 minutes), PrestoCast (60-second episodes with an RSS feed), Micro.blog with its Wavelength app (short shows on your own domain) and Spotify for Creators (free hosting for a short show on Spotify). Racket, Riffr, Shortcast Club and Bitocast were not on the US App Store when we checked.',
    blocks: [
      {
        type: 'prose',
        title: 'What micro-podcasting actually is',
        paras: [
          'A podcast is a show. You plan it, record it, edit it, publish it on a schedule and hope people subscribe. A micro-podcast drops almost all of that. You press record, talk for a minute or two, and post.',
          'People call it micro-podcasting, microcasting, micropodcasts or just short-form audio. The names are loose and the idea is the same: **one thought per recording, short enough to finish.** Most apps set a ceiling somewhere between 60 seconds and 5 minutes.',
          'The closest thing most of us already do is send a voice note. Micro-podcasting is a voice note with an audience. We wrote more about that in [voice notes, unlocked](/public-voice-notes).',
        ],
      },
      {
        type: 'prose',
        title: 'What happened to all the others',
        paras: [
          'Short audio had a moment. Clubhouse arrived in 2020, and a wave of apps followed with a simple pitch: what if audio worked like a feed? Racket, which launched in 2021, capped every clip at 99 seconds. Riffr, Shortcast Club and Bitocast each had their own take.',
          'Plenty of roundups still recommend them. So before writing this one, we looked each of them up on the US App Store on December 9, 2026. **Racket, Riffr, Shortcast Club and Bitocast weren’t there.**',
          'We don’t know every reason, and we’re not going to guess. But it changes the advice. If you’re going to record fifty short episodes somewhere, you’d like that somewhere to exist next year. So this list only has apps we could confirm are live and have been updated in 2026, and for each one we say where your recordings end up: inside the app, or in a feed you can take with you.',
        ],
      },
      {
        type: 'picks',
        title: 'The five still standing',
        intro: 'Ours is first because it’s ours. If you’re not a parent, skip straight to number two.',
        items: [
          {
            name: 'Poddn',
            us: true,
            best: 'Best for parents who want to talk to other parents',
            body: [
              'Weigh this one accordingly: we make it. Poddn is micro-podcasting with one audience, people raising kids. Moms, dads, grandparents, step-parents, foster and adoptive parents, guardians. You post a pod, a voice recording from 3 seconds to 3 minutes, in one of five categories: Venting, Tips, Wins, Questions or Funny.',
              'There’s no camera anywhere in it, and that’s the point. Parents get to talk honestly about family life without putting their kids on a screen, and other parents answer with their own voices. The longer version is in [what Poddn is, in five things](/what-is-poddn).',
            ],
            good: ['Volume levelled, silence trimmed and captions added for you', 'Voice replies, so a question gets answered out loud', 'Follower count isn’t in the ranking, so a first pod can travel', 'Plays hands-free on earbuds, smart glasses, Alexa and Meta Quest'],
            weak: ['Only useful if you’re raising a kid. Everyone else should pick one of the next four', 'New, so the feed is smaller than the big networks', 'No RSS feed: pods live on Poddn and are shared by link or as a captioned video'],
            facts: [['Length', '3 seconds to 3 minutes'], ['Cost', 'Free'], ['Your recordings', 'On Poddn. Share by link or video']],
          },
          {
            name: 'Vocial',
            url: 'https://vocial.app',
            best: 'Best general-purpose voice feed',
            body: [
              'Vocial is the closest thing here to a micro-podcasting app for everybody. Its listing calls it “a place for everyday life”: a thought on the subway, a story told while waiting for laundry. Posts run from 5 seconds to 5 minutes.',
              'It has most of what you’d want from a social audio feed: voice comments, reactions, follows, direct messages, curated categories. Public posts can be shared by link with a transcript, or turned into a waveform video for Instagram, TikTok and YouTube.',
            ],
            good: ['Any topic, any person', 'Voice comments and direct messages', 'Shared posts come with a transcript', 'Background and Lock Screen recording on iPhone'],
            weak: ['A young app, released in December 2025, with only a handful of App Store ratings so far', 'No single focus, so finding your people takes more digging', 'Its listing doesn’t mention a podcast feed'],
            facts: [['Length', '5 seconds to 5 minutes'], ['Cost', 'Free'], ['Your recordings', 'In Vocial. Share by link or video']],
          },
          {
            name: 'PrestoCast',
            url: 'https://apps.apple.com/us/app/prestocast/id6760949716',
            best: 'Best if 60 seconds is your whole format',
            body: [
              'PrestoCast picked the tightest constraint on this list: every episode is 60 seconds. Its own line is that not everything needs an hour-long podcast, and sometimes 60 seconds is enough.',
              'What sets it apart is what happens after you post. Your recordings become a podcast with its own RSS feed from the first episode, so people can follow you in Apple Podcasts, Spotify or any podcast app without installing PrestoCast.',
            ],
            good: ['Your own RSS feed, so the show isn’t locked in one app', 'Schedule episodes for later', 'Listening statistics', 'Comments in text or audio'],
            weak: ['60 seconds is strict, with no room for a longer thought', 'A small app so far, with very few App Store ratings'],
            facts: [['Length', '60 seconds'], ['Cost', 'Free'], ['Your recordings', 'An RSS feed for Apple Podcasts, Spotify and others']],
          },
          {
            name: 'Micro.blog with Wavelength',
            url: 'https://micro.blog',
            best: 'Best if you want to own your show',
            body: [
              'Micro.blog is a blogging service that has called short podcasts “microcasts” since 2018. Wavelength is its iOS app for making them: record, split and reorder segments, publish. A redesigned Wavelength 2.0 came out in 2026.',
              'The difference is ownership. Your microcast is published on your own blog, at your own domain name if you like, with a podcast feed that works in Apple Podcasts, Overcast and the rest. There’s no algorithm doing discovery for you, which is a feature or a problem depending on why you’re recording.',
            ],
            good: ['Your domain, your feed, your recordings', 'Simple editing built in', 'Works with every podcast app', 'Cross-posts to Mastodon, Threads and Bluesky'],
            weak: ['Needs a paid Micro.blog plan. Plans started at $5 a month when we checked, so see their pricing for which one covers podcasting', 'No built-in audience. You bring your own listeners', 'Wavelength is an iOS app'],
            facts: [['Length', 'No short cap'], ['Cost', 'A paid Micro.blog plan'], ['Your recordings', 'Your own site and podcast feed']],
          },
          {
            name: 'Spotify for Creators',
            url: 'https://creators.spotify.com',
            best: 'Best if you want a short show on Spotify',
            body: [
              'This is the grown-up option. Spotify for Creators, which used to be called Spotify for Podcasters, hosts and distributes a podcast for free, and nothing says an episode has to be long.',
              'So if what you want is a two-minute daily show sitting next to the big podcasts, this is the straightest road. You get analytics, comments and polls. What you don’t get is the thing that makes micro-podcasting feel different: a feed of other people’s short recordings, and a one-tap way to answer them with your voice.',
            ],
            good: ['Free hosting and distribution', 'Your show is on Spotify, where people already listen', 'Real analytics', 'Comments and polls on episodes'],
            weak: ['Built for shows, not for quick back-and-forth', 'No short-audio feed or voice replies', 'More setup than press-record-and-post'],
            facts: [['Length', 'No short cap'], ['Cost', 'Free'], ['Your recordings', 'A podcast on Spotify and beyond']],
          },
        ],
      },
      {
        type: 'matrix',
        title: 'Side by side',
        cols: ['', 'Poddn', 'Vocial', 'PrestoCast', 'Micro.blog', 'Spotify for Creators'],
        rows: [
          ['Made for', 'Parents', 'Everyone', 'Everyone', 'Bloggers', 'Podcasters'],
          ['Length', '3 sec to 3 min', '5 sec to 5 min', '60 seconds', 'No short cap', 'No short cap'],
          ['Voice replies', 'Yes', 'Yes', 'Audio comments', 'Not listed', 'Not listed'],
          ['Podcast RSS feed', 'No', 'Not listed', 'Yes', 'Yes', 'Yes'],
          ['Cost', 'Free', 'Free', 'Free', 'Paid plan', 'Free'],
        ],
        note: 'From each app’s own listing or site, checked December 9, 2026. “Not listed” means its listing doesn’t mention it, not that we tested and found it missing.',
      },
      {
        type: 'prose',
        title: 'What about Clubhouse?',
        paras: [
          'Clubhouse is still here and still being updated. It just went the other way. Its own listing describes it as “100% live audio”: rooms you drop into while they’re happening.',
          'That’s a good format, and it isn’t micro-podcasting. A micro-podcast is recorded, short, and still there when you get to it. If your day comes in three-minute gaps, and any parent will tell you it does, live rooms are hard to catch.',
        ],
      },
      {
        type: 'ranked',
        title: 'Five things the good ones have in common',
        items: [
          ['One button.', 'If recording takes more than a tap, you’ll do it twice and stop. The thought should be posted before you’ve talked yourself out of it.'],
          ['A ceiling.', 'A time limit isn’t a restriction. It’s the format. It makes you get to the point, and it tells the listener this won’t take long.'],
          ['Words on the screen.', 'Plenty of listening happens with the sound off or in a noisy room. Captions or a transcript mean a recording can be read as well as heard.'],
          ['A way to answer out loud.', 'Typing a comment under someone’s voice feels like passing a note to a person who’s talking to you. Voice replies turn a recording into a conversation.'],
          ['Somewhere to be heard.', 'Either the app finds you listeners, or it gives you a feed you can carry anywhere. An app that does neither is a voice memo with extra steps.'],
        ],
      },
      {
        type: 'prose',
        title: 'So which one?',
        paras: [
          'If you’re a parent and you want other parents, that’s what we built Poddn for. If you want a general voice feed, try Vocial. If you like a hard limit and want to be in podcast apps, PrestoCast. If owning your work matters most, Micro.blog. If you want a proper short show where the listeners already are, Spotify for Creators.',
          'None of them needs a microphone, an editor or a plan. That’s the whole appeal. Pick the one where the people you want to talk to already are, and say one thing today.',
        ],
      },
      { type: 'line', text: 'A minute is enough.', em: 'Say the thing.' },
    ],
    faq: [
      ['What is micro-podcasting?', 'Micro-podcasting is posting short voice recordings, usually from a few seconds to about five minutes, instead of producing full podcast episodes. There is typically no editing, no schedule and one idea per recording. It is also called microcasting or short-form audio.'],
      ['How long is a micro-podcast?', 'It depends on the app. PrestoCast episodes are 60 seconds. Poddn pods run from 3 seconds to 3 minutes. Vocial posts run from 5 seconds to 5 minutes. Micro.blog and Spotify for Creators don’t set a short cap.'],
      ['Is a microcast the same thing as a micro-podcast?', 'Yes. Micro.blog has used “microcast” for a short-form podcast since 2018, and “micropodcast” and “micro-podcast” mean the same thing.'],
      ['Do I need a microphone or editing software?', 'No. All five record from your phone. Poddn also levels the volume, trims silence and adds captions automatically.'],
      ['Can a micro-podcast be on Apple Podcasts or Spotify?', 'Yes, if the app gives you an RSS feed. PrestoCast, Micro.blog and Spotify for Creators do. Poddn has no RSS feed and Vocial’s listing doesn’t mention one; both let you share a recording by link or as a video.'],
      ['What happened to Racket, Riffr and Shortcast Club?', 'They were not on the US App Store when we checked on December 9, 2026, and neither was Bitocast. Lists that still recommend them are out of date.'],
      ['Is Clubhouse a micro-podcasting app?', 'No. Clubhouse describes itself as 100% live audio: rooms you join while they are happening. Micro-podcasts are recorded and short, so you can listen whenever you have a minute.'],
    ],
    related: ['/vs/podcasts', '/public-voice-notes', '/what-is-poddn'],
    them: 'Vocial, PrestoCast, Micro.blog, Wavelength, Spotify, Clubhouse, Racket, Riffr, Shortcast Club and Bitocast',
    byline: BYLINE,
    disclosure: DISCLOSURE,
    checked: CHECKED,
    sources: [
      ['Vocial on the App Store', store(6755944359)],
      ['PrestoCast on the App Store', store(6760949716)],
      ['Wavelength for Micro.blog on the App Store', store(1365158696)],
      ['Micro.blog pricing', 'https://micro.blog/about/pricing'],
      ['Micro.blog on Wavelength 2.0 (August 2026)', 'https://www.manton.org/2026/08/17/wavelength-for-ios-is-now.html'],
      ['Spotify for Creators on the App Store', store(1056182234)],
      ['Clubhouse on the App Store', store(1503133294)],
    ],
    published: PUBLISHED,
    updated: PUBLISHED,
  },

  // ------------------------------------------------------------------ what Poddn is
  {
    path: '/what-is-poddn',
    group: 'why',
    nav: 'What is Poddn?',
    title: 'What Is Poddn? 5 Things That Make It Different',
    description: 'Poddn is a voice-only social network for parents: short recordings called pods, no camera, every kind of parent. Five things that set it apart.',
    keywords: ['what is poddn', 'poddn app', 'poddn pods', 'voice social network for parents', 'voice app for parents'],
    eyebrow: 'What is Poddn?',
    h1: ['Poddn, explained', 'in five things.'],
    lead: 'Poddn is a place where parents talk, out loud, to other parents. No camera, no essay to type, no followers to chase. Here’s what that means in practice.',
    photo: { key: 'kitchen', alt: 'A woman at a kitchen counter at night laughing as she records a voice note' },
    answer:
      'Poddn is a voice-only social network for parents. People post short voice recordings called pods, from 3 seconds to 3 minutes, in five categories: Venting, Tips, Wins, Questions and Funny. There is no camera, only @usernames are shown, follower count is not used in ranking, and pods play hands-free on earbuds, smart glasses, Alexa and Meta Quest. It is free, for ages 16 and up, and made by Pensy Group LLC in Tulsa, Oklahoma.',
    blocks: [
      {
        type: 'ranked',
        title: 'The five things',
        items: [
          ['It’s voice. Only voice.', 'There’s no camera in Poddn and no video to make. You talk, people listen. Captions are added automatically, so a pod can be read as well as heard.'],
          ['A pod is short.', 'From 3 seconds to 3 minutes. A quick thought is up to 30 seconds, a take up to 90 seconds, an extended thought up to 3 minutes. Long enough to say something real, short enough to finish before pickup.'],
          ['It’s for every kind of parent.', 'Moms, dads, grandparents, step-parents, single parents, foster and adoptive parents, guardians. Each has its own tag, so you can find people in the same spot. There are tags by age too: newborns, toddlers, teens.'],
          ['Your follower count doesn’t matter.', 'It isn’t part of the ranking at all. Each pod earns its own reach from how people respond to it, so the first thing you ever post can find its people.'],
          ['You don’t have to look at it.', 'Pods play back to back, like radio. Listen on earbuds, smart glasses, Alexa or a Meta Quest, and say “next” or “like that” to move along while your hands do something else.'],
        ],
      },
      {
        type: 'prose',
        title: 'How a pod gets made',
        paras: [
          'You press record and talk. That’s your whole job. Poddn levels the volume, trims the dead air, writes the captions and suggests a title, so a pod recorded in a parked car still sounds like you meant it.',
          'You choose one of five categories: **Venting, Tips, Wins, Questions or Funny.** Add a few tags if you like. Then it goes out to parents who listen to that kind of thing, and they can answer with their own voice or a comment.',
          'Any public pod can also be shared as a captioned vertical video. It shows the title, the words and a waveform. Never a face.',
        ],
      },
      {
        type: 'points',
        title: 'What keeps it safe',
        items: [
          ['Usernames only.', 'Your real name is never shown. Just your @username.'],
          ['For grown-ups.', 'Accounts are for people 16 and older. Poddn isn’t made for kids.'],
          ['Anonymous, with limits.', 'Adults 18 and over can post up to 3 anonymous pods a day once their account is 3 days old. Moderators can still see who posted, so the rules still apply.'],
          ['Report or block anyone.', 'Reports go to our moderators, and child-safety reports jump the queue.'],
        ],
      },
      {
        type: 'prose',
        title: 'Who makes it',
        paras: [
          'Poddn is made by Pensy Group LLC, a company in Tulsa, Oklahoma. It’s free to listen and free to post.',
          'You can reach a person at support@poddn.com. The rules are written in plain English in the [community guidelines](/guidelines), and how reporting and moderation work is on the [safety page](/safety). If you’re wondering how Poddn compares with the places you already use, start with [our roundup of where parents talk](/best/apps-for-parents-to-talk).',
        ],
      },
      { type: 'line', text: 'Press record.', em: 'Now you’re Poddn.' },
    ],
    faq: [
      ['What is Poddn?', 'Poddn is a voice-only social network for parents. People post short voice recordings called pods, and other parents reply with their own voice.'],
      ['What is a pod?', 'A pod is one voice post on Poddn, from 3 seconds to 3 minutes long, filed under Venting, Tips, Wins, Questions or Funny.'],
      ['Who is Poddn for?', 'Every kind of parent: moms, dads, grandparents, step-parents, single parents, foster and adoptive parents, guardians and kinship carers. You must be 16 or older.'],
      FREE,
      ['Is there video on Poddn?', 'No. There is no camera in Poddn. A pod can be shared elsewhere as a captioned video that shows text and a waveform, never a face.'],
      ['How is Poddn different from a podcast?', 'A podcast is a show with a host and long episodes. A pod is one short recording from one parent, and anyone can reply or post their own with nothing but a phone.'],
      ['Who owns Poddn?', 'Poddn is operated by Pensy Group LLC, based in Tulsa, Oklahoma.'],
    ],
    related: ['/best/apps-for-parents-to-talk', '/best/micro-podcasting-apps', '/not-an-influencer'],
    published: PUBLISHED,
    updated: PUBLISHED,
  },
];
