/**
 * Generates skill-package/interactionModels/custom/en-US.json from @poddn/core so the
 * Alexa topic list and voice phrasing never drift from the app's voice grammar.
 * Run: npx tsx integrations/alexa/scripts/build-model.ts
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOPICS } from '../../../packages/core/src/topics';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '../skill-package/interactionModels/custom/en-US.json');

const model = {
  interactionModel: {
    languageModel: {
      invocationName: 'podden',
      intents: [
        { name: 'AMAZON.CancelIntent', samples: [] },
        { name: 'AMAZON.HelpIntent', samples: ['what can I say', 'how does this work'] },
        { name: 'AMAZON.StopIntent', samples: [] },
        { name: 'AMAZON.NavigateHomeIntent', samples: [] },
        { name: 'AMAZON.FallbackIntent', samples: [] },
        { name: 'AMAZON.PauseIntent', samples: [] },
        { name: 'AMAZON.ResumeIntent', samples: [] },
        { name: 'AMAZON.NextIntent', samples: [] },
        { name: 'AMAZON.PreviousIntent', samples: [] },
        { name: 'AMAZON.StartOverIntent', samples: [] },
        { name: 'AMAZON.RepeatIntent', samples: [] },
        { name: 'AMAZON.LoopOnIntent', samples: [] },
        { name: 'AMAZON.LoopOffIntent', samples: [] },
        { name: 'AMAZON.ShuffleOnIntent', samples: [] },
        { name: 'AMAZON.ShuffleOffIntent', samples: [] },
        {
          name: 'PlayFeedIntent',
          slots: [{ name: 'feed', type: 'FEED' }],
          samples: ['play {feed}', 'play my {feed} feed', 'play {feed} pods', 'play {feed} blurbs', 'switch to {feed}', 'go to {feed}', 'what is {feed}', "what's {feed}"],
        },
        {
          name: 'PlayTopicIntent',
          slots: [{ name: 'topic', type: 'TOPIC' }],
          samples: [
            'play {topic}', 'play {topic} pods', 'play {topic} blurbs', 'play some {topic}', 'play something about {topic}',
            'play pods about {topic}', 'play blurbs about {topic}', 'switch to {topic}', 'go to {topic}', 'let me hear {topic}', 'what are people saying about {topic}',
          ],
        },
        { name: 'WhoIsThisIntent', samples: ['who is this', "who's this", "who's talking", 'who is talking', 'who is speaking', 'who said that', 'whose voice is this'] },
        { name: 'LikeIntent', samples: ['like this', 'like that', 'I like this', 'I like that', 'love this', 'heart this'] },
        { name: 'SaveIntent', samples: ['save this', 'save that', 'bookmark this', 'save it for later'] },
        { name: 'FollowIntent', samples: ['follow them', 'follow this person', 'follow her', 'follow him', 'follow this voice', 'subscribe to them'] },
        {
          name: 'CommentIntent',
          slots: [{ name: 'comment', type: 'AMAZON.SearchQuery' }],
          // No "reply {comment}": a reply on Poddn is a voice reply (ReplyIntent).
          samples: ['comment {comment}', 'leave a comment {comment}', 'tell them {comment}', 'post a comment saying {comment}', 'write {comment}'],
        },
        // Speakers can't record, so both of these send a record button to the linked phone.
        {
          name: 'RecordIntent',
          samples: [
            'record', 'record a pod', 'record a new pod', 'record something', 'record a thought', 'record my thought',
            'I have a thought', 'I want to record', 'I want to post', 'start recording', 'start a pod', 'make a pod',
            'post a pod', 'post something', 'share a thought', 'open the recorder',
          ],
        },
        {
          name: 'ReplyIntent',
          samples: [
            'reply', 'reply to this', 'reply to that', 'reply to them', 'reply to her', 'reply to him', 'record a reply',
            'reply with my voice', 'respond', 'respond to this', 'answer this', 'I want to reply', 'talk back',
          ],
        },
        { name: 'LinkAccountIntent', samples: ['link my account', 'link this device', 'connect my account', 'pair this device', 'give me a code', 'sign in'] },
      ],
      types: [
        {
          name: 'FEED',
          values: [
            { id: 'for_you', name: { value: 'for you', synonyms: ['my feed', 'the feed', 'everything', 'recommended'] } },
            { id: 'following', name: { value: 'following', synonyms: ['people I follow', 'my follows', 'my friends'] } },
            { id: 'trending', name: { value: 'trending', synonyms: ['popular', 'hot', "what's hot", 'top'] } },
          ],
        },
        {
          name: 'TOPIC',
          values: TOPICS.map((t) => ({ id: t.slug, name: { value: t.name.toLowerCase(), synonyms: [...t.aliases] } })),
        },
      ],
    },
  },
  version: '1',
};

writeFileSync(out, `${JSON.stringify(model, null, 2)}\n`);
console.log(`wrote ${path.relative(process.cwd(), out)} (${TOPICS.length} topics)`);
