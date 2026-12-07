import { readFileSync } from 'node:fs';
import path from 'node:path';
import { matchTopic, TOPICS } from '@poddn/core';
import { describe, expect, it } from 'vitest';
import { INVOCATION_NAME } from '@/lib/alexa/handler';

const modelPath = path.resolve(__dirname, '../../../integrations/alexa/skill-package/interactionModels/custom/en-US.json');
const model = JSON.parse(readFileSync(modelPath, 'utf8')).interactionModel.languageModel;
const skill = JSON.parse(readFileSync(path.resolve(__dirname, '../../../integrations/alexa/skill-package/skill.json'), 'utf8'));
const readme = readFileSync(path.resolve(__dirname, '../../../integrations/alexa/README.md'), 'utf8');
const handlerSrc = readFileSync(path.resolve(__dirname, '../lib/alexa/handler.ts'), 'utf8');

describe('Alexa interaction model', () => {
  it('matches the invocation name the skill speaks', () => {
    expect(model.invocationName).toBe(INVOCATION_NAME);
    // Lowercase letters and spaces only. A one-word invocation name is allowed because it's the
    // brand itself ("podden" = Poddn); certification needs proof of brand ownership.
    expect(model.invocationName).toMatch(/^[a-z ]+$/);
    expect(model.invocationName.split(' ').length >= 2 || model.invocationName === 'podden').toBe(true);
  });

  it('has every @poddn/core topic as a TOPIC slot value (regenerate with scripts/build-model.ts)', () => {
    const type = model.types.find((t: { name: string }) => t.name === 'TOPIC');
    expect(type.values.map((v: { id: string }) => v.id).sort()).toEqual(TOPICS.map((t) => t.slug).sort());
  });

  it('declares every intent the handler implements, and the handler covers every declared intent', () => {
    const declared: string[] = model.intents.map((i: { name: string }) => i.name);
    const handled = [...handlerSrc.matchAll(/case '((?:AMAZON\.)?[A-Za-z]+Intent)'/g)].map((m) => m[1]!);
    for (const name of handled) expect(declared).toContain(name);
    for (const name of declared) expect(handled).toContain(name);
  });

  it('example phrases and the README only ask for topics that exist', () => {
    const phrases: string[] = [...skill.manifest.publishingInformation.locales['en-US'].examplePhrases, ...readme.matchAll(/“Alexa, ask Poddn to play ([^”]+)”/g)].map((p) => (typeof p === 'string' ? p : p[0]));
    const asked = phrases.flatMap((p) => [...p.matchAll(/play ([a-z ]+?)(?:”|"|$)/gi)].map((m) => m[1]!.trim()));
    expect(asked.length).toBeGreaterThan(0);
    for (const word of asked) {
      for (const w of word.split(/\s*\/\s*/)) expect(['trending', 'following', 'for you'].includes(w) || !!matchTopic(w), w).toBe(true);
    }
  });
});
