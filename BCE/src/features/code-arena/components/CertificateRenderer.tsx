'use client';

import { useState, useEffect, useRef } from 'react';
import { Download, Share2, Award, Calendar, Trophy, Trash2, Edit3, Image as ImageIcon, Save, Check, ChevronDown, FileImage, FileCode } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useRouter } from 'next/navigation';
import { downloadSvgAsImage, downloadSvgAsVector } from '@/lib/utils/certificateExporter';
import PremiumCertificateSvg from './PremiumCertificateSvg';
import { hydrateBattleBranding, resolveBattleSignatoryDefaults } from '../lib/battleBranding';

interface CertificateRendererProps {
  cert: any;
  isPublicShare?: boolean;
  canEditSettings?: boolean;
  isPreview?: boolean;
  shareToken?: string;
  shareExpiresAt?: string;
}

export default function CertificateRenderer({
  cert,
  isPublicShare = false,
  canEditSettings = false,
  isPreview = false,
  shareToken = '',
  shareExpiresAt = '',
}: CertificateRendererProps) {
  const router = useRouter();
  const hydratedBattle = cert.coding_battles ? hydrateBattleBranding(cert.coding_battles) : null;
  const battleDefaults = hydratedBattle ? resolveBattleSignatoryDefaults(hydratedBattle, null) : null;

  const [signatureType, setSignatureType] = useState<'default' | 'upload' | 'draw'>(cert.signature_type || 'default');
  const [signatureName, setSignatureName] = useState(
    cert.signature_name || battleDefaults?.instructorName || 'Aditya Kumar Sah'
  );
  const [signatureDesignation, setSignatureDesignation] = useState(
    cert.signature_designation || battleDefaults?.instructorDesignation || 'The Developer & The Coder'
  );
  const [signatureImage, setSignatureImage] = useState<string | null>(
    cert.signature_image_url || cert.instructor_signature || battleDefaults?.instructorSignature || null
  );
  
  // Organizer branding state
  const [organizerName, setOrganizerName] = useState<string>(
    hydratedBattle?.organizer_name || cert.company_name || battleDefaults?.organizerName || 'Debuggerzz Code Arena'
  );
  const [organizerLogo, setOrganizerLogo] = useState<string | null>(
    cert.organizer_logo || hydratedBattle?.organizer_logo || battleDefaults?.organizerLogo || null
  );

  const [isDrawing, setIsDrawing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  
  const drawingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastPosRef = useRef<{ x: number; y: number } | null>(null);
  
  // Share countdown state
  const [timeRemaining, setTimeRemaining] = useState<string>('');

  const [showDownloadDropdown, setShowDownloadDropdown] = useState(false);
  const [siteOrigin, setSiteOrigin] = useState('https://debuggerzz.in');
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      setSiteOrigin(window.location.origin);
    }
  }, []);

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

  useEffect(() => {
    if (!shareExpiresAt) return;
    const interval = setInterval(() => {
      const remaining = new Date(shareExpiresAt).getTime() - Date.now();
      if (remaining <= 0) {
        setTimeRemaining('Expired');
        clearInterval(interval);
        router.refresh();
      } else {
        const mins = Math.floor(remaining / 60000);
        const secs = Math.floor((remaining % 60000) / 1000);
        setTimeRemaining(`${mins}:${String(secs).padStart(2, '0')}`);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [shareExpiresAt, router]);

  // Handle organizer logo upload
  const handleUploadLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/svg+xml'].includes(file.type)) {
      alert('Only PNG, JPG, or SVG images are allowed.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      alert('File size must be less than 2MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      if (event.target?.result) {
        setOrganizerLogo(event.target.result as string);
        setMessage('Logo uploaded! Click Save Settings to persist.');
      }
    };
    reader.readAsDataURL(file);
  };

  // Canvas drawing event handlers
  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = drawingCanvasRef.current;
    if (!canvas) return;
    setIsDrawing(true);
    const pos = getPos(e, canvas);
    lastPosRef.current = pos;
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing || !lastPosRef.current) return;
    const canvas = drawingCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    
    e.preventDefault();
    const pos = getPos(e, canvas);
    ctx.beginPath();
    ctx.strokeStyle = '#00f0ff'; // Neon Cyan brush
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.moveTo(lastPosRef.current.x, lastPosRef.current.y);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    lastPosRef.current = pos;
  };

  const stopDrawing = () => {
    setIsDrawing(false);
    lastPosRef.current = null;
  };

  const getPos = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>,
    canvas: HTMLCanvasElement
  ) => {
    const rect = canvas.getBoundingClientRect();
    if ('touches' in e) {
      return {
        x: e.touches[0].clientX - rect.left,
        y: e.touches[0].clientY - rect.top,
      };
    } else {
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
    }
  };

  const clearCanvas = () => {
    const canvas = drawingCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  const saveDrawnSignature = () => {
    const canvas = drawingCanvasRef.current;
    if (canvas) {
      // Check if canvas is blank/empty
      const ctx = canvas.getContext('2d');
      const buffer = new Uint32Array(ctx!.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
      const isBlank = !buffer.some(color => color !== 0);
      
      if (isBlank) {
        alert('Please draw a signature first.');
        return;
      }
      
      const dataUrl = canvas.toDataURL('image/png');
      setSignatureImage(dataUrl);
      setMessage('Signature drawn! Click Save Changes to save permanently.');
    }
  };

  // Upload handler with validation
  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!['image/png', 'image/jpeg', 'image/svg+xml'].includes(file.type)) {
      alert('Only PNG, JPG, or SVG images are allowed.');
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      alert('File size must be less than 2MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      if (event.target?.result) {
        setSignatureImage(event.target.result as string);
        setMessage('Image uploaded! Click Save Changes to save permanently.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSignatureSettings = async () => {
    if (isPublicShare) return;
    setSaving(true);
    setMessage('');
    try {
      const res = await fetch(`/api/coding/certificates/${cert.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signatureType,
          signatureName,
          signatureDesignation,
          signatureImageUrl: signatureImage,
          organizerName,
          organizerLogo,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setMessage('Changes saved successfully! 🎉');
        router.refresh();
      } else {
        setMessage(json.error || 'Failed to save settings.');
      }
    } catch {
      setMessage('Network error. Failed to save.');
    } finally {
      setSaving(false);
    }
  };

  const isPreviewCert = isPreview || cert.id === 'dummy';

  const checkDownloadAllowed = () => {
    if (isPreviewCert && !canEditSettings) {
      alert('This is a certificate template preview. Enroll and complete the course to unlock your official downloadable certificate!');
      return false;
    }
    return true;
  };

  const downloadSVG = async () => {
    if (!checkDownloadAllowed()) return;
    const cleanName = (cert.profiles?.name || 'User').replace(/[^a-zA-Z0-9]/g, '-');
    await downloadSvgAsVector('battle-certificate-svg', `Certificate-${cleanName}`);
  };

  const downloadPNG = async () => {
    if (!checkDownloadAllowed()) return;
    const cleanName = (cert.profiles?.name || 'User').replace(/[^a-zA-Z0-9]/g, '-');
    await downloadSvgAsImage('battle-certificate-svg', {
      filename: `Certificate-${cleanName}`,
      format: 'png',
      width: 1800,
      height: 1200,
    });
  };

  const downloadJPG = async () => {
    if (!checkDownloadAllowed()) return;
    const cleanName = (cert.profiles?.name || 'User').replace(/[^a-zA-Z0-9]/g, '-');
    await downloadSvgAsImage('battle-certificate-svg', {
      filename: `Certificate-${cleanName}`,
      format: 'jpeg',
      width: 1800,
      height: 1200,
    });
  };

  const cleanRecipientName = cert.profiles?.name || 'John Doe';
  const issueDateStr = new Date(cert.issued_at).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
  
  const isBattle = Boolean(cert.coding_battles);
  const isSheet = Boolean(cert.coding_sheets);
  const resourceTitle = isBattle 
    ? (cert.coding_battles as any)?.title 
    : isSheet 
    ? (cert.coding_sheets as any)?.title 
    : (cert.courses as any)?.title || 'Course Completion';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', width: '100%', maxWidth: '1080px', margin: '0 auto', paddingBottom: '32px' }}>
      
      {/* 30-Minute sharing timer header */}
      {isPublicShare && shareExpiresAt && (
        <div style={{
          background: 'rgba(250, 204, 21, 0.08)',
          border: '1px solid rgba(250, 204, 21, 0.3)',
          borderRadius: '12px',
          padding: '12px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 600, color: '#facc15' }}>
            <Award className="animate-pulse" size={16} /> Temporary public link view (Read Only)
          </div>
          <div style={{ fontSize: '13px', color: '#e2e8f0', display: 'flex', gap: '6px', alignItems: 'center' }}>
            Link expires in: <strong style={{ color: '#fbbf24', fontFamily: 'monospace', fontSize: '15px' }}>{timeRemaining || 'Loading...'}</strong>
          </div>
        </div>
      )}

      {/* Template Preview Banner */}
      {isPreviewCert && (
        <div style={{
          background: 'rgba(255, 215, 0, 0.08)',
          border: '1px solid rgba(255, 215, 0, 0.3)',
          borderRadius: '12px',
          padding: '12px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 600, color: '#facc15' }}>
            <Award className="animate-pulse" size={16} /> Certificate Template Preview
          </div>
          <div style={{ fontSize: '12px', color: '#94a3b8' }}>
            Enroll and complete this course to earn your official downloadable certificate.
          </div>
        </div>
      )}

      {/* Main Grid: Certificate on top/left, signature customizer on right/bottom (ONLY if canEditSettings) */}
      <style dangerouslySetInnerHTML={{ __html: `@media (max-width: 900px) { .cert-renderer-grid { grid-template-columns: 1fr !important; } }` }} />
      <div style={{ display: 'grid', gridTemplateColumns: (!isPublicShare && canEditSettings) ? '1fr 340px' : '1fr', gap: '24px', alignItems: 'start', flexWrap: 'wrap' }} className="cert-renderer-grid">
        
        {/* Left Side: The SVG Certificate view */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%' }}>
          <div style={{
            background: '#030610',
            border: '1px solid rgba(251, 191, 36, 0.25)',
            borderRadius: '18px',
            padding: '10px',
            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.65), 0 0 28px rgba(56, 189, 248, 0.08)',
            aspectRatio: '3 / 2',
            overflow: 'hidden',
            width: '100%',
          }}>
            <PremiumCertificateSvg
              svgId="battle-certificate-svg"
              recipientName={cleanRecipientName}
              credentialType={isBattle ? 'BATTLE' : isSheet ? 'SHEET' : 'COURSE'}
              resourceTitle={resourceTitle || 'Code Arena'}
              issueDateStr={issueDateStr}
              score={cert.xp_earned || 0}
              rank={cert.course_rank ?? cert.rank ?? null}
              certificateCode={cert.certificate_code || cert.id?.substring(0, 18).toUpperCase() || 'CB-2026-VERIFIED'}
              verifyUrl={`${siteOrigin}/verify/certificate/${cert.certificate_code || cert.id}`}
              organizerName={organizerName}
              organizerLogo={organizerLogo || cert.organizer_logo || hydratedBattle?.organizer_logo || null}
              instructorName={signatureName || cert.signature_name || battleDefaults?.instructorName || 'Aditya Kumar Sah'}
              instructorDesignation={signatureDesignation || cert.signature_designation || battleDefaults?.instructorDesignation || 'The Developer & The Coder'}
              instructorSignature={signatureImage || cert.signature_image_url || cert.instructor_signature || hydratedBattle?.instructor_signature || null}
              isPreviewWatermark={isPreviewCert}
              isWinner={cert.is_winner}
              certificateTier={cert.certificate_type === 'WINNER' ? 'WINNER' : cert.certificate_type === 'PARTICIPATION' ? 'PARTICIPATION' : undefined}
            />
          </div>

          {/* Interactive 3-Option Download Dropdown */}
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', width: '100%', justifyContent: 'center' }}>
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
                    top: 'calc(100% + 8px)',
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
          </div>
        </div>

        {/* Right Side: The Signature & Branding controls panel (only shown for authorized staff/admins) */}
        {!isPublicShare && canEditSettings && (
          <div style={{
            background: 'rgba(15,23,42,0.4)',
            border: '1px solid var(--glass-border)',
            borderRadius: '16px',
            padding: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            width: '100%',
          }}>
            <h3 style={{ fontSize: '15px', fontWeight: 700, margin: 0, borderBottom: '1px solid var(--glass-border)', paddingBottom: '10px' }} className="text-gradient">
              Institution & Signature Setup
            </h3>

            {/* Organizer Name input */}
            <div>
              <label style={{ display: 'block', fontSize: '10px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>Organizer / Institution Name</label>
              <input
                type="text"
                value={organizerName}
                onChange={(e) => setOrganizerName(e.target.value)}
                placeholder="e.g. Debuggerzz Code Arena"
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--text-main)',
                  fontSize: '13px',
                  outline: 'none',
                }}
              />
            </div>

            {/* Organizer Logo Upload */}
            <div>
              <label style={{ display: 'block', fontSize: '10px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>
                Partner / Other Logo (Top-Right)
              </label>
              <div style={{ fontSize: '10px', color: '#38bdf8', marginBottom: '6px' }}>
                Debuggerzz logo is permanently anchored on Top-Left.
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                {organizerLogo && (
                  <div style={{ position: 'relative', width: '40px', height: '40px', borderRadius: '6px', background: '#ffffff', border: '1px solid var(--glass-border)', display: 'grid', placeItems: 'center', overflow: 'hidden', flexShrink: 0 }}>
                    <img src={organizerLogo} alt="Logo" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                  </div>
                )}
                <input
                  type="file"
                  accept="image/png, image/jpeg, image/svg+xml"
                  onChange={handleUploadLogo}
                  style={{ fontSize: '11px', color: 'var(--text-secondary)' }}
                />
                {organizerLogo && (
                  <button
                    type="button"
                    onClick={() => setOrganizerLogo(null)}
                    style={{ fontSize: '10px', color: '#f87171', background: 'transparent', border: 'none', cursor: 'pointer', padding: '2px 4px' }}
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            {/* Type selector */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {[
                { value: 'default' as const, label: 'Default Signature', desc: 'Standard printed developer details.' },
                { value: 'upload' as const, label: 'Upload Signature Image', desc: 'Upload file (PNG, JPG, SVG).' },
                { value: 'draw' as const, label: 'Draw Signature', desc: 'Draw custom signature here.' },
              ].map(opt => (
                <label
                  key={opt.value}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '10px',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: signatureType === opt.value ? '1px solid rgba(6,182,212,0.3)' : '1px solid transparent',
                    background: signatureType === opt.value ? 'rgba(6,182,212,0.05)' : 'rgba(255,255,255,0.01)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <input
                    type="radio"
                    name="signature_type"
                    value={opt.value}
                    checked={signatureType === opt.value}
                    onChange={() => {
                      setSignatureType(opt.value);
                      if (opt.value === 'default') {
                        setSignatureImage(null);
                      }
                    }}
                    style={{ marginTop: '2px', accentColor: 'var(--neon-cyan)' }}
                  />
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '12px' }}>{opt.label}</div>
                    <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>

            {/* Name input */}
            <div>
              <label style={{ display: 'block', fontSize: '10px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>Signer Name</label>
              <input
                type="text"
                value={signatureName}
                onChange={(e) => setSignatureName(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--text-main)',
                  fontSize: '13px',
                  outline: 'none',
                }}
              />
            </div>

            {/* Designation input */}
            <div>
              <label style={{ display: 'block', fontSize: '10px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>Designation</label>
              <input
                type="text"
                value={signatureDesignation}
                onChange={(e) => setSignatureDesignation(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--text-main)',
                  fontSize: '13px',
                  outline: 'none',
                }}
              />
            </div>

            {/* Upload form */}
            {signatureType === 'upload' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <label style={{ display: 'block', fontSize: '10px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>File Upload</label>
                <div style={{
                  border: '1px dashed var(--glass-border)',
                  borderRadius: '8px',
                  padding: '16px',
                  textAlign: 'center',
                  background: 'rgba(0,0,0,0.1)',
                  position: 'relative',
                  cursor: 'pointer'
                }}>
                  <ImageIcon size={24} style={{ color: 'var(--text-muted)', marginBottom: '8px' }} />
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Click to upload file (Max 2MB)</div>
                  <input
                    type="file"
                    accept="image/png, image/jpeg, image/svg+xml"
                    onChange={handleUploadImage}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      opacity: 0,
                      cursor: 'pointer'
                    }}
                  />
                </div>
              </div>
            )}

            {/* Canvas Drawing form */}
            {signatureType === 'draw' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <label style={{ display: 'block', fontSize: '10px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Signature Pad</label>
                <canvas
                  ref={drawingCanvasRef}
                  width={300}
                  height={120}
                  onMouseDown={startDrawing}
                  onMouseMove={draw}
                  onMouseUp={stopDrawing}
                  onMouseLeave={stopDrawing}
                  onTouchStart={startDrawing}
                  onTouchMove={draw}
                  onTouchEnd={stopDrawing}
                  style={{
                    background: '#040711',
                    border: '1px solid var(--glass-border)',
                    borderRadius: '8px',
                    cursor: 'crosshair',
                    width: '100%',
                    height: '120px',
                  }}
                />
                <div style={{ display: 'flex', gap: '8px' }}>
                  <Button type="button" size="sm" variant="secondary" onClick={clearCanvas} style={{ flex: 1 }}>Clear</Button>
                  <Button type="button" size="sm" onClick={saveDrawnSignature} style={{ flex: 1 }}>Apply Stroke</Button>
                </div>
              </div>
            )}

            {/* Signature preview display */}
            {signatureImage && (
              <div>
                <label style={{ display: 'block', fontSize: '10px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '6px' }}>Current Signature Image</label>
                <div style={{
                  background: '#040711',
                  border: '1px solid var(--glass-border)',
                  borderRadius: '8px',
                  padding: '8px',
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  position: 'relative',
                  height: '60px'
                }}>
                  <img src={signatureImage} alt="Signature Preview" style={{ maxHeight: '100%', maxWidth: '100%', objectFit: 'contain' }} />
                  <button
                    type="button"
                    onClick={() => setSignatureImage(null)}
                    style={{
                      position: 'absolute', top: '4px', right: '4px',
                      background: 'rgba(239,68,68,0.2)', border: 'none',
                      borderRadius: '50%', width: '18px', height: '18px',
                      color: '#ef4444', cursor: 'pointer', display: 'grid', placeItems: 'center',
                      fontSize: '10px'
                    }}
                  >
                    ×
                  </button>
                </div>
              </div>
            )}

            {/* Status and Save button */}
            {message && (
              <div style={{ fontSize: '12px', color: message.includes('success') ? '#4ade80' : '#f87171', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Check size={14} /> {message}
              </div>
            )}

            <Button
              type="button"
              onClick={handleSaveSignatureSettings}
              isLoading={saving}
              style={{
                width: '100%',
                fontWeight: 700,
                display: 'inline-flex',
                justifyContent: 'center',
                alignItems: 'center',
                gap: '8px',
                marginTop: '4px',
              }}
            >
              <Save size={15} /> Save Settings
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
