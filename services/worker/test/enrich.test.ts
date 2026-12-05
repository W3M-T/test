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

describe('OpenAI title + topic enricher', () => {
  it('asks GPT Luna for strict JSON and uses the answer', async () => {
    const { client, calls } = fakeClient(() => ({
      status: 'completed',
      output: [{ type: 'reasoning' }, msg(text(JSON.stringify({ title: '“Your first business should be boring”', topic: 'business' })))],
    }));
    const e = await createOpenAIEnricher(client).enrich({ transcript, caption: 'Hot take' });
    expect(e).toEqual({ title: 'Your first business should be boring', topic: 'business', source: 'openai' });
    expect(calls).toHaveLength(1);
    const p = calls[0]!;
    expect(p.model).toBe(DEFAULT_ENRICH_MODEL);
    expect(DEFAULT_ENRICH_MODEL).toBe('gpt-6-luna');
    expect(p.store).toBe(false);
    expect(p.reasoning).toEqual({ effort: 'low' });
    expect((p.text as { format: { type: string; strict: boolean } }).format).toMatchObject({ type: 'json_schema', strict: true });
    expect(p.input).toContain("Author's caption: Hot take");
    expect(p.input).toContain(`<transcript>\n${transcript}\n</transcript>`);
  });

  it('uses the configured model', async () => {
    const { client, calls } = fakeClient(() => ({ output: [msg(text('{"title":"T","topic":"business"}'))] }));
    await createOpenAIEnricher(client, 'gpt-5.6-luna').enrich({ transcript });
    expect(calls[0]!.model).toBe('gpt-5.6-luna');
  });

  it('finds the JSON even when the model adds an extra message item', async () => {
    const { client } = fakeClient(() => ({
      output: [msg(text('Here is your headline:')), msg(text('{"title":"Boring businesses win","topic":"business"}'))],
    }));
    expect(await createOpenAIEnricher(client).enrich({ transcript })).toMatchObject({ title: 'Boring businesses win', source: 'openai' });
  });

  it('keeps the title but falls back to a keyword topic when the topic is not allowed', async () => {
    const { client } = fakeClient(() => ({ output: [msg(text('{"title":"Boring businesses win","topic":"made-up"}'))] }));
    const e = await createOpenAIEnricher(client).enrich({ transcript: 'I think AI and startups are changing tech' });
    expect(e).toEqual({ title: 'Boring businesses win', topic: 'technology', source: 'openai' });
  });

  it('falls back to heuristics on a refusal, an empty answer or an error', async () => {
    const refusal = fakeClient(() => ({ output: [msg({ type: 'refusal', refusal: 'no' })] }));
    expect((await createOpenAIEnricher(refusal.client).enrich({ transcript })).source).toBe('heuristic');

    const empty = fakeClient(() => ({ status: 'incomplete', output: [{ type: 'reasoning' }] }));
    const e = await createOpenAIEnricher(empty.client).enrich({ transcript });
    expect(e).toEqual({ title: 'Your first business should be boring.', topic: 'business', source: 'heuristic' });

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
    expect(readEnrichment({ output: [msg(text('{"title":"A","topic":"business"}'))] })).toEqual({ title: 'A', topic: 'business' });
    expect(readEnrichment({})).toBeNull();
  });
});
