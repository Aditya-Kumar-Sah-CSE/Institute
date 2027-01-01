import { getUser } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import AISettingsClient from '@/features/ai-settings/components/AISettingsClient';
import GitHubSettingsSection from '@/features/github/components/GitHubSettingsSection';

export const metadata = {
  title: 'AI Agent & Storage Settings — Debuggerzz',
  description: 'Manage your personal AI provider keys and optional GitHub solution storage.'
};

export default async function AIAgentSettingsPage() {
  const user = await getUser();
  if (!user) {
    redirect('/login');
  }

  return (
    <>
      <AISettingsClient />
      <GitHubSettingsSection userId={user.id} />
    </>
  );
}
