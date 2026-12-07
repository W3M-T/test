import { buildDemoBlurbs } from '@poddn/core/demo';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ActionRail } from '@/components/BlurbCardView';

const noop = () => {};
const rail = (replyCount: number) => {
  const b = { ...buildDemoBlurbs()[0]!, reply_count: replyCount };
  return renderToStaticMarkup(<ActionRail blurb={b} liked={false} saved={false} likeCount={0} onLike={noop} onSave={noop} onShare={noop} onReply={noop} onComments={noop} />);
};

describe('action rail: no voice-reply promise on the web', () => {
  it('hides the voice replies button when a pod has none', () => {
    expect(rail(0)).not.toContain('aria-label="Voice replies"');
  });
  it('shows it (to open the existing replies) when it has some', () => {
    expect(rail(3)).toContain('aria-label="Voice replies"');
  });
});
