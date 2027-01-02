import { z } from 'zod';
import { withApiHandler } from '@/lib/api/api-utils';
import { parseBody } from '@/lib/api/validation';
import { createAdminClient } from '@/lib/supabase/server';
import crypto from 'crypto';

const createShareSchema = z.object({
  resourceType: z.string().min(1, 'resourceType is required').max(50),
  resourceId: z.string().min(1, 'resourceId is required').max(200),
});

export const POST = withApiHandler(
  { auth: 'required', rateLimit: 'sensitive' },
  async (request, ctx) => {
    const body = await parseBody(request, createShareSchema);
    const normalizedType = body.resourceType.trim().toLowerCase();
    if (normalizedType !== 'certificate') {
      return ctx.error('Unsupported share resource type', 'VALIDATION_ERROR', 400);
    }

    // Enforce ownership before generating a share token for protected credentials
    {
      const adminClient = await createAdminClient().catch(() => null);
      const db = adminClient || ctx.supabase;
      const { data: cert } = await db
        .from('certificates')
        .select('id, user_id, battle_id, coding_battles(status, created_by)')
        .eq('id', body.resourceId)
        .maybeSingle();

      if (!cert) {
        return ctx.error('Certificate not found', 'NOT_FOUND', 404);
      }

      const battleMeta = Array.isArray((cert as any).coding_battles)
        ? (cert as any).coding_battles[0]
        : (cert as any).coding_battles;

      const isOwner = cert.user_id === ctx.user!.id;
      const isCreator = battleMeta?.created_by === ctx.user!.id;
      if (!isOwner && !isCreator) {
        return ctx.error('You are not authorized to share this certificate', 'FORBIDDEN', 403);
      }
      if (cert.battle_id && battleMeta && battleMeta.status !== 'COMPLETED') {
        return ctx.error('Battle certificates cannot be shared until the battle is completed', 'FORBIDDEN', 403);
      }
    }

    const token = crypto.randomBytes(16).toString('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    const { error } = await ctx.supabase
      .from('public_share_tokens')
      .insert({
        token,
        resource_type: body.resourceType,
        resource_id: body.resourceId,
        created_by: ctx.user!.id,
        expires_at: expiresAt,
      });

    if (error) {
      console.error('Failed to create share token:', error);
      return ctx.error('Database error creating share token', 'DATABASE_ERROR', 500);
    }

    return ctx.success(
      {
        shareUrl: `/share/${token}`,
        expiresAt,
      },
      undefined,
      201
    );
  }
);
