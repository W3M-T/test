import { EditTopicScreen } from '@/components/wwtb/TopicForm';

export default async function WwtbEditTopicPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditTopicScreen topicId={Number(id)} />;
}
