'use server';

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';

export async function getPendingEnrollments() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) return { error: 'Not logged in' };

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, status')
    .eq('id', user.id)
    .single();

  const role = (profile?.role || '').toLowerCase();
  if (profile?.status !== 'active') return { error: 'Account is not active' };
  const isAdminOrSuper = ['super_admin', 'superadmin', 'admin', 'developer', 'platform_owner'].includes(role);
  if (!isAdminOrSuper && role !== 'instructor') return { error: 'Unauthorized' };

  const adminSupabase = await createAdminClient();
  let courseIds: string[] | null = null;

  if (!isAdminOrSuper) {
    // Instructor roster access is limited to courses they created.
    const { data: courses } = await adminSupabase
      .from('courses')
      .select('id')
      .eq('created_by', user.id);

    if (!courses || courses.length === 0) return { data: [] };

    courseIds = courses.map(c => c.id);
  }

  let query = adminSupabase
    .from('enrollments')
    .select('id, user_id, course_id, status, enrolled_at, courses(title)')
    .eq('status', 'pending')
    .order('enrolled_at', { ascending: false });
  if (courseIds) query = query.in('course_id', courseIds);
  const { data: enrollmentRows, error } = await query;

  if (error) return { error: error.message };

  const ids = [...new Set((enrollmentRows || []).map(row => row.user_id))];
  const [{ data: publicRows }, { data: privateRows }] = await Promise.all([
    adminSupabase.from('public_profiles').select('id, name, avatar_url').in('id', ids),
    // Email and institute identifiers are shown only to active staff for their
    // own course roster (or platform admins above).
    adminSupabase.from('profiles').select('id, email, institute_id').in('id', ids),
  ]);
  const publicById = new Map((publicRows || []).map(row => [row.id, row]));
  const privateById = new Map((privateRows || []).map(row => [row.id, row]));
  return { data: (enrollmentRows || []).map(row => ({
    ...row,
    profiles: { ...publicById.get(row.user_id), ...privateById.get(row.user_id) },
  })) };
}

export async function approveEnrollment(enrollmentId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Not logged in' };

  const adminSupabase = await createAdminClient();

  const { data: enrollment, error: fetchErr } = await adminSupabase
    .from('enrollments')
    .select('user_id, course_id, courses(title, created_by)')
    .eq('id', enrollmentId)
    .single();

  if (fetchErr || !enrollment) {
    return { error: fetchErr?.message || 'Enrollment not found' };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  const role = (profile?.role || '').toLowerCase();
  const isSuperOrAdmin = ['super_admin', 'superadmin', 'admin', 'developer', 'platform_owner'].includes(role);
  const courseCreator = (enrollment.courses as any)?.created_by;
  const isCreator = courseCreator === user.id;

  if (!isSuperOrAdmin && !isCreator && role !== 'instructor') {
    return { error: 'Unauthorized to approve this enrollment' };
  }

  const { error } = await adminSupabase
    .from('enrollments')
    .update({ status: 'approved' })
    .eq('id', enrollmentId);

  if (error) return { error: error.message };

  const courseTitle = Array.isArray(enrollment.courses)
    ? enrollment.courses[0]?.title
    : (enrollment.courses as { title: string } | null)?.title || 'the course';

  try {
    await adminSupabase.from('notifications').insert({
      user_id: enrollment.user_id,
      type: 'system',
      message: `Congratulations! Your enrollment in ${courseTitle} has been approved.`,
      link: `/courses/${enrollment.course_id}`
    });
  } catch (notifErr) {
    console.warn('Non-critical notification insert warning:', notifErr);
  }

  if (enrollment.course_id) {
    revalidatePath(`/courses/${enrollment.course_id}`);
  }
  revalidatePath('/instructor/enrollments');
  revalidatePath('/instructor/students');
  revalidatePath('/admin/enrollments');
  revalidatePath('/admin/students');
  revalidatePath('/courses');
  revalidatePath('/dashboard');
  return { success: true };
}

export async function rejectEnrollment(enrollmentId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Not logged in' };

  const adminSupabase = await createAdminClient();
  
  const { data: enrollment, error: fetchErr } = await adminSupabase
    .from('enrollments')
    .select('user_id, course_id, courses(title, created_by)')
    .eq('id', enrollmentId)
    .single();

  if (fetchErr || !enrollment) {
    return { error: fetchErr?.message || 'Enrollment not found' };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  const role = (profile?.role || '').toLowerCase();
  const isSuperOrAdmin = ['super_admin', 'superadmin', 'admin', 'developer', 'platform_owner'].includes(role);
  const courseCreator = (enrollment.courses as any)?.created_by;
  const isCreator = courseCreator === user.id;

  if (!isSuperOrAdmin && !isCreator && role !== 'instructor') {
    return { error: 'Unauthorized to reject this enrollment' };
  }

  const { error } = await adminSupabase
    .from('enrollments')
    .update({ status: 'rejected' })
    .eq('id', enrollmentId);

  if (error) return { error: error.message };

  const courseTitle = Array.isArray(enrollment.courses)
    ? enrollment.courses[0]?.title
    : (enrollment.courses as { title: string } | null)?.title || 'the course';

  try {
    await adminSupabase.from('notifications').insert({
      user_id: enrollment.user_id,
      type: 'system',
      message: `Your enrollment in ${courseTitle} has been rejected.`,
      link: `/catalog`
    });
  } catch (notifErr) {
    console.warn('Non-critical notification insert warning:', notifErr);
  }

  if (enrollment.course_id) {
    revalidatePath(`/courses/${enrollment.course_id}`);
  }
  revalidatePath('/instructor/enrollments');
  revalidatePath('/instructor/students');
  revalidatePath('/admin/enrollments');
  revalidatePath('/admin/students');
  revalidatePath('/courses');
  revalidatePath('/dashboard');
  return { success: true };
}

export async function approveEnrollmentFormAction(enrollmentId: string): Promise<void> {
  await approveEnrollment(enrollmentId);
}

export async function rejectEnrollmentFormAction(enrollmentId: string): Promise<void> {
  await rejectEnrollment(enrollmentId);
}
