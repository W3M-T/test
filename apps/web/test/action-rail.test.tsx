import { buildDemoBlurbs } from '@poddn/core/demo';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ActionRail } from '@/components/BlurbCardView';

const noop = () => {};
const rail = (replyCount: number) => {
  const b = { ...buildDemoBlurbs()[0]!, reply_count: replyCount };
  return renderToStaticMarkup(<ActionRail blurb={b} liked={false} saved={false} likeCount={0} onLike={noop} onSave={noop} onShare={noop} onReply={noop} onComments={noop} />);
};

describe('action rail: voice replies', () => {
  it('always offers to reply with your voice, even on a pod with no replies yet', () => {
    const html = rail(0);
    expect(html).toContain('aria-label="Reply with your voice"');
    expect(html).toContain('>Reply<');
  });
  it('shows how many replies there are when it has some', () => {
    const html = rail(3);
    expect(html).toContain('aria-label="Voice replies, 3. Reply with your voice"');
    expect(html).toContain('>3<');
  });
});
