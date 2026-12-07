import { NextResponse } from 'next/server';
import {
  getCodeArenaActor,
  getOptionalAdminClient,
  isExplicitBattleHostOrAdmin,
  shouldRetryWithAdminClient,
} from '@/features/code-arena/server';
import { encodeBattleBrandingDescription, extractBattleBrandingMetadata } from '@/features/code-arena/lib/battleBranding';
import { executeWithMissingColumnFallback } from '@/features/code-arena/lib/schemaFallback';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { supabase, user } = await getCodeArenaActor();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const adminClient = await getOptionalAdminClient();
    const readClient = adminClient || supabase;

    // 1. Fetch certificate
    const { data: cert, error: certError } = await readClient
      .from('certificates')
      .select('*, courses(created_by), coding_battles(id, created_by, description, organizer_name, organizer_logo), coding_sheets(created_by)')
      .eq('id', id)
      .maybeSingle();

    if (certError || !cert) {
      return NextResponse.json({ error: 'Certificate not found' }, { status: 404 });
    }

    // 2. Strict authorization: entity creator, explicit battle admin, or platform system admin
    const isEntityCreator =
      (cert.courses && cert.courses.created_by === user.id) ||
      (cert.coding_battles && (cert.coding_battles as any).created_by === user.id) ||
      (cert.coding_sheets && (cert.coding_sheets as any).created_by === user.id);

    const isBattleAdmin = cert.coding_battles
      ? await isExplicitBattleHostOrAdmin({
          client: readClient,
          battle: cert.coding_battles as any,
          userId: user.id,
        })
      : false;

    const { data: profile } = await readClient
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .maybeSingle();

    const roleLower = (profile?.role || '').toLowerCase();
    const isSystemAdmin = ['admin', 'super_admin', 'superadmin', 'developer'].includes(roleLower);

    if (!isEntityCreator && !isBattleAdmin && !isSystemAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // 3. Update signature & branding fields
    const body = await request.json();
    const { signatureType, signatureName, signatureDesignation, signatureImageUrl, organizerName, organizerLogo } = body;

    const updates: any = {};
    if (signatureType !== undefined) updates.signature_type = signatureType;
    if (signatureName !== undefined) updates.signature_name = signatureName.trim() || 'Aditya Kumar Sah';
    if (signatureDesignation !== undefined) updates.signature_designation = signatureDesignation.trim() || 'Battle Organizer';
    if (organizerName !== undefined) updates.company_name = organizerName.trim() || 'Debuggerzz Code Arena';
    if (organizerLogo !== undefined) updates.organizer_logo = organizerLogo || null;

    if (signatureImageUrl !== undefined) {
      updates.signature_image_url = signatureImageUrl || null;
      updates.instructor_signature = signatureImageUrl || null;
    }

    const { result: certUpdateRes } = await executeWithMissingColumnFallback({
      payload: updates,
      optionalColumns: ['instructor_signature', 'organizer_logo'],
      run: async (payload) => {
        const writeClient = adminClient || supabase;
        const primary = await writeClient
          .from('certificates')
          .update(payload)
          .eq('id', id)
          .select()
          .maybeSingle();
        if (
          primary.error &&
          adminClient &&
          writeClient !== adminClient &&
          shouldRetryWithAdminClient(primary.error)
        ) {
          return await adminClient
            .from('certificates')
            .update(payload)
            .eq('id', id)
            .select()
            .maybeSingle();
        }
        return primary;
      },
    });

    const { data: updatedCert, error: updateError } = certUpdateRes;
    if (updateError) {
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }

    // Sync organizer & signature branding back to the battle too when present
    if (cert.battle_id && (organizerName !== undefined || organizerLogo !== undefined || signatureName !== undefined || signatureDesignation !== undefined || signatureImageUrl !== undefined)) {
      const existingBattle = cert.coding_battles as any;
      const existingMeta = extractBattleBrandingMetadata(existingBattle?.description);
      const battlePayload: Record<string, any> = {};
      if (organizerName !== undefined) battlePayload.organizer_name = organizerName.trim() || null;
      if (organizerLogo !== undefined) battlePayload.organizer_logo = organizerLogo || null;
      if (signatureName !== undefined) battlePayload.instructor_name = signatureName.trim() || null;
      if (signatureDesignation !== undefined) battlePayload.instructor_designation = signatureDesignation.trim() || null;
      if (signatureImageUrl !== undefined) battlePayload.instructor_signature = signatureImageUrl || null;

      const { strippedColumns } = await executeWithMissingColumnFallback({
        payload: battlePayload,
        optionalColumns: ['instructor_name', 'instructor_designation', 'instructor_signature'],
        run: async (payload) => {
          if (Object.keys(payload).length === 0) return { error: null };
          return await (adminClient || supabase).from('coding_battles').update(payload).eq('id', cert.battle_id);
        },
      });

      if (strippedColumns.length > 0 || Object.keys(existingMeta).length > 0) {
        const mergedMeta = {
          ...existingMeta,
          ...battlePayload,
        };
        const encodedDesc = encodeBattleBrandingDescription(
          existingBattle?.description,
          mergedMeta,
          ['instructor_name', 'instructor_designation', 'instructor_signature', 'organizer_name', 'organizer_logo']
        );
        await (adminClient || supabase)
          .from('coding_battles')
          .update({ description: encodedDesc })
          .eq('id', cert.battle_id);
      }
    }

    return NextResponse.json({ success: true, data: updatedCert });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal error' }, { status: 500 });
  }
}
