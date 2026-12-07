'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { Trophy, Target, Award, CheckCircle2, BarChart2, ArrowLeft, X, Download, Share2, Shield, Settings, ChevronDown, FileImage, FileCode, Image as ImageIcon, PartyPopper } from 'lucide-react';
import Link from 'next/link';
import { downloadSvgAsImage, downloadSvgAsVector } from '@/lib/utils/certificateExporter';
import PremiumCertificateSvg from './PremiumCertificateSvg';
import LeaderboardCelebration from '@/components/shared/LeaderboardCelebration';
import { hydrateBattleBranding, normalizeCertificateImageHref, resolveBattleSignatoryDefaults } from '../lib/battleBranding';

interface BattleEndScreenProps {
  battle: any;
  currentUser?: any;
  userStats: {
    rank: number | string;
    score: number;
    solvedCount: number;
    totalProblems: number;
    accuracy: number;
  };
  onViewLeaderboard: () => void;
  onViewAnalytics: () => void;
  onClose?: () => void;
}

export default function BattleEndScreen({
  battle,
  currentUser,
  userStats,
  onViewLeaderboard,
  onViewAnalytics,
  onClose,
}: BattleEndScreenProps) {
  const router = useRouter();
  const [claiming, setClaiming] = useState(false);
  const [issuedCert, setIssuedCert] = useState<any | null>(null);
  const [certError, setCertError] = useState<string | null>(null);
  const [checkingCert, setCheckingCert] = useState(true);
  const [showDownloadDropdown, setShowDownloadDropdown] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const hydratedBattle = hydrateBattleBranding(battle || {});
  const signatoryDefaults = resolveBattleSignatoryDefaults(hydratedBattle, hydratedBattle?.profiles || null);

  const ensureIssuedCertificate = async (): Promise<any | null> => {
    if (issuedCert?.certificate_code) return issuedCert;
    setCheckingCert(true);
    try {
      const res = await fetch(`/api/coding/battles/${battle.id}/certificate`, { method: 'POST' });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setIssuedCert(json.data);
        setCertError(null);
        return json.data;
      }
      setCertError(json.error || 'Certificate is restricted to eligible participants after battle completion.');
    } catch (e: any) {
      setCertError(e?.message || 'Failed to verify certificate eligibility.');
    } finally {
      setCheckingCert(false);
    }
    return null;
  };

  useEffect(() => {
    if (battle?.id) {
      void ensureIssuedCertificate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battle?.id]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowDownloadDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, []);

  const handleOpenCertificate = async () => {
    setClaiming(true);
    try {
      const certData = await ensureIssuedCertificate();
      if (certData?.id) {
        router.push(`/certificates/${certData.id}`);
      }
    } catch (e) {
      console.error('Failed to load certificate:', e);
    } finally {
      setClaiming(false);
    }
  };
  const userName =
    issuedCert?.profiles?.name ||
    currentUser?.name ||
    currentUser?.user_metadata?.name ||
    'Debuggerzz Member';
  const organizerName = issuedCert?.company_name || signatoryDefaults.organizerName || 'DEBUGGERZZ CODE ARENA';
  const organizerLogo = issuedCert?.organizer_logo || signatoryDefaults.organizerLogo || null;
  const safeOrganizerLogoPreview = normalizeCertificateImageHref(organizerLogo);
  const resolvedInstructorName = issuedCert?.signature_name || signatoryDefaults.instructorName;
  const resolvedInstructorDesignation =
    issuedCert?.signature_designation || signatoryDefaults.instructorDesignation;
  const resolvedInstructorSignature =
    issuedCert?.signature_image_url ||
    issuedCert?.instructor_signature ||
    signatoryDefaults.instructorSignature ||
    null;

  const [celebrateTick, setCelebrateTick] = useState(1);
  const [siteOrigin, setSiteOrigin] = useState('https://debuggerzz.in');

  const certCode =
    issuedCert?.certificate_code ||
    `CB-${new Date().getFullYear()}-${userStats.score}-${battle.id.substring(0, 6).toUpperCase()}`;
  const currentDateStr = new Date(issuedCert?.issued_at || Date.now()).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const effectiveScore = issuedCert?.xp_earned ?? userStats.score ?? 0;
  const effectiveRank = issuedCert?.course_rank ?? userStats.rank;

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      setSiteOrigin(window.location.origin);
    }
  }, []);

  const downloadSVG = async () => {
    const cert = await ensureIssuedCertificate();
    if (!cert?.certificate_code) {
      alert(certError || 'Only eligible registered participants can download a verified certificate.');
      return;
    }
    await new Promise((r) => setTimeout(r, 60));
    const cleanTitle = (battle.title || 'Battle').replace(/\s+/g, '_');
    await downloadSvgAsVector('battle-certificate-svg', `${cleanTitle}_Official_Certificate`);
  };

  const downloadPNG = async () => {
    const cert = await ensureIssuedCertificate();
    if (!cert?.certificate_code) {
      alert(certError || 'Only eligible registered participants can download a verified certificate.');
      return;
    }
    await new Promise((r) => setTimeout(r, 60));
    const cleanTitle = (battle.title || 'Battle').replace(/\s+/g, '_');
    await downloadSvgAsImage('battle-certificate-svg', {
      filename: `${cleanTitle}_Official_SDE_Certificate`,
      format: 'png',
      width: 1800,
      height: 1200,
    });
  };

  const downloadJPG = async () => {
    const cert = await ensureIssuedCertificate();
    if (!cert?.certificate_code) {
      alert(certError || 'Only eligible registered participants can download a verified certificate.');
      return;
    }
    await new Promise((r) => setTimeout(r, 60));
    const cleanTitle = (battle.title || 'Battle').replace(/\s+/g, '_');
    await downloadSvgAsImage('battle-certificate-svg', {
      filename: `${cleanTitle}_Official_SDE_Certificate`,
      format: 'jpeg',
      width: 1800,
      height: 1200,
    });
  };

  const shareToStatus = async () => {
    const cert = await ensureIssuedCertificate();
    if (!cert?.certificate_code) {
      alert(certError || 'Certificate unavailable.');
      return;
    }
    await downloadPNG();
    const statusCaption = `🔥 Just completed "${battle.title}" SDE Battle on BCE Code Arena!\n🏆 Rank: #${userStats.rank} | 🎯 Score: ${userStats.score} PTS\n✅ Solved: ${userStats.solvedCount}/${userStats.totalProblems} Problems (${userStats.accuracy}% Accuracy)\n\n#Coding #BCECodeArena #Programmer #SDE`;
    
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${battle.title} SDE Battle Achievement`,
          text: statusCaption,
          url: window.location.origin + '/code-arena',
        });
      } catch (err) {
        copyToClipboard(statusCaption);
      }
    } else {
      copyToClipboard(statusCaption);
    }
  };

  const shareAchievement = async () => {
    const shareText = `🏆 I completed the BCE Coding Battle "${battle.title}"! \n\n🎯 Score: ${userStats.score} PTS\n🥇 Rank: #${userStats.rank}\n✅ Solved: ${userStats.solvedCount}/${userStats.totalProblems} Problems\n⏱️ Accuracy: ${userStats.accuracy}%\n\nJoin the BCE code arena and level up your coding skills! 🚀`;
    
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'BCE Code Arena Achievement',
          text: shareText,
          url: window.location.origin + '/code-arena',
        });
      } catch (err) {
        copyToClipboard(shareText);
      }
    } else {
      copyToClipboard(shareText);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    alert('Congratulations! Share details copied to clipboard. Paste it on LinkedIn, Twitter, or WhatsApp to celebrate! 🎉');
  };

  return (
    <div className="battle-complete-wrapper">
      <LeaderboardCelebration triggerKey={celebrateTick} intensity="grand" />

      <Card className="battle-complete-card" style={{ position: 'relative', maxWidth: '880px', width: '95%' }}>
        {/* Responsive Top Header Strip: Permanent Left Debuggerzz Logo, Right Partner Logo + Close */}
        <div
          style={{
            width: '100%',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
            flexWrap: 'wrap',
            marginBottom: '4px',
            zIndex: 10,
          }}
        >
          <div
            style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
            title="Debuggerzz • Official Coding Club of BCE"
          >
            <img
              src="/images/debuggerzz-logo.png"
              alt="Debuggerzz"
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '50%',
                background: '#ffffff',
                padding: '2px',
                border: '2px solid rgba(251, 191, 36, 0.75)',
                objectFit: 'contain',
                boxShadow: '0 0 14px rgba(251, 191, 36, 0.25)',
              }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {safeOrganizerLogoPreview && (
              <div
                style={{
                  background: 'rgba(255,255,255,0.95)',
                  padding: '4px 8px',
                  borderRadius: '10px',
                  border: '1.5px solid rgba(56, 189, 248, 0.5)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                title={`Organized by ${organizerName}`}
              >
                <img src={safeOrganizerLogoPreview} alt={organizerName} style={{ maxHeight: '36px', maxWidth: '100px', objectFit: 'contain' }} />
              </div>
            )}

            {onClose && (
              <button
                onClick={onClose}
                style={{
                  background: 'rgba(255,255,255,0.04)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  borderRadius: '50%',
                  transition: 'all 0.2s',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.color = 'var(--text-primary)';
                  e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.color = 'var(--text-muted)';
                  e.currentTarget.style.background = 'rgba(255,255,255,0.04)';
                }}
                title="Close"
              >
                <X size={20} />
              </button>
            )}
          </div>
        </div>
        {/* Center Rank Badge or Trophy Cup */}
        {userStats.rank === 1 ? (
          <div
            style={{
              width: '72px',
              height: '72px',
              borderRadius: '50%',
              background: 'linear-gradient(135deg, rgba(254, 240, 138, 0.25), rgba(217, 119, 6, 0.35))',
              border: '2.5px solid #fbbf24',
              color: '#fbbf24',
              display: 'grid',
              placeItems: 'center',
              boxShadow: '0 0 25px rgba(251, 191, 36, 0.45)',
            }}
            title="Rank 1 - Gold Champion"
          >
            <span style={{ fontSize: '38px', lineHeight: 1 }}>🥇</span>
          </div>
        ) : userStats.rank === 2 ? (
          <div
            style={{
              width: '72px',
              height: '72px',
              borderRadius: '50%',
              background: 'linear-gradient(135deg, rgba(241, 245, 249, 0.25), rgba(148, 163, 184, 0.35))',
              border: '2.5px solid #e2e8f0',
              color: '#e2e8f0',
              display: 'grid',
              placeItems: 'center',
              boxShadow: '0 0 25px rgba(226, 232, 240, 0.35)',
            }}
            title="Rank 2 - Silver Runner Up"
          >
            <span style={{ fontSize: '38px', lineHeight: 1 }}>🥈</span>
          </div>
        ) : userStats.rank === 3 ? (
          <div
            style={{
              width: '72px',
              height: '72px',
              borderRadius: '50%',
              background: 'linear-gradient(135deg, rgba(255, 237, 213, 0.25), rgba(249, 115, 22, 0.35))',
              border: '2.5px solid #f97316',
              color: '#f97316',
              display: 'grid',
              placeItems: 'center',
              boxShadow: '0 0 25px rgba(249, 115, 22, 0.35)',
            }}
            title="Rank 3 - Bronze Achiever"
          >
            <span style={{ fontSize: '38px', lineHeight: 1 }}>🥉</span>
          </div>
        ) : (
          <div
            style={{
              width: '72px',
              height: '72px',
              borderRadius: '50%',
              background: 'linear-gradient(135deg, rgba(6,182,212,0.2), rgba(124,58,237,0.2))',
              border: '2px solid var(--neon-cyan)',
              color: 'var(--neon-cyan)',
              display: 'grid',
              placeItems: 'center',
              boxShadow: '0 0 20px rgba(0, 240, 255, 0.2)',
            }}
            title="Battle Finisher"
          >
            <Trophy size={36} style={{ animation: 'pulse 2s infinite' }} />
          </div>
        )}

        <div style={{ textAlign: 'center', margin: '12px 0 var(--space-lg) 0' }}>
          <h1 style={{ fontSize: 'var(--text-xl)', fontWeight: 800, margin: '4px 0' }}>
            🎉 Thank You for Participating!
          </h1>
          <p style={{ color: 'var(--text-primary)', fontSize: '15px', fontWeight: 600, maxWidth: '650px', margin: '8px auto', lineHeight: 1.6 }}>
            Congratulations, <span style={{ color: 'var(--neon-gold)' }}>{userName}</span>! You performed incredibly well!
          </p>
          <p style={{ color: 'var(--text-secondary)', fontSize: '14px', maxWidth: '600px', margin: '0 auto' }}>
            You scored <span style={{ color: 'var(--neon-cyan)', fontWeight: 700 }}>{userStats.score} pts</span>, 
            secured <span style={{ color: 'var(--neon-gold)', fontWeight: 700 }}>Rank #{userStats.rank}</span>, 
            and successfully solved <span style={{ color: 'var(--neon-emerald)', fontWeight: 700 }}>{userStats.solvedCount}/{userStats.totalProblems}</span> problems!
          </p>
        </div>

        {/* Shareable Certificate Display and Controls (strictly gated on verified backend issuance) */}
        <div style={{ width: '100%', marginBottom: 'var(--space-lg)' }}>
          {!issuedCert?.certificate_code ? (
            <div
              style={{
                background: 'rgba(15, 23, 42, 0.72)',
                border: '1px solid rgba(251, 191, 36, 0.3)',
                borderRadius: 'var(--radius-lg)',
                padding: '20px',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#fbbf24', marginBottom: '6px' }}>
                {checkingCert ? 'Verifying Certificate Eligibility...' : 'Certificate Locked'}
              </div>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>
                {certError || 'Validating your participant status and final contest standings...'}
              </p>
            </div>
          ) : (
          <div style={{
            background: 'rgba(255,255,255,0.01)',
            border: '1px solid var(--glass-border)',
            borderRadius: 'var(--radius-lg)',
            padding: '12px',
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '16px',
            boxShadow: 'inset 0 0 20px rgba(0,240,255,0.03)'
          }}>
            <div style={{ fontSize: '12px', fontWeight: 800, color: issuedCert.is_winner ? '#fbbf24' : '#38bdf8' }}>
              {issuedCert.is_winner
                ? `🏆 Official Winner Certificate (Rank #${effectiveRank})`
                : '📜 Official Participation Certificate'}
            </div>
            {/* The SVG Container: Official Verified Certificate Template */}
            <div style={{ width: '100%', maxWidth: '750px', aspectRatio: '3 / 2', overflow: 'hidden', borderRadius: '12px', border: '1px solid rgba(251, 191, 36, 0.28)', boxShadow: '0 16px 40px rgba(0,0,0,0.5)' }}>
              <PremiumCertificateSvg
                svgId="battle-certificate-svg"
                recipientName={userName}
                credentialType="BATTLE"
                resourceTitle={battle.title || 'Code Arena Battle'}
                issueDateStr={currentDateStr}
                score={effectiveScore}
                rank={effectiveRank}
                certificateCode={certCode}
                verifyUrl={`${siteOrigin}/verify/certificate/${certCode}`}
                organizerName={organizerName}
                organizerLogo={organizerLogo}
                instructorName={resolvedInstructorName}
                instructorDesignation={resolvedInstructorDesignation}
                instructorSignature={resolvedInstructorSignature}
                isWinner={Boolean(issuedCert.is_winner)}
                certificateTier={issuedCert.certificate_type === 'WINNER' ? 'WINNER' : 'PARTICIPATION'}
              />
            </div>
            
            {/* Interactive Download Dropdown & Action Buttons */}
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', width: '100%', justifyContent: 'center', alignItems: 'center' }}>
              <Button
                variant="primary"
                onClick={handleOpenCertificate}
                disabled={claiming}
                style={{
                  background: 'linear-gradient(135deg, #fbbf24, #d97706)',
                  color: '#000',
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  boxShadow: '0 0 15px rgba(251, 191, 36, 0.3)'
                }}
              >
                <Award size={16} /> {claiming ? 'Loading Certificate...' : '🏆 View / Customize Signatures & Logo'}
              </Button>

              {/* 3-Option Download Dropdown Button */}
              <div ref={dropdownRef} style={{ position: 'relative', display: 'inline-block' }}>
                <Button
                  variant="secondary"
                  onClick={() => setShowDownloadDropdown(!showDownloadDropdown)}
                  style={{
                    background: 'linear-gradient(135deg, var(--neon-cyan), var(--neon-purple))',
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    color: '#fff',
                    boxShadow: '0 0 15px rgba(0, 240, 255, 0.25)',
                  }}
                >
                  <Download size={16} /> Download Certificate <ChevronDown size={14} />
                </Button>

                {showDownloadDropdown && (
                  <div
                    style={{
                      position: 'absolute',
                      bottom: 'calc(100% + 8px)',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      background: '#0b0f19',
                      border: '1px solid var(--neon-cyan)',
                      borderRadius: '12px',
                      padding: '8px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      minWidth: '230px',
                      zIndex: 1000,
                      boxShadow: '0 10px 30px rgba(0,0,0,0.9), 0 0 15px rgba(0,240,255,0.2)',
                    }}
                  >
                    <button
                      onClick={() => { setShowDownloadDropdown(false); downloadPNG(); }}
                      style={{
                        display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
                        padding: '10px 12px', borderRadius: '8px', background: 'transparent',
                        border: 'none', color: '#fff', fontSize: '13px', fontWeight: 600,
                        cursor: 'pointer', textAlign: 'left', transition: 'background 0.2s',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(0, 240, 255, 0.15)'}
                      onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                    >
                      <ImageIcon size={16} style={{ color: 'var(--neon-cyan)' }} />
                      <div>
                        <div>PNG Certificate</div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>High-res image (.png)</div>
                      </div>
                    </button>

                    <button
                      onClick={() => { setShowDownloadDropdown(false); downloadJPG(); }}
                      style={{
                        display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
                        padding: '10px 12px', borderRadius: '8px', background: 'transparent',
                        border: 'none', color: '#fff', fontSize: '13px', fontWeight: 600,
                        cursor: 'pointer', textAlign: 'left', transition: 'background 0.2s',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(168, 85, 247, 0.15)'}
                      onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                    >
                      <FileImage size={16} style={{ color: '#a855f7' }} />
                      <div>
                        <div>JPG Certificate</div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Standard image (.jpg)</div>
                      </div>
                    </button>

                    <button
                      onClick={() => { setShowDownloadDropdown(false); downloadSVG(); }}
                      style={{
                        display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
                        padding: '10px 12px', borderRadius: '8px', background: 'transparent',
                        border: 'none', color: '#fff', fontSize: '13px', fontWeight: 600,
                        cursor: 'pointer', textAlign: 'left', transition: 'background 0.2s',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(251, 191, 36, 0.15)'}
                      onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                    >
                      <FileCode size={16} style={{ color: '#fbbf24' }} />
                      <div>
                        <div>SVG Certificate</div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Vector graphics file (.svg)</div>
                      </div>
                    </button>
                  </div>
                )}
              </div>

              <Button
                variant="secondary"
                onClick={shareToStatus}
                style={{
                  background: 'linear-gradient(135deg, rgba(37,99,235,0.2), rgba(168,85,247,0.2))',
                  border: '1px solid #3b82f6',
                  color: '#60a5fa',
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <Share2 size={16} /> 📲 Add to Status / Story
              </Button>
            </div>
          </div>
          )}
        </div>

        {/* Action Controls */}
        <div className="battle-complete-actions" style={{ marginTop: '8px' }}>
          <Button variant="primary" onClick={onViewLeaderboard}>
            <Trophy size={18} /> View Leaderboard
          </Button>

          <Button variant="secondary" onClick={onViewAnalytics}>
            <BarChart2 size={18} /> View Analytics
          </Button>

          <Button
            variant="secondary"
            onClick={() => setCelebrateTick((t) => t + 1)}
            style={{
              background: 'rgba(251, 191, 36, 0.14)',
              border: '1px solid rgba(251, 191, 36, 0.4)',
              color: '#fde68a',
            }}
          >
            <PartyPopper size={17} /> Celebrate
          </Button>

          <Link href="/code-arena">
            <Button variant="ghost">
              <ArrowLeft size={18} /> Back to Code Arena
            </Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}
