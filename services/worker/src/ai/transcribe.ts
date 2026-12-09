/**
 * Speech-to-text with word timestamps (OpenAI). We use whisper-1 with verbose_json +
 * word/segment granularities because it is the model that returns word-level timing,
 * which is what live captions need. Newer gpt-*-transcribe models only return text
 * (or coarse diarized segments), so they are a fallback for text only.
 */
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import OpenAI, { toFile } from 'openai';
import type { TranscriptSegment } from '@poddn/core';
import { buildSegments, toLanguageCode, type TimedWord } from './segments';

export interface Transcription {
  text: string;
  language: string | null;
  segments: TranscriptSegment[];
  /** The recognizer's own word timings (seconds), when the model gives them. */
  words?: TimedWord[];
  model: string;
}

export interface Transcriber {
  transcribe(path: string, durationMs: number, opts?: { alignTo?: string }): Promise<Transcription>;
}

interface VerboseTranscription {
  text: string;
  language?: string;
  words?: TimedWord[];
}

export function createOpenAITranscriber(client: OpenAI, model = 'whisper-1'): Transcriber {
  return {
    async transcribe(path, durationMs, opts = {}) {
      const file = await toFile(await readFile(path), basename(path), { type: 'audio/mp4' });
      if (model === 'whisper-1') {
        const res = (await client.audio.transcriptions.create({
          file,
          model,
          response_format: 'verbose_json',
          timestamp_granularities: ['word', 'segment'],
        })) as unknown as VerboseTranscription;
        const text = (res.text ?? '').trim();
        return {
          text,
          language: toLanguageCode(res.language),
          segments: buildSegments(opts.alignTo ?? text, res.words ?? [], durationMs),
          words: res.words ?? [],
          model,
        };
      }
      // Text-only models: evenly-timed captions.
      const res = await client.audio.transcriptions.create({ file, model, response_format: 'json' });
      const text = (res.text ?? '').trim();
      return { text, language: null, segments: buildSegments(opts.alignTo ?? text, [], durationMs), model };
    },
  };
}
