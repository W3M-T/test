import { describe, expect, it } from 'vitest';
import { createOpenAIEnricher, DEFAULT_ENRICH_MODEL, readEnrichment, type ResponsesClient } from '../src/ai/enrich';

const transcript = 'So, your first business should be boring. Everybody wants an app, nobody wants to run a laundromat.';
const msg = (...content: Array<{ type: string; text?: string; refusal?: string }>) => ({ type: 'message', content });
const text = (t: string) => ({ type: 'output_text', text: t });

function fakeClient(reply: () => unknown) {
  const calls: Array<Record<string, unknown>> = [];
  const client: ResponsesClient = {
    responses: {
      async create(params) {
        calls.push(params);
        const r = reply();
        if (r instanceof Error) throw r;
        return r as never;
      },
    },
  };
  return { client, calls };
}

describe('OpenAI title + category + tags enricher', () => {
  it('asks GPT Luna for strict JSON and uses the answer', async () => {
    const { client, calls } = fakeClient(() => ({
      status: 'completed',
      output: [{ type: 'reasoning' }, msg(text(JSON.stringify({ title: '“Your first business should be boring”', category: 'tips', tags: ['business', 'money'] })))],
    }));
    const e = await createOpenAIEnricher(client).enrich({ transcript, caption: 'Hot take' });
    expect(e).toEqual({ title: 'Your first business should be boring', topic: 'tips', tags: ['business', 'money'], source: 'openai' });
    expect(calls).toHaveLength(1);
    const p = calls[0]!;
    expect(p.model).toBe(DEFAULT_ENRICH_MODEL);
    expect(DEFAULT_ENRICH_MODEL).toBe('gpt-6-luna');
    expect(p.store).toBe(false);
    expect(p.reasoning).toEqual({ effort: 'low' });
    expect((p.text as { format: { type: string; strict: boolean } }).format).toMatchObject({ type: 'json_schema', strict: true });
    expect(p.input).toContain("Author's caption: Hot take");
    expect(p.input).toContain(`<transcript>\n${transcript}\n</transcript>`);
    const schema = (p.text as { format: { schema: { properties: Record<string, { enum?: string[]; maxItems?: number; items?: { enum: string[] } }>; required: string[] } } }).format.schema;
    expect(schema.properties.category!.enum).toEqual(['venting', 'tips', 'wins', 'questions', 'funny']);
    expect(schema.properties.tags!.maxItems).toBe(5);
    expect(schema.properties.tags!.items!.enum).toContain('toddlers');
    expect(schema.required).toEqual(['title', 'category', 'tags']);
  });

  it('uses the configured model', async () => {
    const { client, calls } = fakeClient(() => ({ output: [msg(text('{"title":"T","category":"tips","tags":[]}'))] }));
    await createOpenAIEnricher(client, 'gpt-5.6-luna').enrich({ transcript });
    expect(calls[0]!.model).toBe('gpt-5.6-luna');
  });

  it('finds the JSON even when the model adds an extra message item', async () => {
    const { client } = fakeClient(() => ({
      output: [msg(text('Here is your headline:')), msg(text('{"title":"Boring businesses win","category":"tips","tags":["business"]}'))],
    }));
    expect(await createOpenAIEnricher(client).enrich({ transcript })).toMatchObject({ title: 'Boring businesses win', source: 'openai' });
  });

  it('keeps the title but falls back to a keyword category when the category is not allowed, and drops unknown tags', async () => {
    const { client } = fakeClient(() => ({ output: [msg(text('{"title":"We finally did it","category":"made-up","tags":["toddlers","made-up","Toddlers","dads"]}'))] }));
    const e = await createOpenAIEnricher(client).enrich({ transcript: 'She finally slept through the night. So proud of her.' });
    expect(e).toEqual({ title: 'We finally did it', topic: 'wins', tags: ['toddlers', 'dads'], source: 'openai' });
  });

  it('keeps an empty tag list from the model (no tag is a valid answer)', async () => {
    const { client } = fakeClient(() => ({ output: [msg(text('{"title":"T","category":"venting","tags":[]}'))] }));
    expect((await createOpenAIEnricher(client).enrich({ transcript: 'My toddler had a tantrum.' })).tags).toEqual([]);
  });

  it('falls back to heuristics on a refusal, an empty answer or an error', async () => {
    const refusal = fakeClient(() => ({ output: [msg({ type: 'refusal', refusal: 'no' })] }));
    expect((await createOpenAIEnricher(refusal.client).enrich({ transcript })).source).toBe('heuristic');

    const empty = fakeClient(() => ({ status: 'incomplete', output: [{ type: 'reasoning' }] }));
    const e = await createOpenAIEnricher(empty.client).enrich({ transcript });
    expect(e).toEqual({ title: 'Your first business should be boring.', topic: null, tags: ['business'], source: 'heuristic' });

    const broken = fakeClient(() => new Error('model_not_found'));
    expect((await createOpenAIEnricher(broken.client).enrich({ transcript })).source).toBe('heuristic');
  });

  it('does not call the API for an empty transcript', async () => {
    const { client, calls } = fakeClient(() => ({ output: [] }));
    expect((await createOpenAIEnricher(client).enrich({ transcript: '   ', caption: 'Dinner thoughts' })).source).toBe('heuristic');
    expect(calls).toHaveLength(0);
  });
});

describe('readEnrichment', () => {
  it('ignores non-JSON text and non-message items', () => {
    expect(readEnrichment({ output: [{ type: 'reasoning' }, msg(text('not json'))] })).toBeNull();
    expect(readEnrichment({ output: [msg(text('{"title":"A","category":"tips","tags":["dads",3]}'))] })).toEqual({ title: 'A', topic: 'tips', tags: ['dads'] });
    expect(readEnrichment({ output: [msg(text('{"title":"A"}'))] })).toEqual({ title: 'A', topic: '', tags: [] });
    expect(readEnrichment({})).toBeNull();
  });
});
