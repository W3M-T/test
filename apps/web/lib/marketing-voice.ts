/**
 * Essays on the human voice: why hearing a person does more than reading one, why parents need to
 * hear other parents, and why a pod is recorded in one go. Same shape as the pages in marketing.ts,
 * which collects them into MARKETING_PAGES.
 *
 * These pages lean on published research, so they follow four rules:
 *  1. Every study or survey is listed in `sources` with the date it was last read (`checked`), and
 *     the copy says only what that source says. Where a study is small or narrow, the copy says so.
 *  2. No study here is about Poddn and the copy never suggests one is. We have run none.
 *  3. They are about what a voice does for the people talking and listening. They make no promise
 *     about who or what is on Poddn (test/marketing.test.ts holds the phrases to stay away from).
 *  4. What they say about recording must match the recorder: tap, talk, stop, listen back, post or
 *     record again. If the recorder gains editing or an upload, change the copy with it.
 */
import type { MarketingPage } from './marketing';

/** First published. */
const PUBLISHED = '2026-12-10';
/** Last day the studies and surveys were read against what the copy says. */
const CHECKED = 'December 10, 2026';

const BYLINE = 'the Poddn team';
const DISCLOSURE = 'We make Poddn, so we have a reason to like what this research says. Every study is linked at the bottom so you can read it yourself.';
const FREE: [string, string] = ['Is Poddn free?', 'Yes. Listening and posting are free.'];

const KUMAR_EPLEY: [string, string] = [
  'Kumar & Epley, “It’s Surprisingly Nice to Hear You: Misunderstanding the Impact of Communication Media Can Lead to Suboptimal Choices of How to Connect With Others”, Journal of Experimental Psychology: General',
  'https://doi.org/10.1037/xge0000962',
];
const SCHROEDER: [string, string] = [
  'Association for Psychological Science on Schroeder, Kardas & Epley, “The Humanizing Voice”, Psychological Science (2017)',
  'https://www.psychologicalscience.org/news/releases/hearing-an-opinion-spoken-aloud-humanizes-the-person-behind-it.html',
];

export const VOICE_PAGES: MarketingPage[] = [
  {
    path: '/voice/why-a-human-voice-matters',
    group: 'voice',
    nav: 'Why a voice matters',
    title: 'Why a Human Voice Matters More Than Text',
    description: 'People who talk feel closer than people who type, and it isn’t more awkward. What researchers have found about the human voice, and why Poddn is built on it.',
    keywords: ['human voice connection', 'voice vs text communication', 'why voice messages feel closer', 'power of the human voice', 'voice social network'],
    eyebrow: 'The human voice',
    h1: ['You can read a sentence.', 'You can only hear a person.'],
    lead: 'Type “I’m fine” and nobody knows whether you are. Say it out loud and everybody does. Here’s what researchers have found about what a voice carries that text leaves behind.',
    photo: { key: 'laundromat', alt: 'A mom folding small children’s clothes at a laundromat in the evening, pausing to record a voice note, her little girl beside her' },
    answer:
      'A human voice carries what text leaves out: tone, pace, pauses, a laugh, a catch in the throat. In experiments, people who talked felt more connected than people who typed, and it was no more awkward. Listeners read emotions more accurately when they only listened than when they could watch as well, and they judged people they disagreed with as more thoughtful when they heard them than when they read them. Poddn is built on this: parents post short voice recordings called pods, and other parents answer out loud.',
    blocks: [
      {
        type: 'prose',
        title: 'The same three words, two ways',
        paras: [
          'Read this: “It gets easier.”',
          'On a screen that could be anything. A brush-off. A greeting card. Somebody who stopped reading your post halfway through.',
          'Now hear a woman say it. She waits a beat first. Her voice drops on “easier,” because she’s remembering when it wasn’t. In two seconds you know she means it, and that she has stood where you’re standing.',
          'Nothing about the words changed. What changed is everything around them: how fast, how loud, where the breath went, whether there was a smile in it. Researchers call these paralinguistic cues. Everyone else calls it tone of voice, and it turns out to matter more than most of us guess.',
        ],
      },
      {
        type: 'ranked',
        title: 'What the research found',
        items: [
          [
            'People who talk feel closer than people who type.',
            'Amit Kumar and Nicholas Epley asked 200 students to get back in touch with an old friend, by phone or by email. Two in three said they’d rather email, and they expected a call to feel more awkward. The ones who were told to call felt a stronger bond afterwards, and it was no more awkward than emailing. In a second experiment, strangers who got to know each other by voice felt more connected than strangers who typed.',
          ],
          [
            'The voice does the work. Video adds little.',
            'In that second experiment some pairs talked by voice only and some by video. Seeing each other didn’t make them feel any closer than hearing each other did. Michael Kraus at Yale found something similar across five experiments with more than 1,800 people: those who only listened to a conversation read the speakers’ emotions more accurately, on average, than those who could watch as well. “Listening matters,” he said.',
          ],
          [
            'A voice makes the person behind an opinion seem more human.',
            'Juliana Schroeder, Michael Kardas and Nicholas Epley recorded people giving their real views on divisive subjects, then gave other people the video, the audio or only a transcript. When someone disagreed with the view, they rated the speaker as more thoughtful and warmer if they had heard it than if they had read it. Audio did as well as video. The differences that may explain it: intonation, and how often people paused.',
          ],
          [
            'A familiar voice calmed the body. A typed message didn’t.',
            'Leslie Seltzer and colleagues gave 68 girls aged 7 to 12 a stressful task, then let them talk to their mothers in person, by phone or by instant message. The girls who heard their mother’s voice released oxytocin, and their stress hormone came down. The girls who typed looked no different, hormonally, from girls who had no contact at all. It’s one small study of children and their own mothers, so it shouldn’t be stretched. But the authors’ conclusion sticks: what made the difference was “the comforting sound of a familiar voice.”',
          ],
        ],
      },
      {
        type: 'prose',
        title: 'What this doesn’t prove',
        paras: [
          'None of these studies is about Poddn, and we haven’t run one. They’re about phone calls, conversations between strangers, and children hearing their mothers. A short recording from a parent you’ve never met is a different thing, and it would be a stretch to claim the same results for it.',
          'Text isn’t the villain either. It’s better for looking something up, for details you’ll need again, and for the middle of the night when you can’t make a sound.',
          'What the research does say, again and again, is narrower and more useful. **When the point is to feel close to someone, or to understand how they really are, hearing them does more than reading them.** Most of us underestimate that, which is why we keep typing. It’s also why a pod is [recorded in one go](/voice/recorded-in-real-time) and not polished afterwards.',
        ],
      },
      {
        type: 'points',
        eyebrow: 'On Poddn',
        title: 'So we built it around the voice',
        items: [
          ['You talk.', 'A pod is your voice, anything up to 3 minutes. You don’t write a post and then wonder how it will read.'],
          ['Parents answer out loud.', 'Replies can be voices too, so advice arrives with its tone attached. Typed comments are there when you’d rather.'],
          ['No camera.', 'The studies above suggest the voice is the part that counts. So nobody has to tidy the kitchen to be heard.'],
          ['Captions, for when you can’t listen.', 'Pods are captioned automatically. The voice is one tap away when you can.'],
        ],
      },
      { type: 'line', text: 'Words tell you what happened.', em: 'A voice tells you how it felt.' },
    ],
    faq: [
      ['Is hearing someone’s voice really different from reading their words?', 'In experiments, yes. People who talked felt more connected than people who typed, listeners judged emotions more accurately from a voice, and speakers seemed more thoughtful when they were heard than when they were read. The studies are listed on this page.'],
      ['Is voice as good as video for feeling connected?', 'In the studies cited here, video added little. Strangers who talked by voice alone felt as connected as strangers on video, speakers seemed as human on audio as on video, and listeners read emotions more accurately when they only listened.'],
      ['Does this mean texting is bad?', 'No. Text is good for looking things up, for details and for reaching someone who can’t listen right now. The research says something narrower: when the point is to feel close to someone or to understand how they feel, a voice does more.'],
      ['How does Poddn use voice?', 'Poddn is a voice network for parents. People post short voice recordings called pods, up to 3 minutes long, and other parents reply with their own voice or a comment. There is no camera.'],
      FREE,
    ],
    related: ['/voice/recorded-in-real-time', '/voice/hearing-real-parents', '/vs/reddit'],
    byline: BYLINE,
    disclosure: DISCLOSURE,
    cites: 'research',
    checked: CHECKED,
    sources: [
      KUMAR_EPLEY,
      ['American Psychological Association on Kraus, “Voice-Only Communication Enhances Empathic Accuracy”, American Psychologist (2017)', 'https://www.eurekalert.org/news-releases/916101'],
      SCHROEDER,
      ['Seltzer, Prososki, Ziegler & Pollak, “Instant messages vs. speech: hormones and why we still need to hear each other”, Evolution and Human Behavior (2012)', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3277914/'],
    ],
    published: PUBLISHED,
    updated: PUBLISHED,
  },

  {
    path: '/voice/hearing-real-parents',
    group: 'voice',
    nav: 'Hearing real parents',
    title: 'Why Parents Need to Hear Other Parents',
    description: 'Two in three parents say parenthood feels lonely. Advice is everywhere. What’s missing is the sound of another parent who’s been there. Why that matters.',
    keywords: ['parent loneliness', 'talk to other parents', 'advice from real parents', 'support from other parents', 'lonely as a parent'],
    eyebrow: 'Hearing real parents',
    h1: ['Advice is everywhere.', 'Another parent’s voice isn’t.'],
    lead: 'You can find ten tips for any parenting problem in ten seconds. What’s harder to find is somebody saying, out loud, “mine did that too.”',
    photo: { key: 'stove', alt: 'A mom stirring a pot on the stove, talking into her phone to record a voice note' },
    answer:
      'Most parents aren’t short of information. They’re short of company. In a 2024 survey by The Ohio State University Wexner Medical Center, 66% of parents said the demands of parenthood sometimes or frequently feel isolating and lonely, and 79% said they would value a way to connect with other parents. Hearing another parent describe the night you just had does something a list of tips can’t: it tells you it isn’t just you. Poddn is a voice network where parents say it out loud and hear each other.',
    blocks: [
      {
        type: 'prose',
        title: 'The 2am problem isn’t a lack of information',
        paras: [
          'It’s 2am and the baby won’t settle. You look it up. In half a minute you have a schedule, a method with a name, and four opinions about whether the method is cruel.',
          'You are now better informed and exactly as alone.',
          'That’s the gap. The answer was never the whole problem. The problem was being the only adult awake in the house, wondering whether everyone else finds this easier.',
          'Then one night you hear another parent, tired, half laughing, say that theirs didn’t sleep through until two and a half, and that they cried in the pantry about it. Nothing about your night changes. But you stop thinking it’s just you.',
        ],
      },
      {
        type: 'points',
        eyebrow: 'Ohio State survey, April 2024',
        title: 'What parents told researchers',
        items: [
          ['66%', 'said the demands of parenthood sometimes or frequently feel isolating and lonely.'],
          ['62%', 'said they feel burned out by their responsibilities as a parent.'],
          ['38%', 'said they have no one to support them in their parenting role.'],
          ['79%', 'said they would value a way to connect with other parents outside of work and home.'],
        ],
      },
      {
        type: 'prose',
        title: 'It isn’t one survey',
        paras: [
          'That survey was small: 265 parents. But it lines up with something much bigger. In August 2024 the U.S. Surgeon General issued an advisory on parents’ mental health called Parents Under Pressure. It reported that 48% of parents say that most days their stress is completely overwhelming, compared with 26% of other adults.',
          'The advisory lists isolation and loneliness among the pressures. It cites a 2021 survey in which about 65% of parents and guardians experienced loneliness, against 55% of people without children. For single parents it was 77%.',
          'Put those together and the picture is plain. For a lot of people the hardest part of the job is doing it without anyone nearby who knows what it’s like. If that’s you, you’re in the majority. And if you’re doing it [on your own](/for/single-parents), the numbers say it’s harder still.',
        ],
      },
      {
        type: 'prose',
        title: 'Why it has to be another parent',
        paras: [
          'Experts are good at what’s true on average. Another parent is good at what it was like.',
          'A pediatrician can tell you that most toddlers bite at some point. A dad whose kid bit three classmates in a week can tell you what he said to the other parents at pickup, and that everyone survived. You need both kinds of answer. Only one of them can be looked up.',
          'There’s good evidence that the second kind helps, and it comes from a phone line. In a trial published in the BMJ, 701 new mothers in Ontario who were at high risk of postnatal depression were put into two groups. One got the usual care. The other was also matched with a volunteer, another mother who had been through postnatal depression and recovered, who phoned to talk. Twelve weeks later, 14% of the women who got the calls scored above the cut-off on a standard depression questionnaire, against 25% of those who didn’t.',
          'By six months the two groups looked alike, which the authors expected, because women who were depressed at twelve weeks had been referred for treatment. And Poddn is not that program. A pod isn’t a matched volunteer, a phone call or care of any kind. But the trial shows something we believe: **a voice that has been where you are is worth a great deal, and it doesn’t need a qualification to be worth it.**',
          'Why hearing it beats reading it is its own subject, and the research is in [why a human voice matters](/voice/why-a-human-voice-matters). If what you want tonight is an answer you can search for, [Reddit is better at that than we are](/vs/reddit), and we say so.',
        ],
      },
      {
        type: 'points',
        title: 'What you can hear in another parent’s voice',
        items: [
          ['That they’ve lived it.', 'There’s a difference between someone passing on advice and someone remembering. You can hear it in the first sentence.'],
          ['That it passes.', 'They’re laughing about it now. That tells you more than any reassurance.'],
          ['That it isn’t just you.', 'Nobody says “mine too” in a list of ten tips.'],
          ['That nobody’s performing.', 'No camera, no look to keep up, and follower count isn’t in the ranking. There’s nothing to gain by pretending it’s easy.'],
        ],
      },
      {
        type: 'points',
        eyebrow: 'On Poddn',
        title: 'How Poddn puts parents in earshot',
        items: [
          ['Every kind of parent has a tag.', 'Moms, dads, grandparents, step-parents, single parents, foster and adoptive parents, guardians. Find the people in your spot.'],
          ['Five kinds of pod.', 'Venting, Tips, Wins, Questions and Funny. Sometimes you want an answer. Sometimes you want company.'],
          ['Questions come back as voices.', 'Ask out loud and parents answer out loud. Or with a typed comment, if that’s easier.'],
          ['Room for the hard thing.', 'Adults 18 and over can post up to 3 anonymous pods a day once their account is 3 days old. Moderators can still see who posted, so the rules still apply.'],
        ],
      },
      { type: 'line', text: 'You don’t need another tip.', em: 'You need to hear “mine too.”' },
    ],
    faq: [
      ['How common is loneliness among parents?', 'Common. In an April 2024 survey by The Ohio State University Wexner Medical Center, 66% of parents said the demands of parenthood sometimes or frequently feel isolating and lonely, and 38% said they have no one to support them in their parenting role.'],
      ['Why does it help to hear from other parents?', 'Experience answers a different question than expertise. An expert can tell you what’s typical. Another parent can tell you what it was like, what they tried and that they got through it. Hearing it in their voice makes it easier to believe.'],
      ['Is Poddn a support group or therapy?', 'No. Poddn is a community where parents post and listen to short voice recordings. It isn’t an emergency or medical service, and it isn’t counselling. If you’re struggling, please talk to a doctor or a mental health professional.'],
      ['Which parents can I hear on Poddn?', 'Every kind: moms, dads, grandparents, step-parents, single parents, foster and adoptive parents and guardians. Each has a tag, so you can find parents in the same situation.'],
      FREE,
    ],
    related: ['/voice/why-a-human-voice-matters', '/for/single-parents', '/not-an-influencer'],
    byline: BYLINE,
    disclosure: DISCLOSURE,
    cites: 'research',
    checked: CHECKED,
    sources: [
      ['The Ohio State University Wexner Medical Center, “New survey finds loneliness epidemic runs deep among parents” (April 24, 2024)', 'https://wexnermedical.osu.edu/mediaroom/pressreleaselisting/new-survey-finds-loneliness-epidemic-runs-deep-among-parents'],
      ['U.S. Surgeon General, “Parents Under Pressure: The U.S. Surgeon General’s Advisory on the Mental Health & Well-Being of Parents” (2024)', 'https://www.hhs.gov/surgeongeneral/reports-and-publications/parents/index.html'],
      ['Dennis and colleagues, “Effect of peer support on prevention of postnatal depression among high risk women: multisite randomised controlled trial”, BMJ (2009)', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2628301/'],
    ],
    published: PUBLISHED,
    updated: PUBLISHED,
  },

  {
    path: '/voice/recorded-in-real-time',
    group: 'voice',
    nav: 'Recorded in real time',
    title: 'Recorded in Real Time: Why a Pod Is Just You Talking',
    description: 'On Poddn you press record and talk. No script, no splicing, no effects. Why saying it in one go, in the moment, is what makes a voice sound like a person.',
    keywords: ['unscripted voice notes', 'record in real time', 'authentic voice social', 'unedited audio app', 'voice recording app for parents'],
    eyebrow: 'Recorded in real time',
    h1: ['Press record. Talk.', 'That’s the whole studio.'],
    lead: 'A pod is made the way you’d say something to a friend: once, out loud, as it comes. There’s nothing to edit it with, and that’s on purpose.',
    photo: { key: 'backyard', alt: 'A dad on the back steps at dusk recording a voice note while two kids kick a ball on the lawn behind him' },
    answer:
      'A pod on Poddn is recorded in real time. You tap the mic, talk for anything from 3 seconds to 3 minutes, and tap to stop. You hear it back, then post it or record it again. There are no tools for cutting or splicing, no voice effects and no upload button. Poddn only levels the volume, trims the silence at the start and end, and adds captions. The point is that what other parents hear is a person talking, with the pauses and the laugh left in.',
    blocks: [
      {
        type: 'ranked',
        title: 'How a pod gets made',
        items: [
          ['Tap the mic.', 'One button. The clock starts when you do.'],
          ['Talk.', 'A quick thought or a full take, up to 3 minutes. A car door, a dog, a small voice asking for a snack: all fine. That’s what a parent’s day sounds like.'],
          ['Tap to stop, and listen back.', 'You get to hear it before anyone else does.'],
          ['Post it, or record it again.', 'Those are the two choices. There’s no timeline to drag, nothing to cut out, no effect to pick.'],
          ['Poddn does the boring part.', 'It levels the volume, trims the silence at the very start and end, writes the captions and suggests a title if you didn’t give one. The pauses in the middle stay, because they’re part of how you said it.'],
        ],
      },
      {
        type: 'prose',
        title: 'Why we don’t let you polish it',
        paras: [
          'Because polish is the thing that makes people feel far away.',
          'You know the difference without being told. A friend’s voice note from the car has a turn signal in it. She starts a sentence, drops it, laughs, starts again. A scripted video has none of that, and something in you stays a little more guarded while you watch.',
          'People who study the voice have a precise way of saying this. Amit Kumar and Nicholas Epley write that a voice carries cues “like pauses and intonation” that “reveal thinking and feeling as it is occurring in the mind of another person.”',
          'As it is occurring. Not after three takes and an edit.',
          'When Juliana Schroeder and her colleagues looked at why people seem more human when you hear them than when you read them, the differences that may explain it were intonation and how often the speaker paused. So the hesitation you’d cut is doing a job. **It’s how a listener knows there’s somebody there, working it out as they go.**',
          'That’s what recording in real time is for. It keeps the part of you that makes another parent think “oh, she’s like me.” The research behind it is in [why a human voice matters](/voice/why-a-human-voice-matters).',
        ],
      },
      {
        type: 'points',
        title: 'What real time gives the person listening',
        items: [
          ['The pause.', 'The half second before the hard part. You can hear someone deciding to say it.'],
          ['The laugh.', 'Usually at themselves. It’s the quickest way to know you’re not being lectured.'],
          ['The background.', 'A real Tuesday, not a set.'],
          ['The first version.', 'What they actually think, before they’ve had time to make it sound impressive.'],
        ],
      },
      {
        type: 'points',
        title: 'What it gives the person talking',
        items: [
          ['Nothing to get right.', 'There’s no edit to do, so there’s no edit to worry about. Talk, listen back, post.'],
          ['Three minutes, tops.', 'A limit is a kindness. It’s hard to overthink something that short.'],
          ['A do-over when you want one.', 'Record again if it came out wrong. Rehearse first if that’s how you are. Then let it go.'],
          ['No getting ready.', 'There’s no camera. Pajamas, parked car, laundry room: nobody sees any of it.'],
        ],
      },
      {
        type: 'prose',
        title: 'Real time doesn’t mean live',
        paras: [
          'One thing this doesn’t mean: pods aren’t broadcast as you speak. Nobody hears you while you’re talking. You record, you listen back, you decide. Rooms where people talk at the same moment are a different kind of app, and we cover the difference in [our guide to short audio apps](/best/micro-podcasting-apps).',
          'Replies work the same way. When another parent answers your pod with their voice, they pressed record and talked, too. That’s why a thread on Poddn sounds more like a kitchen table than a comment section. And it’s why it matters [who you’re hearing](/voice/hearing-real-parents).',
        ],
      },
      { type: 'line', text: 'Don’t make content.', em: 'Just say it.' },
    ],
    faq: [
      ['Can I edit a pod before I post it?', 'You can listen back and record it again, and you can add a title, a category and tags. There are no tools for cutting or rearranging the audio. Poddn levels the volume and trims silence from the start and end for you.'],
      ['Can I upload audio I recorded somewhere else?', 'No. There’s no upload button in Poddn. You make a pod by pressing record and talking.'],
      ['Is a pod live?', 'No. “Real time” means you say it in one go, as it comes. Nobody hears it until you’ve pressed post.'],
      ['How long can a pod be?', 'From 3 seconds to 3 minutes.'],
      ['What if I mess up?', 'Record again. Or leave it in. The stumble is often the most human part.'],
      FREE,
    ],
    related: ['/voice/why-a-human-voice-matters', '/public-voice-notes', '/not-an-influencer'],
    byline: BYLINE,
    disclosure: DISCLOSURE,
    cites: 'research',
    checked: CHECKED,
    sources: [KUMAR_EPLEY, SCHROEDER],
    published: PUBLISHED,
    updated: PUBLISHED,
  },
];
