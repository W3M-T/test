'use client';
/** The conversation as a panel over the listener: a tall sheet on phones, docked right on desktop. */
import { nameOf, type BlurbCard } from '@poddn/core';
import { useRef, type MutableRefObject } from 'react';
import { Sheet } from '@/components/Sheet';
import type { ConversationTab } from '@/lib/conversation';
import { Conversation, type ConversationController } from './Conversation';

export function ConversationPanel({ pod, tab, autoRecord, onClose, onCounts, onToast, onTake, controllerRef }: {
  pod: BlurbCard;
  tab: ConversationTab;
  autoRecord: 'voice' | 'key' | null;
  onClose: () => void;
  onCounts: (counts: { replies: number; comments: number }) => void;
  onToast: (message: string) => void;
  onTake?: (handsFree: boolean) => void;
  controllerRef: MutableRefObject<ConversationController | null>;
}) {
  const closing = useRef(false);
  const requestClose = () => {
    if (closing.current) return;
    // A recording stops (and waits for review) instead of being lost; a take asks first.
    if (controllerRef.current && !controllerRef.current.closeGuard()) return;
    closing.current = true;
    onClose();
  };
  const who = nameOf(pod.author, pod.is_anonymous && !pod.viewer.is_author);
  return (
    <Sheet variant="panel" title={`Conversation on ${who}’s pod`} header={<span hidden />} onClose={requestClose}>
      <Conversation pod={pod} initialTab={tab} autoRecord={autoRecord} variant="panel"
        onCounts={onCounts} onToast={onToast} onTake={onTake} controllerRef={controllerRef} />
    </Sheet>
  );
}
