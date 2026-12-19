import React from 'react';
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import DiscussionThread from './components/DiscussionThread';
import { fetchProfilesMapByIds } from '@/features/courses/lib/pollProfiles';

export const dynamic = 'force-dynamic';

export default async function DiscussionPage({ 
  params 
}: { 
  params: Promise<{ courseId: string, lessonId: string, doubtId: string }> 
}) {
  const { doubtId } = await params;
  
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) redirect('/login');
  
  const { data: profile } = await supabase.from('profiles').select('id, name, avatar_url, role').eq('id', user.id).maybeSingle();
  if (!profile) return <div>Profile error</div>;

  const [doubtRes, repliesRes] = await Promise.all([
    supabase
      .from('doubts')
      .select(`
        *,
        course:courses(title),
        lesson:lessons(title),
        tags:doubt_tags(tag_name),
        likes:doubt_likes(user_id)
      `)
      .eq('id', doubtId)
      .maybeSingle(),
    supabase
      .from('doubt_replies')
      .select(`
        *,
        votes:reply_votes(user_id, vote_type)
      `)
      .eq('doubt_id', doubtId)
      .order('created_at', { ascending: true }),
  ]);

  const { data: rawDoubt, error } = doubtRes;
  if (error || !rawDoubt) {
    console.error(error);
    return <div>Doubt not found or you don't have access.</div>;
  }

  const rawReplies = repliesRes.data || [];
  const authorIds = [
    rawDoubt.user_id,
    ...rawReplies.map((r: any) => r.user_id),
  ].filter(Boolean);
  const authorMap = await fetchProfilesMapByIds(supabase, authorIds, {
    includeRole: true,
    includeAvatar: true,
  });

  const doubtAuthor = rawDoubt.user_id ? authorMap.get(rawDoubt.user_id) : null;
  const doubt = {
    ...rawDoubt,
    author: doubtAuthor
      ? { name: doubtAuthor.name, avatar_url: doubtAuthor.avatar_url ?? null, role: doubtAuthor.role ?? null }
      : null,
  };

  const replies = rawReplies.map((r: any) => {
    const author = r.user_id ? authorMap.get(r.user_id) : null;
    return {
      ...r,
      author: author
        ? { name: author.name, avatar_url: author.avatar_url ?? null, role: author.role ?? null }
        : null,
    };
  });

  return (
    <div style={{ maxWidth: '900px', margin: '0 auto', width: '100%' }}>
      <DiscussionThread 
        doubt={doubt} 
        replies={replies || []} 
        currentUser={profile} 
      />
    </div>
  );
}
