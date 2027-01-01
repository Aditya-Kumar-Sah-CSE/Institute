import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { loadGitHubAppConfig } from '@/lib/github/config';
import { createSupabaseGitHubStore } from '@/lib/github/store';
import {
  MAX_WEBHOOK_BODY_BYTES,
  executeWebhookEvent,
  toGitHubErrorResponseBody,
} from '@/lib/github/service';

export const dynamic = 'force-dynamic';

/**
 * Public at middleware layer ONLY; strictly authenticated via X-Hub-Signature-256 HMAC-SHA256.
 * Processes installation, installation_repositories, repository, and push events idempotently.
 */
export async function POST(request: Request) {
  const ip =
    request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip')?.trim() ||
    'unknown';
  const rl = checkRateLimit(`github:webhook:${ip}`, 120, 60_000);
  if (!rl.success) {
    return NextResponse.json(
      { success: false, error: 'Too many webhook requests.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds ?? 60) } }
    );
  }

  const declaredLen = Number.parseInt(request.headers.get('content-length') || '0', 10);
  if (Number.isFinite(declaredLen) && declaredLen > MAX_WEBHOOK_BODY_BYTES) {
    return NextResponse.json({ success: false, error: 'Webhook payload too large.' }, { status: 413 });
  }

  let rawBody: Buffer;
  try {
    rawBody = Buffer.from(await request.arrayBuffer());
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to read request body.' }, { status: 400 });
  }

  try {
    const config = loadGitHubAppConfig({ requireWebhookSecret: true });
    const adminClient = await createAdminClient();
    const store = createSupabaseGitHubStore(adminClient);

    const result = await executeWebhookEvent(
      { config, store },
      {
        rawBody,
        signatureHeader: request.headers.get('x-hub-signature-256'),
        eventHeader: request.headers.get('x-github-event'),
        deliveryHeader: request.headers.get('x-github-delivery'),
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    const mapped = toGitHubErrorResponseBody(err);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
}

