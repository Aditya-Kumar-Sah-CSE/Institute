import React from 'react';
import { createClient } from '@/lib/supabase/server';
import CourseDoubtsClient from './CourseDoubtsClient';
import { fetchProfilesMapByIds } from '../lib/pollProfiles';

interface CourseDoubtsSectionProps {
  courseId: string;
  isEnrolledOrFaculty: boolean;
}

export default async function CourseDoubtsSection({ courseId, isEnrolledOrFaculty }: CourseDoubtsSectionProps) {
  if (!isEnrolledOrFaculty) return null;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const currentUserId = user?.id || '';
  
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', currentUserId).maybeSingle();
  const isFaculty = profile?.role === 'admin' || profile?.role === 'instructor';

  const { data: rawDoubts, error } = await supabase
    .from('doubts')
    .select(`
      *,
      view_count:doubt_views(count),
      replies:doubt_replies(count),
      lesson:lessons(id, title)
    `)
    .eq('course_id', courseId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching course doubts:', error);
  }

  const authorProfiles = await fetchProfilesMapByIds(
    supabase,
    (rawDoubts || []).map((d: any) => d.user_id).filter(Boolean),
    { includeRole: true, includeAvatar: true }
  );

  const doubts = (rawDoubts || []).map((d: any) => {
    const author = d.user_id ? authorProfiles.get(d.user_id) : null;
    return {
      ...d,
      author: author
        ? { name: author.name, avatar_url: author.avatar_url ?? null, role: author.role ?? null }
        : null,
    };
  });

  const userLikes = new Set<string>();
  if (doubts && doubts.length > 0 && currentUserId) {
    const doubtIds = doubts.map(d => d.id);
    const { data: likesData } = await supabase
      .from('doubt_likes')
      .select('doubt_id')
      .eq('user_id', currentUserId)
      .in('doubt_id', doubtIds);
      
    if (likesData) {
      likesData.forEach(l => userLikes.add(l.doubt_id));
    }
    
    doubts.forEach(d => {
      d.has_liked = userLikes.has(d.id);
    });
  }

  return (
    <CourseDoubtsClient 
      courseId={courseId} 
      initialDoubts={doubts || []} 
      currentUserId={currentUserId}
      isFaculty={isFaculty}
    />
  );
}
