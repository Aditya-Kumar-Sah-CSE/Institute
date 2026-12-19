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
        background: 'var(--background)',
        display: 'grid',
        placeItems: 'center',
        padding: '24px',
        fontFamily: 'system-ui, sans-serif',
        color: 'var(--foreground)'
      }}>
        <div style={{
          maxWidth: '480px',
          width: '100%',
          background: 'var(--card)',
          border: '1px solid rgba(239, 68, 68, 0.25)',
          borderRadius: '16px',
          padding: '40px 24px',
          textAlign: 'center',
          boxShadow: 'var(--shadow-lg)'
        }}>
          <ShieldAlert size={64} style={{ color: '#ef4444', marginBottom: '16px' }} />
          <h1 style={{ fontSize: '24px', fontWeight: 800, margin: '0 0 12px 0', color: '#ef4444' }}>Invalid Certificate</h1>
          <p style={{ fontSize: '14px', color: 'var(--muted-foreground)', margin: '0 0 24px 0', lineHeight: 1.6 }}>
            The certificate ID you are trying to verify is invalid, has been revoked, or does not exist in the database.
          </p>
          <Link href="/" style={{
            display: 'inline-block',
            background: 'var(--primary)',
            border: 'none',
            padding: '10px 24px',
            borderRadius: '8px',
            color: 'var(--primary-foreground)',
            textDecoration: 'none',
            fontSize: '14px',
            fontWeight: 700,
            transition: 'opacity 0.2s'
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
      background: 'var(--background)',
      display: 'grid',
      placeItems: 'center',
      padding: '32px 16px',
      fontFamily: 'system-ui, sans-serif',
      color: 'var(--foreground)'
    }}>
      <div style={{
        maxWidth: '560px',
        width: '100%',
        background: 'var(--card)',
        border: '1px solid var(--border)',
        borderRadius: '20px',
        padding: '40px 32px',
        boxShadow: 'var(--shadow-lg)',
        position: 'relative',
        overflow: 'hidden',
        color: 'var(--foreground)'
      }}>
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
              <div style={{ fontSize: '12px', fontWeight: 900, letterSpacing: '0.1em', color: 'var(--foreground)' }}>DEBUGGERZZ</div>
              <div style={{ fontSize: '10px', color: 'var(--primary)', fontWeight: 700 }}>OFFICIAL CREDENTIAL</div>
            </div>
          </div>

          {logoPath && (
            <div style={{
              background: '#ffffff',
              padding: '6px 12px',
              borderRadius: '10px',
              border: '1px solid var(--border)',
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
            background: 'var(--subtle-green)',
            border: '2px solid var(--primary)',
            color: 'var(--primary)',
            width: '64px', height: '64px',
            borderRadius: '50%',
            display: 'grid', placeItems: 'center',
            marginBottom: '16px',
          }}>
            <BadgeCheck size={38} />
          </div>
          <div style={{
            fontSize: '11px', fontWeight: 800, color: 'var(--primary)',
            textTransform: 'uppercase', letterSpacing: '2px', marginBottom: '6px'
          }}>
            Official Verification Successful
          </div>
          <h1 style={{ fontSize: '26px', fontWeight: 800, margin: 0, color: 'var(--foreground)' }}>Verified Certificate</h1>
          <div style={{ fontSize: '12px', color: 'var(--primary)', marginTop: '4px', fontWeight: 600 }}>DEBUGGERZZ PLATFORM</div>
        </div>

        {/* Certificate Details */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', background: 'var(--secondary)', padding: '24px', borderRadius: '12px', border: '1px solid var(--border)', marginBottom: '32px' }}>
          <div>
            <div style={{ fontSize: '11px', color: 'var(--muted-foreground)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>Recipient Name</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--foreground)' }}>{(cert.profiles as any)?.name || 'Participant'}</div>
          </div>

          <div>
            <div style={{ fontSize: '11px', color: 'var(--muted-foreground)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>Credential Title</div>
            <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--primary)' }}>{resourceTitle}</div>
            <div style={{ fontSize: '11px', color: 'var(--muted-foreground)', marginTop: '2px' }}>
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
              <div style={{ fontSize: '11px', color: 'var(--muted-foreground)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>Issue Date</div>
              <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--foreground)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Calendar size={14} style={{ color: 'var(--primary)' }} /> {issueDate}
              </div>
            </div>

            <div style={{ flex: '1 1 120px' }}>
              <div style={{ fontSize: '11px', color: 'var(--muted-foreground)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>Certificate ID</div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#d97706', fontFamily: 'monospace' }}>
                {cert.certificate_code || cert.id.substring(0, 18).toUpperCase()}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: '16px', marginTop: '4px' }}>
            <div style={{ flex: '1 1 100px' }}>
              <div style={{ fontSize: '10px', color: 'var(--muted-foreground)', textTransform: 'uppercase' }}>Score / Points</div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--foreground)' }}>{cert.xp_earned || 0} PTS</div>
            </div>
            <div style={{ flex: '1 1 100px' }}>
              <div style={{ fontSize: '10px', color: 'var(--muted-foreground)', textTransform: 'uppercase' }}>Rank &amp; Badge</div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: rankVal === 1 ? '#d97706' : rankVal === 2 ? 'var(--muted-foreground)' : rankVal === 3 ? '#b45309' : 'var(--primary)' }}>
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
            ← Return to Debuggerzz Platform
          </Link>
        </div>
      </div>
    </main>
  );
}
