import { createAdminClient, createClient } from '@/lib/supabase/server';
import { ShieldAlert, Calendar, BadgeCheck } from 'lucide-react';
import Link from 'next/link';
import {
  hydrateBattleBranding,
  normalizeCertificateImageHref,
  resolveBattleSignatoryDefaults,
} from '@/features/code-arena/lib/battleBranding';
import { classifyBattleCertificateTier } from '@/features/code-arena/lib/certificateEligibility';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface VerifyProps {
  params: Promise<{
    id: string;
  }>;
}

export default async function VerifyCertificatePage({ params }: VerifyProps) {
  const { id } = await params;
  const supabase = await createClient();

  let cert: any = null;

  // Prefer Migration 157 SECURITY DEFINER RPC (safe when direct SELECT RLS on certificates is restricted)
  const rpcRes = await supabase.rpc('verify_certificate_by_code', { p_identifier: id });
  if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data[0]) {
    const row = rpcRes.data[0];
    cert = {
      id: row.id,
      user_id: row.user_id,
      certificate_code: row.certificate_code,
      issued_at: row.issued_at,
      course_id: row.course_id,
      battle_id: row.battle_id,
      sheet_id: row.sheet_id,
      course_rank: row.course_rank,
      xp_earned: row.total_xp_earned,
      certificate_type: row.certificate_type,
      achievement_tier: row.achievement_tier,
      is_winner: row.is_winner,
      organizer_logo: row.battle_organizer_logo,
      signature_name: row.battle_instructor_name,
      signature_designation: row.battle_instructor_designation,
      signature_image_url: row.battle_signature_url,
      company_name: row.battle_organizer,
      profiles: { name: row.recipient_name },
      courses: row.course_title ? { title: row.course_title } : null,
      coding_sheets: row.sheet_title ? { title: row.sheet_title } : null,
      coding_battles: row.battle_title
        ? {
            id: row.battle_id,
            title: row.battle_title,
            status: row.battle_status,
            organizer_name: row.battle_organizer,
            organizer_logo: row.battle_organizer_logo,
            instructor_name: row.battle_instructor_name,
            instructor_designation: row.battle_instructor_designation,
            signature_url: row.battle_signature_url,
          }
        : null,
    };
  } else {
    // Fallback query when Migration 157 RPC is absent
    const adminClient = await createAdminClient().catch(() => null);
    const readClient = adminClient || supabase;
    let certQuery = readClient
      .from('certificates')
      .select(`
        *,
        profiles(name),
        courses(title),
        coding_sheets(title),
        coding_battles(*)
      `);

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
    certQuery = isUuid ? certQuery.eq('id', id) : certQuery.eq('certificate_code', id);
    const { data: fetched } = await certQuery.maybeSingle();
    cert = fetched || null;
  }

  const battleObj = cert?.coding_battles ? hydrateBattleBranding(cert.coding_battles as any) : null;
  const isUnfinalizedBattle = Boolean(cert?.battle_id && battleObj && battleObj.status !== 'COMPLETED');

  if (!cert || isUnfinalizedBattle) {
    return (
      <main style={{
        minHeight: '100vh',
        background: 'radial-gradient(circle at center, #0f172a 0%, #020617 100%)',
        display: 'grid',
        placeItems: 'center',
        padding: '24px',
        fontFamily: 'system-ui, sans-serif',
        color: '#f8fafc'
      }}>
        <div style={{
          maxWidth: '480px',
          width: '100%',
          background: 'rgba(30, 41, 59, 0.4)',
          border: '1px solid rgba(239, 68, 68, 0.2)',
          borderRadius: '16px',
          padding: '40px 24px',
          textAlign: 'center',
          backdropFilter: 'blur(12px)',
          boxShadow: '0 20px 40px rgba(0,0,0,0.4)'
        }}>
          <ShieldAlert size={64} style={{ color: '#f87171', marginBottom: '16px' }} />
          <h1 style={{ fontSize: '24px', fontWeight: 800, margin: '0 0 12px 0', color: '#f87171' }}>Invalid Certificate</h1>
          <p style={{ fontSize: '14px', color: '#94a3b8', margin: '0 0 24px 0', lineHeight: 1.6 }}>
            The certificate ID you are trying to verify is invalid, has been revoked, or does not exist in the database.
          </p>
          <Link href="/" style={{
            display: 'inline-block',
            background: 'rgba(255,255,255,0.05)',
            border: '1px solid rgba(255,255,255,0.1)',
            padding: '10px 24px',
            borderRadius: '8px',
            color: '#ffffff',
            textDecoration: 'none',
            fontSize: '14px',
            fontWeight: 600,
            transition: 'background 0.2s'
          }}>
            Return to Home
          </Link>
        </div>
      </main>
    );
  }

  const issueDate = new Date(cert.issued_at).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });

  const isBattle = Boolean(cert.coding_battles);
  const isSheet = Boolean(cert.coding_sheets && !isBattle);
  const resourceTitle = isBattle
    ? (cert.coding_battles as any)?.title
    : isSheet
      ? (cert.coding_sheets as any)?.title
      : (cert.courses as any)?.title || 'Debuggerzz Credential';
  const defaults = battleObj ? resolveBattleSignatoryDefaults(battleObj, null) : null;
  const instructorName = cert.signature_name || defaults?.instructorName || 'Aditya Kumar Sah';
  const instructorDesignation = cert.signature_designation || defaults?.instructorDesignation || 'The Developer & The Coder';
  const instructorSig = normalizeCertificateImageHref(
    cert.signature_image_url || cert.instructor_signature || defaults?.instructorSignature
  );
  const logoPath = normalizeCertificateImageHref(cert.organizer_logo || defaults?.organizerLogo);
  const rankVal = typeof cert.course_rank === 'number' && cert.course_rank > 0 ? cert.course_rank : null;
  const tierInfo = classifyBattleCertificateTier(rankVal);
  const isWinnerCert = Boolean(cert.is_winner ?? tierInfo.isWinner);

  return (
    <main style={{
      minHeight: '100vh',
      background: 'radial-gradient(circle at center, #0b0f19 0%, #020617 100%)',
      display: 'grid',
      placeItems: 'center',
      padding: '32px 16px',
      fontFamily: 'system-ui, sans-serif',
      color: '#f8fafc'
    }}>
      <div style={{
        maxWidth: '560px',
        width: '100%',
        background: 'rgba(15, 23, 42, 0.6)',
        border: '1px solid rgba(6, 182, 212, 0.3)',
        borderRadius: '20px',
        padding: '40px 32px',
        backdropFilter: 'blur(16px)',
        boxShadow: '0 0 40px rgba(6, 182, 212, 0.15)',
        position: 'relative',
        overflow: 'hidden'
      }}>
        {/* Glow Effects */}
        <div style={{
          position: 'absolute', top: '-10%', left: '-10%',
          width: '200px', height: '200px',
          background: 'rgba(6, 182, 212, 0.2)',
          borderRadius: '50%', filter: 'blur(60px)'
        }} />
        <div style={{
          position: 'absolute', bottom: '-10%', right: '-10%',
          width: '200px', height: '200px',
          background: 'rgba(168, 85, 247, 0.15)',
          borderRadius: '50%', filter: 'blur(60px)'
        }} />

        {/* Top Logos: Permanent Debuggerzz Logo on Left, Partner/Other Logo on Right */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          marginBottom: '20px',
          flexWrap: 'wrap',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <img
              src="/images/debuggerzz-logo.png"
              alt="Debuggerzz Official Logo"
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '50%',
                background: '#ffffff',
                padding: '2px',
                border: '2px solid rgba(251, 191, 36, 0.65)',
                objectFit: 'contain',
              }}
            />
            <div>
              <div style={{ fontSize: '12px', fontWeight: 900, letterSpacing: '0.1em', color: '#ffffff' }}>DEBUGGERZZ</div>
              <div style={{ fontSize: '10px', color: '#38bdf8', fontWeight: 700 }}>OFFICIAL CREDENTIAL</div>
            </div>
          </div>

          {logoPath && (
            <div style={{
              background: 'rgba(255, 255, 255, 0.95)',
              padding: '6px 12px',
              borderRadius: '10px',
              border: '1px solid rgba(251, 191, 36, 0.45)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <img src={logoPath} alt="Organizing Partner Logo" style={{ maxHeight: '38px', maxWidth: '120px', objectFit: 'contain' }} />
            </div>
          )}
        </div>

        {/* Verification Status Header */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginBottom: '32px' }}>
          <div style={{
            background: 'rgba(34, 197, 94, 0.1)',
            border: '2px solid #22c55e',
            color: '#22c55e',
            width: '64px', height: '64px',
            borderRadius: '50%',
            display: 'grid', placeItems: 'center',
            marginBottom: '16px',
            boxShadow: '0 0 20px rgba(34, 197, 94, 0.2)'
          }}>
            <BadgeCheck size={38} />
          </div>
          <div style={{
            fontSize: '11px', fontWeight: 800, color: '#22c55e',
            textTransform: 'uppercase', letterSpacing: '2px', marginBottom: '6px'
          }}>
            Official Verification Successful
          </div>
          <h1 style={{ fontSize: '26px', fontWeight: 800, margin: 0, color: '#ffffff' }}>Verified Certificate</h1>
          <div style={{ fontSize: '12px', color: '#38bdf8', marginTop: '4px', fontWeight: 600 }}>DEBUGGERZZ PLATFORM</div>
        </div>

        {/* Certificate Details */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', background: 'rgba(0,0,0,0.25)', padding: '24px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.06)', marginBottom: '32px' }}>
          <div>
            <div style={{ fontSize: '11px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>Recipient Name</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#ffffff' }}>{(cert.profiles as any)?.name || 'Participant'}</div>
          </div>

          <div>
            <div style={{ fontSize: '11px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>Credential Title</div>
            <div style={{ fontSize: '16px', fontWeight: 700, color: '#38bdf8', textShadow: '0 0 10px rgba(6, 182, 212, 0.2)' }}>{resourceTitle}</div>
            <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
              Credential Type:{' '}
              {isBattle
                ? isWinnerCert
                  ? 'Coding Battle Winner Certificate'
                  : 'Coding Battle Participation Certificate'
                : isSheet
                  ? 'Coding Sheet Completion Certificate'
                  : 'Course Completion Certificate'}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 120px' }}>
              <div style={{ fontSize: '11px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>Issue Date</div>
              <div style={{ fontSize: '14px', fontWeight: 600, color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Calendar size={14} style={{ color: '#a855f7' }} /> {issueDate}
              </div>
            </div>

            <div style={{ flex: '1 1 120px' }}>
              <div style={{ fontSize: '11px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>Certificate ID</div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#fbbf24', fontFamily: 'monospace' }}>
                {cert.certificate_code || cert.id.substring(0, 18).toUpperCase()}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '16px', marginTop: '4px' }}>
            <div style={{ flex: '1 1 100px' }}>
              <div style={{ fontSize: '10px', color: '#64748b', textTransform: 'uppercase' }}>Score / Points</div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#e2e8f0' }}>{cert.xp_earned || 0} PTS</div>
            </div>
            <div style={{ flex: '1 1 100px' }}>
              <div style={{ fontSize: '10px', color: '#64748b', textTransform: 'uppercase' }}>Rank &amp; Badge</div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: rankVal === 1 ? '#fbbf24' : rankVal === 2 ? '#cbd5e1' : rankVal === 3 ? '#f97316' : '#38bdf8' }}>
                {rankVal === 1
                  ? '🥇 Rank #1 (Winner)'
                  : rankVal === 2
                    ? '🥈 Rank #2 (Winner)'
                    : rankVal === 3
                      ? '🥉 Rank #3 (Winner)'
                      : rankVal
                        ? `#${rankVal} (Participant)`
                        : 'Verified'}
              </div>
            </div>
            <div style={{ flex: '1 1 100px' }}>
              <div style={{ fontSize: '10px', color: '#64748b', textTransform: 'uppercase' }}>Status</div>
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#22c55e' }}>VALID / ACTIVE</div>
            </div>
          </div>

          {/* Instructor Signature info */}
          <div style={{ borderTop: '1px dashed rgba(255,255,255,0.1)', paddingTop: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <div style={{ fontSize: '10px', color: '#64748b', textTransform: 'uppercase', letterSpacing: '1px' }}>Authorized Instructor</div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#ffffff' }}>{instructorName}</div>
              <div style={{ fontSize: '11px', color: '#94a3b8' }}>{instructorDesignation}</div>
            </div>
            {instructorSig && (
              <img src={instructorSig} alt="Instructor Signature" style={{ maxHeight: '40px', objectFit: 'contain', background: 'rgba(255,255,255,0.05)', padding: '4px 8px', borderRadius: '6px' }} />
            )}
          </div>
        </div>

        {/* Footer info */}
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '8px' }}>
            Issued by <strong style={{ color: '#94a3b8' }}>{cert.company_name || 'Debuggerzz'}</strong>
          </div>
          <Link href="/" style={{
            fontSize: '13px', color: 'var(--neon-cyan)', textDecoration: 'none', fontWeight: 600,
            transition: 'color 0.2s'
          }}>
            ← Return to BCE Platform
          </Link>
        </div>
      </div>
    </main>
  );
}
