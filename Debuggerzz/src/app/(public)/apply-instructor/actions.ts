'use server';

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { formatAuthError, isValidEmail, normalizeEmail, validatePasswordStrength } from '@/lib/auth-validation';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

export async function handleRegister(formData: FormData) {
  const sb = await createClient();

  const name = String(formData.get('name') || '').trim();
  const email = normalizeEmail(formData.get('email'));
  const password = String(formData.get('password') || '');

  if (!name || !isValidEmail(email)) {
    redirect('/apply-instructor?error=' + encodeURIComponent('Please enter a valid name and email address.'));
  }
  const passwordErr = validatePasswordStrength(password);
  if (passwordErr) {
    redirect('/apply-instructor?error=' + encodeURIComponent(passwordErr));
  }

  const { data: authData, error: authError } = await sb.auth.signUp({
    email,
    password,
    options: {
      data: { name },
    }
  });

  if (authError || !authData.user) {
    redirect('/apply-instructor?error=' + encodeURIComponent(authError ? formatAuthError(authError, 'signup') : 'Failed to create account'));
  }

  if (Array.isArray(authData.user.identities) && authData.user.identities.length === 0) {
    redirect('/apply-instructor?error=' + encodeURIComponent('An account with this email already exists. Please sign in first.'));
  }

  if (!authData.session) {
    redirect('/verify-email?email=' + encodeURIComponent(email));
  }

  redirect('/apply-instructor');
}

export async function handleSubmitApplication(formData: FormData) {
  const sb = await createClient();
  const { data: { user: currentUser } } = await sb.auth.getUser();

  if (!currentUser) {
    return { error: 'Not authenticated' };
  }

  const bio = formData.get('bio') as string;
  const experience = formData.get('experience') as string;
  const institute_id = (formData.get('institute_id') as string) || null;

  // Note: We no longer upgrade profile to instructor immediately.
  // The user remains a student until the admin approves their application.

  const adminSb = await createAdminClient();

  // If user provided an institute_id, save it to their profile
  if (institute_id) {
    await adminSb.from('profiles').update({ institute_id }).eq('id', currentUser.id);
  }

  // Insert or update application (Upsert for reapply)
  const { error: appError } = await adminSb.from('instructor_applications').upsert({
    user_id: currentUser.id,
    bio,
    experience,
    status: 'pending',
    submitted_at: new Date().toISOString()
  }, { onConflict: 'user_id' });
  
  if (appError) {
    console.error('Application insert error:', appError);
    return { error: 'Failed to submit application: ' + appError.message };
  }

  // System notification for applying as instructor
  await sb.from('notifications').insert({
    user_id: currentUser.id,
    type: 'system',
    message: 'Thank you for applying as an instructor. Please wait for admin approval.',
    link: '/dashboard'
  });

  // Revalidate the root layout so that subsequent navigations (e.g., to dashboard)
  // fetch the updated profile data and reflect the new role/status.
  revalidatePath('/', 'layout');

  // We won't redirect here, so the client component can show the popup.
  return { success: true };
}

export async function handleFullRegistrationAndApplication(formData: FormData) {
  const sb = await createClient();

  const name = String(formData.get('name') || '').trim();
  const email = normalizeEmail(formData.get('email'));
  const password = String(formData.get('password') || '');
  const bio = formData.get('bio') as string;
  const experience = formData.get('experience') as string;
  const institute_id = (formData.get('institute_id') as string) || null;

  if (!name || !isValidEmail(email)) {
    return { error: 'Please enter a valid name and email address.' };
  }
  const passwordErr = validatePasswordStrength(password);
  if (passwordErr) {
    return { error: passwordErr };
  }

  const { data: authData, error: authError } = await sb.auth.signUp({
    email,
    password,
    options: {
      data: { name, institute_id },
    }
  });

  if (authError || !authData.user) {
    return { error: authError ? formatAuthError(authError, 'signup') : 'Failed to create account' };
  }

  if (Array.isArray(authData.user.identities) && authData.user.identities.length === 0) {
    return { error: 'An account with this email already exists. Please sign in first.' };
  }

  const userId = authData.user.id;
  
  // Use admin client to bypass RLS since the user's session isn't fully established in this request yet
  const adminSb = await createAdminClient();

  // Note: We no longer upgrade profile to instructor immediately.
  // The user remains a student until the admin approves their application.

  // Insert or update application (Upsert for reapply)
  const { error: appError } = await adminSb.from('instructor_applications').upsert({
    user_id: userId,
    bio,
    experience,
    status: 'pending',
    submitted_at: new Date().toISOString()
  }, { onConflict: 'user_id' });
  
  if (appError) {
    console.error('Application insert error:', appError);
    return { error: 'Failed to submit application: ' + appError.message };
  }

  // System notification for applying as instructor
  await adminSb.from('notifications').insert({
    user_id: userId,
    type: 'system',
    message: 'Thank you for applying as an instructor. Please wait for admin approval.',
    link: '/dashboard'
  });

  // Revalidate the root layout so that subsequent navigations (e.g., to dashboard)
  // fetch the updated profile data and reflect the new role/status.
  revalidatePath('/', 'layout');

  // We won't redirect here, so the client component can show the popup.
  return { success: true };
}
