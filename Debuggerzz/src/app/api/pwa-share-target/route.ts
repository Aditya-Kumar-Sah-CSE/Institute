import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { randomUUID } from 'crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_REQUEST_SIZE = 15 * 1024 * 1024; // 15 MB
const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15 MB

const ALLOWED_FILE_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

async function matchesAllowedSignature(file: File): Promise<boolean> {
  const mime = file.type.toLowerCase();
  if (!ALLOWED_FILE_TYPES.has(mime)) return false;
  const buf = Buffer.from(await file.slice(0, 16).arrayBuffer());
  if (buf.length < 4) return false;
  if (mime === 'application/pdf') return buf.subarray(0, 4).toString('ascii') === '%PDF';
  if (mime === 'image/png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (mime === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mime === 'image/webp') return buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  if (mime === 'video/webm') return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  if (mime === 'video/mp4' || mime === 'video/quicktime') return buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
  return false;
}

function redirectTo(req: NextRequest, path: string) {
  return NextResponse.redirect(new URL(path, req.url), {
    status: 303,
  });
}

export async function POST(req: NextRequest) {
  try {
    // ---------------------------------------------------------
    // 1. Reject oversized request before parsing multipart data
    // ---------------------------------------------------------
    const contentLength = req.headers.get('content-length');

    if (
      contentLength &&
      Number.parseInt(contentLength, 10) > MAX_REQUEST_SIZE
    ) {
      return redirectTo(
        req,
        '/dashboard?error=FileTooLarge'
      );
    }

    // ---------------------------------------------------------
    // 2. Read Android Share Target payload
    // ---------------------------------------------------------
    const formData = await req.formData();

    const title =
      typeof formData.get('title') === 'string'
        ? String(formData.get('title')).trim()
        : '';

    const text =
      typeof formData.get('text') === 'string'
        ? String(formData.get('text')).trim()
        : '';

    const sharedUrl =
      typeof formData.get('url') === 'string'
        ? String(formData.get('url')).trim()
        : '';

    const files = formData
      .getAll('file')
      .filter(
        (value): value is File =>
          typeof File !== 'undefined' && value instanceof File
      );

    // ---------------------------------------------------------
    // 3. Empty share
    // ---------------------------------------------------------
    if (files.length === 0 && !text && !sharedUrl) {
      return redirectTo(req, '/');
    }

    // ---------------------------------------------------------
    // 4. Validate files
    // ---------------------------------------------------------
    for (const file of files) {
      if (file.size <= 0) {
        continue;
      }

      if (file.size > MAX_FILE_SIZE) {
        return redirectTo(
          req,
          '/dashboard?error=FileTooLarge'
        );
      }

      if (!(await matchesAllowedSignature(file))) {
        return redirectTo(
          req,
          '/dashboard?error=UnsupportedFileType'
        );
      }
    }

    // ---------------------------------------------------------
    // 5. Supabase server client
    // ---------------------------------------------------------
    const cookieStore = await cookies();

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },

          setAll(cookiesToSet) {
            try {
              cookiesToSet.forEach(
                ({ name, value, options }) => {
                  cookieStore.set(name, value, options);
                }
              );
            } catch {
              // Cookie mutation may not be available
              // in every Next.js execution context.
            }
          },
        },
      }
    );

    // ---------------------------------------------------------
    // 6. Authenticate user
    // ---------------------------------------------------------
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return redirectTo(req, '/login');
    }

    // ---------------------------------------------------------
    // 7. Get role from existing profiles table
    // ---------------------------------------------------------
    const {
      data: profile,
      error: profileError,
    } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single();

    let isInstructor = false;
    if (profileError || !profile) {
      console.warn(
        '[PWA SHARE] Profile lookup failed, defaulting to student:',
        profileError
      );
    } else {
      const role = String(profile.role || '')
        .trim()
        .toLowerCase();

      isInstructor =
        role === 'instructor' ||
        role === 'admin' ||
        role === 'developer';
    }

    // ---------------------------------------------------------
    // 8. Prepare attachments
    // ---------------------------------------------------------
    const attachments: Array<{
      id: string;
      name: string;
      type: string;
      size: number;
      url: string;
    }> = [];

    // ---------------------------------------------------------
    // 9. Upload files
    // ---------------------------------------------------------
    const { uploadSingleFileWithFallback } = await import('@/lib/storage-service');

    for (const file of files) {
      if (!file.size || !file.name) {
        continue;
      }

      const attachmentId = randomUUID();
      const originalName = file.name;

      const uploadResult = await uploadSingleFileWithFallback({
        file,
        filename: `${attachmentId}_${originalName}`,
        mimeType: file.type || 'application/octet-stream',
        bucketName: 'lesson_notes',
        pathPrefix: `temp/${user.id}`,
        category: 'Other',
        userId: user.id,
      });

      if (!uploadResult.success || !uploadResult.url) {
        console.error('[PWA SHARE] Storage upload failed:', uploadResult.error);
        return redirectTo(req, '/dashboard?error=ShareUploadFailed');
      }

      attachments.push({
        id: attachmentId,
        name: originalName,
        type: file.type,
        size: file.size,
        url: uploadResult.url,
      });
    }

    // ---------------------------------------------------------
    // 10. Text / URL sharing
    // ---------------------------------------------------------
    if (
      attachments.length === 0 &&
      (sharedUrl || text)
    ) {
      attachments.push({
        id: randomUUID(),
        name: title || 'Shared Link',
        type: 'text/plain',
        size: 0,
        url: sharedUrl || text,
      });
    }

    // ---------------------------------------------------------
    // 11. Safety check
    // ---------------------------------------------------------
    if (attachments.length === 0) {
      return redirectTo(
        req,
        '/dashboard?error=InvalidShare'
      );
    }

    // ---------------------------------------------------------
    // 12. Redirect based on authenticated role
    // ---------------------------------------------------------
    const destination = isInstructor
      ? '/instructor/share-upload'
      : '/share-doubt';

    const redirectUrl = new URL(
      destination,
      req.url
    );

    redirectUrl.searchParams.set(
      'files',
      JSON.stringify(attachments)
    );

    return NextResponse.redirect(
      redirectUrl,
      {
        status: 303,
      }
    );
  } catch (error) {
    console.error(
      '[PWA SHARE] Unexpected error:',
      error
    );

    return redirectTo(
      req,
      '/dashboard?error=ShareFailed'
    );
  }
}