import { describe, expect, it } from 'vitest';
import { transcriptPreview } from '@/components/Transcript';

describe('transcript preview', () => {
  it('shows the first two sentences and says there is more', () => {
    const r = transcriptPreview('First thing. Second thing! Third thing? Fourth.');
    expect(r).toEqual({ preview: 'First thing. Second thing!', truncated: true });
  });
  it('a short transcript is shown whole', () => {
    expect(transcriptPreview('Just one sentence.')).toEqual({ preview: 'Just one sentence.', truncated: false });
    expect(transcriptPreview('no punctuation at all')).toEqual({ preview: 'no punctuation at all', truncated: false });
  });
  it('a long run-on is cut at a word, with an ellipsis', () => {
    const long = 'word '.repeat(100).trim();
    const r = transcriptPreview(long);
    expect(r.truncated).toBe(true);
    expect(r.preview.endsWith('…')).toBe(true);
    expect(r.preview.length).toBeLessThanOrEqual(241);
  });
});
