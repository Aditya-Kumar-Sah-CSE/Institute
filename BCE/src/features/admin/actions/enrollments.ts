'use server';

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';

const ALLOWED_ADMIN_ROLES = ['super_admin', 'superadmin', 'admin', 'instructor', 'developer', 'platform_owner'];

export async function getAllPendingEnrollments() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) return { error: 'Not logged in' };

  const { data: profile } = await supabase.from('profiles').select('role, status').eq('id', user.id).single();
  const role = (profile?.role || '').toLowerCase();
  const isPlatformAdmin = ['super_admin', 'superadmin', 'admin', 'developer', 'platform_owner'].includes(role);
  if (profile?.status !== 'active' || (!isPlatformAdmin && role !== 'instructor')) return { error: 'Unauthorized' };
  const adminSupabase = await createAdminClient();
  let courseIds: string[] | null = null;
  if (!isPlatformAdmin) {
    const [{ data: created }, { data: assigned }] = await Promise.all([
      adminSupabase.from('courses').select('id').eq('created_by', user.id),
      adminSupabase.from('course_instructors').select('course_id').eq('instructor_id', user.id),
    ]);
    courseIds = [...new Set([...(created || []).map(row => row.id), ...(assigned || []).map(row => row.course_id)])];
    if (!courseIds.length) return { data: [] };
  }
  let query = adminSupabase
    .from('enrollments')
    .select('id, user_id, course_id, status, enrolled_at, courses(title)')
    .eq('status', 'pending')
    .order('enrolled_at', { ascending: false });
  if (courseIds) query = query.in('course_id', courseIds);
  const { data: rows, error } = await query;

  if (error) return { error: error.message };
  const ids = [...new Set((rows || []).map(row => row.user_id))];
  const [{ data: publicProfiles }, { data: privateProfiles }] = await Promise.all([
    adminSupabase.from('public_profiles').select('id, name, avatar_url').in('id', ids),
    adminSupabase.from('profiles').select('id, email').in('id', ids),
  ]);
  const publicById = new Map((publicProfiles || []).map(row => [row.id, row]));
  const privateById = new Map((privateProfiles || []).map(row => [row.id, row]));
  return { data: (rows || []).map(row => ({ ...row, profiles: { ...publicById.get(row.user_id), ...privateById.get(row.user_id) } })) };
}

export async function adminApproveEnrollment(enrollmentId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Not logged in' };

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  const role = (profile?.role || '').toLowerCase();
  if (!profile || !ALLOWED_ADMIN_ROLES.includes(role)) {
    return { error: 'Unauthorized: admin, instructor, or developer role required' };
  }

  const adminSupabase = await createAdminClient();

  const { error } = await adminSupabase
    .from('enrollments')
    .update({ status: 'approved' })
    .eq('id', enrollmentId);

  let courseId = '';
  if (!error) {
    const { data: enrollment } = await adminSupabase
      .from('enrollments')
      .select('user_id, course_id, courses(title)')
      .eq('id', enrollmentId)
      .single();

    if (enrollment) {
      courseId = enrollment.course_id;
      const courseTitle = Array.isArray(enrollment.courses) ? enrollment.courses[0]?.title : (enrollment.courses as { title: string } | null)?.title || 'the course';
      try {
        await adminSupabase.from('notifications').insert({
          user_id: enrollment.user_id,
          type: 'system',
          message: `Congratulations! Your enrollment in ${courseTitle} has been approved.`,
          link: `/courses/${courseId}`
        });
      } catch (notifErr) {
        console.warn('Non-critical notification insert warning:', notifErr);
      }
    }
  }

  if (error) return { error: error.message };

  if (courseId) {
    revalidatePath(`/courses/${courseId}`);
  }
  revalidatePath('/admin/enrollments');
  revalidatePath('/admin/students');
  revalidatePath('/instructor/enrollments');
  revalidatePath('/instructor/students');
  revalidatePath('/courses');
  revalidatePath('/dashboard');
  return { success: true };
}

export async function adminRejectEnrollment(enrollmentId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Not logged in' };

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  const role = (profile?.role || '').toLowerCase();
  if (!profile || !ALLOWED_ADMIN_ROLES.includes(role)) {
    return { error: 'Unauthorized: admin, instructor, or developer role required' };
  }
  
  const adminSupabase = await createAdminClient();

  const { data: enrollment } = await adminSupabase
    .from('enrollments')
    .select('user_id, course_id, courses(title)')
    .eq('id', enrollmentId)
    .single();

  const { error } = await adminSupabase
    .from('enrollments')
    .update({ status: 'rejected' })
    .eq('id', enrollmentId);

  if (!error && enrollment) {
    const courseTitle = Array.isArray(enrollment.courses) ? enrollment.courses[0]?.title : (enrollment.courses as { title: string } | null)?.title || 'the course';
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
  }

  if (error) return { error: error.message };

  if (enrollment?.course_id) {
    revalidatePath(`/courses/${enrollment.course_id}`);
  }
  revalidatePath('/admin/enrollments');
  revalidatePath('/admin/students');
  revalidatePath('/instructor/enrollments');
  revalidatePath('/instructor/students');
  revalidatePath('/courses');
  revalidatePath('/dashboard');
  return { success: true };
}

export async function adminApproveEnrollmentFormAction(enrollmentId: string): Promise<void> {
  await adminApproveEnrollment(enrollmentId);
}

export async function adminRejectEnrollmentFormAction(enrollmentId: string): Promise<void> {
  await adminRejectEnrollment(enrollmentId);
}
