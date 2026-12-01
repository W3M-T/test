import { readFileSync } from 'node:fs';
import path from 'node:path';
import { TOPICS } from '@vox/core';
import { describe, expect, it } from 'vitest';
import { INVOCATION_NAME } from '@/lib/alexa/handler';

const modelPath = path.resolve(__dirname, '../../../integrations/alexa/skill-package/interactionModels/custom/en-US.json');
const model = JSON.parse(readFileSync(modelPath, 'utf8')).interactionModel.languageModel;
const handlerSrc = readFileSync(path.resolve(__dirname, '../lib/alexa/handler.ts'), 'utf8');

describe('Alexa interaction model', () => {
  it('matches the invocation name the skill speaks', () => {
    expect(model.invocationName).toBe(INVOCATION_NAME);
    expect(model.invocationName.split(' ').length).toBeGreaterThanOrEqual(2);
  });

  it('has every @vox/core topic as a TOPIC slot value (regenerate with scripts/build-model.ts)', () => {
    const type = model.types.find((t: { name: string }) => t.name === 'TOPIC');
    expect(type.values.map((v: { id: string }) => v.id).sort()).toEqual(TOPICS.map((t) => t.slug).sort());
  });

  it('declares every intent the handler implements, and the handler covers every declared intent', () => {
    const declared: string[] = model.intents.map((i: { name: string }) => i.name);
    const handled = [...handlerSrc.matchAll(/case '((?:AMAZON\.)?[A-Za-z]+Intent)'/g)].map((m) => m[1]!);
    for (const name of handled) expect(declared).toContain(name);
    for (const name of declared) expect(handled).toContain(name);
  });
});
