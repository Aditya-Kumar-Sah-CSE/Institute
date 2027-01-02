import { NextRequest, NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { refreshGoogleDriveToken } from '@/features/profile/actions/google-drive';
import { checkRateLimitByTier } from '@/lib/rate-limit';

const ALLOWED_DRIVE_CATEGORIES = new Set([
  'Profile Image',
  'Activity History',
  'Certificates',
  'Assignments',
  'Avatars',
  'Other',
]);
const ALLOWED_DRIVE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'video/mp4',
  'video/webm',
]);
const MAX_DRIVE_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

function matchesMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 12) return false;
  if (mime === 'image/png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (mime === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mime === 'image/gif') return buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46;
  if (mime === 'image/webp') return buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
  if (mime === 'application/pdf') return buf.slice(0, 4).toString('ascii') === '%PDF';
  if (mime === 'video/mp4') return buf.slice(4, 8).toString('ascii') === 'ftyp';
  if (mime === 'video/webm') return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  return false;
}

/**
 * POST /api/drive/upload/resumable
 * 
 * Initiates or completes a Google Drive resumable upload on behalf of authenticated user.
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    }

    const rl = checkRateLimitByTier(`drive_upload:${user.id}`, 'sensitive');
    if (!rl.success) {
      return NextResponse.json({ error: rl.error || 'Too many uploads. Please wait.' }, { status: 429 });
    }

    const adminSb = await createAdminClient();
    const { data: driveRecord } = await adminSb
      .from('user_google_drive_tokens')
      .select('access_token, expires_at, subfolders, root_folder_id')
      .eq('user_id', user.id)
      .single();

    if (!driveRecord) {
      return NextResponse.json({ error: 'Google Drive not connected' }, { status: 400 });
    }

    // Auto-refresh token if needed
    let accessToken = driveRecord.access_token;
    const expiresAt = new Date(driveRecord.expires_at).getTime();
    if (expiresAt - Date.now() < 120 * 1000) {
      const newToken = await refreshGoogleDriveToken(user.id);
      if (!newToken) {
        return NextResponse.json({ error: 'Failed to refresh Google Drive token' }, { status: 401 });
      }
      accessToken = newToken;
    }

    const body = await request.json();
    const { action } = body;

    if (action === 'initiate') {
      const { filename, mimeType, fileSize, category } = body;
      if (!filename || !mimeType || !fileSize) {
        return NextResponse.json({ error: 'filename, mimeType, and fileSize are required' }, { status: 400 });
      }
      const cleanMime = String(mimeType).split(';')[0].trim().toLowerCase();
      if (!ALLOWED_DRIVE_MIMES.has(cleanMime)) {
        return NextResponse.json({ error: 'Unsupported file type.' }, { status: 400 });
      }
      const numericSize = Number(fileSize);
      if (!Number.isFinite(numericSize) || numericSize <= 0 || numericSize > MAX_DRIVE_UPLOAD_BYTES) {
        return NextResponse.json({ error: 'File size must be between 1 byte and 10 MB.' }, { status: 413 });
      }
      const safeCategory = ALLOWED_DRIVE_CATEGORIES.has(String(category || 'Other')) ? String(category || 'Other') : 'Other';
      const safeFilename = String(filename).replace(/[\/\\<>:"|?*\u0000-\u001f]/g, '_').slice(0, 180) || 'upload';

      const subfolders = driveRecord.subfolders || {};
      const targetFolderId = subfolders[safeCategory] || driveRecord.root_folder_id;

      const metadata = {
        name: safeFilename,
        mimeType: cleanMime,
        parents: [targetFolderId],
      };

      const initRes = await fetch(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,webViewLink,webContentLink,size',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Type': cleanMime,
            'X-Upload-Content-Length': String(Math.floor(numericSize)),
          },
          body: JSON.stringify(metadata),
        }
      );

      if (!initRes.ok) {
        console.error('[/api/drive/upload/resumable] Init failed:', await initRes.text());
        return NextResponse.json({ error: 'Failed to initiate Google Drive upload.' }, { status: 502 });
      }

      const uploadUri = initRes.headers.get('Location');
      if (!uploadUri) {
        return NextResponse.json({ error: 'Google Drive did not return resumable URI' }, { status: 502 });
      }

      return NextResponse.json({ uploadUri, folderId: targetFolderId });

    } else if (action === 'complete') {
      // Single-shot upload using resumable URI
      const { uploadUri, fileData, mimeType: uploadMimeType, filename, category } = body;

      if (!uploadUri || !fileData || typeof fileData !== 'string') {
        return NextResponse.json({ error: 'uploadUri and fileData (base64) are required' }, { status: 400 });
      }
      if (fileData.length > Math.ceil((MAX_DRIVE_UPLOAD_BYTES * 4) / 3) + 64) {
        return NextResponse.json({ error: 'File payload exceeds 10 MB limit.' }, { status: 413 });
      }

      const cleanMime = String(uploadMimeType || '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED_DRIVE_MIMES.has(cleanMime)) {
        return NextResponse.json({ error: 'Unsupported file MIME type.' }, { status: 400 });
      }
      const safeCategory = ALLOWED_DRIVE_CATEGORIES.has(String(category || 'Other')) ? String(category || 'Other') : 'Other';

      let parsedUploadUrl: URL;
      try {
        parsedUploadUrl = new URL(uploadUri);
      } catch {
        return NextResponse.json({ error: 'Invalid upload URI' }, { status: 400 });
      }
      if (
        parsedUploadUrl.protocol !== 'https:' ||
        (parsedUploadUrl.hostname !== 'www.googleapis.com' && parsedUploadUrl.hostname !== 'upload.googleapis.com')
      ) {
        return NextResponse.json({ error: 'Forbidden upload URI host' }, { status: 403 });
      }

      const buffer = Buffer.from(fileData, 'base64');
      if (buffer.length === 0 || buffer.length > MAX_DRIVE_UPLOAD_BYTES) {
        return NextResponse.json({ error: 'Decoded file size exceeds 10 MB limit.' }, { status: 413 });
      }
      if (!matchesMagicBytes(buffer, cleanMime)) {
        return NextResponse.json({ error: 'File content does not match declared file type.' }, { status: 400 });
      }

      const uploadRes = await fetch(uploadUri, {
        method: 'PUT',
        headers: {
          'Content-Length': String(buffer.length),
          'Content-Type': cleanMime,
        },
        body: buffer,
      });

      if (!uploadRes.ok) {
        console.error('[/api/drive/upload/resumable] Upload failed:', await uploadRes.text());
        return NextResponse.json({ error: 'Upload to Google Drive failed.' }, { status: 502 });
      }

      const fileResult = await uploadRes.json();
      const safeFilename = String(filename || fileResult.name || 'upload')
        .replace(/[\/\\<>:"|?*\u0000-\u001f]/g, '_')
        .slice(0, 180);

      // Save file metadata in Supabase
      const subfolders = driveRecord.subfolders || {};
      const targetFolderId = subfolders[safeCategory] || driveRecord.root_folder_id;

      await adminSb.from('user_drive_files').insert({
        user_id: user.id,
        google_drive_file_id: fileResult.id,
        google_drive_folder_id: targetFolderId,
        filename: safeFilename,
        mime_type: cleanMime,
        file_size: buffer.length,
        category: safeCategory,
        web_view_link: fileResult.webViewLink || `https://drive.google.com/file/d/${fileResult.id}/view`,
        web_content_link: fileResult.webContentLink,
      });

      return NextResponse.json({
        fileId: fileResult.id,
        webViewLink: fileResult.webViewLink || `https://drive.google.com/file/d/${fileResult.id}/view`,
        webContentLink: fileResult.webContentLink,
      });

    } else {
      return NextResponse.json({ error: 'Invalid action. Use "initiate" or "complete".' }, { status: 400 });
    }
  } catch (err: any) {
    console.error('[/api/drive/upload/resumable] Error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
