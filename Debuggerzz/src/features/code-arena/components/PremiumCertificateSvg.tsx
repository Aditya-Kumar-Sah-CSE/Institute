'use client';

import React from 'react';
import { normalizeCertificateImageHref } from '../lib/battleBranding';

export interface PremiumCertificateSvgProps {
  svgId?: string;
  recipientName: string;
  credentialType: 'BATTLE' | 'SHEET' | 'COURSE';
  resourceTitle: string;
  issueDateStr: string;
  score: number | string;
  rank?: number | string | null;
  certificateCode: string;
  verifyUrl: string;
  organizerName?: string | null;
  organizerLogo?: string | null;
  instructorName?: string | null;
  instructorDesignation?: string | null;
  instructorSignature?: string | null;
  isPreviewWatermark?: boolean;
  isWinner?: boolean;
  certificateTier?: 'WINNER' | 'PARTICIPATION';
}

function clampText(raw: string, maxLen: number): string {
  const clean = String(raw || '').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export default function PremiumCertificateSvg({
  svgId = 'battle-certificate-svg',
  recipientName,
  credentialType,
  resourceTitle,
  issueDateStr,
  score,
  rank,
  certificateCode,
  verifyUrl,
  organizerName,
  organizerLogo: rawOrganizerLogo,
  instructorName,
  instructorDesignation,
  instructorSignature: rawInstructorSignature,
  isPreviewWatermark = false,
  isWinner,
  certificateTier,
}: PremiumCertificateSvgProps) {
  const pfx = svgId.replace(/[^a-zA-Z0-9_-]/g, '') || 'cert';
  const cleanName = String(recipientName || 'Learner').trim() || 'Learner';
  const displayName = clampText(cleanName, 36);
  const nameFontSize = displayName.length > 26 ? 38 : displayName.length > 18 ? 44 : 52;

  const cleanResource = clampText(
    resourceTitle || (credentialType === 'BATTLE' ? 'Code Arena Battle' : 'Learning Track'),
    58
  );
  const displayOrg = clampText(organizerName || 'Debuggerzz Code Arena', 36);
  const signer = clampText(instructorName || 'Aditya Kumar Sah', 32);
  const signerTitle = clampText(instructorDesignation || 'The Developer & The Coder', 40);
  const organizerLogo = normalizeCertificateImageHref(rawOrganizerLogo);
  const instructorSignature = normalizeCertificateImageHref(rawInstructorSignature);
  const numericRank = typeof rank === 'number' ? rank : Number(rank);
  const isRank1 = numericRank === 1;
  const isRank2 = numericRank === 2;
  const isRank3 = numericRank === 3;
  const effectiveWinner = Boolean(
    isWinner ?? (certificateTier ? certificateTier === 'WINNER' : isRank1 || isRank2 || isRank3)
  );
  const rankDisplay = rank ? `#${rank}` : 'Verified';

  const subtitleText =
    credentialType === 'BATTLE'
      ? effectiveWinner
        ? 'OF BATTLE VICTORY'
        : 'OF PARTICIPATION'
      : credentialType === 'SHEET'
      ? 'OF CODING SHEET'
      : 'OF COURSE COMPLETION';

  const descriptionLead =
    credentialType === 'BATTLE'
      ? effectiveWinner
        ? `has achieved Rank #${rank || 1} victory in the Coding Battle "${cleanResource}" and demonstrated`
        : `has officially participated and solved challenges in the Coding Battle "${cleanResource}" demonstrating`
      : credentialType === 'SHEET'
      ? `has mastered all problem challenges in Coding Sheet "${cleanResource}" and demonstrated`
      : `has successfully completed the Course "${cleanResource}" and demonstrated`;

  return (
    <svg
      id={svgId}
      suppressHydrationWarning
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1200 800"
      width="100%"
      height="100%"
      style={{
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        borderRadius: '12px',
        display: 'block',
      }}
    >
      <defs>
        <radialGradient id={`${pfx}-bg`} cx="50%" cy="38%" r="72%">
          <stop offset="0%" stopColor="#0f172d" />
          <stop offset="55%" stopColor="#080d1c" />
          <stop offset="100%" stopColor="#030610" />
        </radialGradient>

        <linearGradient id={`${pfx}-goldCyan`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#fbbf24" />
          <stop offset="35%" stopColor="#fde68a" />
          <stop offset="68%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#a855f7" />
        </linearGradient>

        <linearGradient id={`${pfx}-champagne`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fef9c3" />
          <stop offset="35%" stopColor="#fbbf24" />
          <stop offset="75%" stopColor="#d97706" />
          <stop offset="100%" stopColor="#92400e" />
        </linearGradient>

        <linearGradient id={`${pfx}-platinum`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="52%" stopColor="#e2e8f0" />
          <stop offset="100%" stopColor="#94a3b8" />
        </linearGradient>

        <linearGradient id={`${pfx}-silverMedal`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="35%" stopColor="#e2e8f0" />
          <stop offset="70%" stopColor="#94a3b8" />
          <stop offset="100%" stopColor="#475569" />
        </linearGradient>

        <linearGradient id={`${pfx}-bronze`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffedd5" />
          <stop offset="35%" stopColor="#fb923c" />
          <stop offset="72%" stopColor="#c2410c" />
          <stop offset="100%" stopColor="#7c2d12" />
        </linearGradient>

        <linearGradient id={`${pfx}-verifiedSeal`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#22d3ee" />
          <stop offset="50%" stopColor="#0284c7" />
          <stop offset="100%" stopColor="#4f46e5" />
        </linearGradient>

        <linearGradient id={`${pfx}-panelGlass`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="rgba(15, 23, 42, 0.84)" />
          <stop offset="100%" stopColor="rgba(15, 23, 42, 0.56)" />
        </linearGradient>

        <filter id={`${pfx}-softGlow`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>

        <filter id={`${pfx}-ambientBlur`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="36" />
        </filter>

        <clipPath id={`${pfx}-leftLogoClip`}>
          <circle cx="104" cy="90" r="38" />
        </clipPath>

        <clipPath id={`${pfx}-rightLogoClip`}>
          <rect x="974" y="54" width="164" height="72" rx="10" />
        </clipPath>
      </defs>

      {/* Canvas Background */}
      <rect width="1200" height="800" fill={`url(#${pfx}-bg)`} rx="16" />

      {/* Subtle Ambient Aura Spots */}
      <circle cx="130" cy="90" r="210" fill="#06b6d4" opacity="0.11" filter={`url(#${pfx}-ambientBlur)`} />
      <circle cx="1070" cy="110" r="190" fill="#fbbf24" opacity="0.08" filter={`url(#${pfx}-ambientBlur)`} />
      <circle cx="600" cy="400" r="280" fill="#38bdf8" opacity="0.045" filter={`url(#${pfx}-ambientBlur)`} />
      <circle cx="1080" cy="700" r="230" fill="#a855f7" opacity="0.1" filter={`url(#${pfx}-ambientBlur)`} />

      {/* Precision Architectural Hairline Grid */}
      <g opacity="0.035" stroke="#ffffff" strokeWidth="1">
        <path d="M 0,120 H 1200 M 0,240 H 1200 M 0,360 H 1200 M 0,480 H 1200 M 0,600 H 1200 M 0,720 H 1200" />
        <path d="M 150,0 V 800 M 300,0 V 800 M 450,0 V 800 M 600,0 V 800 M 750,0 V 800 M 900,0 V 800 M 1050,0 V 800" />
      </g>

      {/* Preview Watermark */}
      {isPreviewWatermark && (
        <g opacity="0.07" transform="translate(600, 400) rotate(-22)">
          <text x="0" y="0" textAnchor="middle" fill="#ffffff" fontSize="74" fontWeight="900" letterSpacing="12">
            PREVIEW TEMPLATE
          </text>
        </g>
      )}

      {/* Double Architectural Metallic Frame */}
      <rect
        x="22"
        y="22"
        width="1156"
        height="756"
        rx="16"
        fill="none"
        stroke={`url(#${pfx}-goldCyan)`}
        strokeWidth="2.5"
        opacity="0.92"
      />
      <rect
        x="34"
        y="34"
        width="1132"
        height="732"
        rx="11"
        fill="none"
        stroke="rgba(255, 255, 255, 0.1)"
        strokeWidth="1"
      />

      {/* Corner Precision Filigree Accents */}
      <g stroke="#fbbf24" strokeWidth="2.2" fill="none" opacity="0.9">
        <path d="M 22,68 L 22,22 L 68,22 M 30,54 L 54,30" />
        <path d="M 1178,68 L 1178,22 L 1132,22 M 1170,54 L 1146,30" />
      </g>
      <g stroke="#38bdf8" strokeWidth="2.2" fill="none" opacity="0.85">
        <path d="M 22,732 L 22,778 L 68,778 M 30,746 L 54,770" />
        <path d="M 1178,732 L 1178,778 L 1132,778 M 1170,746 L 1146,770" />
      </g>

      {/* TOP-LEFT: PERMANENT DEBUGGERZZ CLUB LOGO */}
      <g>
        <circle
          cx="104"
          cy="90"
          r="43"
          fill="none"
          stroke={`url(#${pfx}-goldCyan)`}
          strokeWidth="2"
          opacity="0.9"
        />
        <circle cx="104" cy="90" r="39" fill="#ffffff" />
        <image
          href="/images/debuggerzz-logo.png"
          x="65"
          y="51"
          width="78"
          height="78"
          clipPath={`url(#${pfx}-leftLogoClip)`}
          preserveAspectRatio="xMidYMid meet"
        />
        <text
          x="104"
          y="148"
          textAnchor="middle"
          fill="#94a3b8"
          fontSize="9"
          fontWeight="800"
          letterSpacing="2"
        >
          DEBUGGERZZ • BCE
        </text>
      </g>

      {/* TOP-CENTER: PLATFORM & ORGANIZER ATTRIBUTION */}
      <g transform="translate(600, 74)">
        <g transform="translate(0, -14)">
          <polygon points="0,-13 13,0 0,13 -13,0" fill={`url(#${pfx}-goldCyan)`} />
          <polygon points="0,-8 8,0 0,8 -8,0" fill="#090d1b" />
        </g>
        <text x="0" y="16" textAnchor="middle" fill="#f8fafc" fontSize="20" fontWeight="900" letterSpacing="6">
          DEBUGGERZZ
        </text>
        <text x="0" y="36" textAnchor="middle" fill="#fbbf24" fontSize="11" fontWeight="800" letterSpacing="3">
          {displayOrg.toUpperCase()}
        </text>
      </g>

      {/* TOP-RIGHT: PARTNER / OTHER LOGO (ALWAYS ON RIGHT WHEN UPLOADED) OR VERIFIED CREST */}
      {organizerLogo ? (
        <g>
          <rect
            x="964"
            y="48"
            width="184"
            height="84"
            rx="14"
            fill="rgba(255, 255, 255, 0.96)"
            stroke={`url(#${pfx}-goldCyan)`}
            strokeWidth="1.8"
          />
          <image
            href={organizerLogo}
            x="974"
            y="54"
            width="164"
            height="72"
            clipPath={`url(#${pfx}-rightLogoClip)`}
            preserveAspectRatio="xMidYMid meet"
          />
          <text
            x="1056"
            y="148"
            textAnchor="middle"
            fill="#94a3b8"
            fontSize="9"
            fontWeight="800"
            letterSpacing="2"
          >
            ORGANIZING PARTNER
          </text>
        </g>
      ) : (
        <g transform="translate(1056, 90)">
          <rect
            x="-86"
            y="-34"
            width="172"
            height="68"
            rx="14"
            fill="rgba(15, 23, 42, 0.72)"
            stroke="rgba(56, 189, 248, 0.35)"
            strokeWidth="1.4"
          />
          <circle cx="-54" cy="0" r="17" fill="rgba(56, 189, 248, 0.14)" stroke="#38bdf8" strokeWidth="1.5" />
          <text
            x="-54"
            y="5"
            textAnchor="middle"
            fill="#38bdf8"
            fontSize="12"
            fontWeight="900"
            fontFamily="monospace"
          >
            &lt;/&gt;
          </text>
          <text x="16" y="-5" textAnchor="middle" fill="#f8fafc" fontSize="11" fontWeight="800" letterSpacing="1.5">
            CODE ARENA
          </text>
          <text x="16" y="13" textAnchor="middle" fill="#fbbf24" fontSize="10" fontWeight="700" letterSpacing="1.2">
            VERIFIED • 2026
          </text>
        </g>
      )}

      {/* Subtle Divider Below Header */}
      <line x1="175" y1="138" x2="940" y2="138" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />

      {/* MAIN TITLE & CLEAN PILL SUBTITLE (NO OVERLAP) */}
      <g transform="translate(600, 198)">
        <text
          x="0"
          y="0"
          textAnchor="middle"
          fill={`url(#${pfx}-platinum)`}
          fontSize="58"
          fontWeight="900"
          letterSpacing="10"
          filter={`url(#${pfx}-softGlow)`}
        >
          CERTIFICATE
        </text>

        <g transform="translate(0, 36)">
          <line x1="-340" y1="0" x2="-172" y2="0" stroke={`url(#${pfx}-goldCyan)`} strokeWidth="1.8" opacity="0.7" />
          <rect
            x="-158"
            y="-14"
            width="316"
            height="28"
            rx="14"
            fill="rgba(56, 189, 248, 0.1)"
            stroke="rgba(251, 191, 36, 0.45)"
            strokeWidth="1.2"
          />
          <text
            x="0"
            y="5"
            textAnchor="middle"
            fill={`url(#${pfx}-goldCyan)`}
            fontSize="14"
            fontWeight="800"
            letterSpacing="4"
          >
            {subtitleText}
          </text>
          <line x1="172" y1="0" x2="340" y2="0" stroke={`url(#${pfx}-goldCyan)`} strokeWidth="1.8" opacity="0.7" />
        </g>
      </g>

      {/* RECIPIENT SECTION */}
      <text x="600" y="294" textAnchor="middle" fill="#94a3b8" fontSize="13" fontWeight="700" letterSpacing="3">
        THIS PROUDLY CERTIFIES THAT
      </text>

      <text
        x="600"
        y="358"
        textAnchor="middle"
        fill={`url(#${pfx}-goldCyan)`}
        fontSize={nameFontSize}
        fontWeight="900"
        letterSpacing="1.2"
        filter={`url(#${pfx}-softGlow)`}
      >
        {displayName}
      </text>

      <line
        x1="310"
        y1="378"
        x2="890"
        y2="378"
        stroke={`url(#${pfx}-goldCyan)`}
        strokeWidth="1.6"
        opacity="0.45"
      />

      <text x="600" y="414" textAnchor="middle" fill="#e2e8f0" fontSize="15.5" fontWeight="500">
        {descriptionLead}
      </text>
      <text x="600" y="439" textAnchor="middle" fill="#cbd5e1" fontSize="15" fontWeight="500">
        exceptional problem-solving skills, algorithmic logic, and engineering excellence.
      </text>

      {/* FROSTED 3-PILLAR METRICS RIBBON */}
      <g transform="translate(600, 514)">
        <rect
          x="-410"
          y="-38"
          width="820"
          height="76"
          rx="14"
          fill={`url(#${pfx}-panelGlass)`}
          stroke="rgba(255, 255, 255, 0.13)"
          strokeWidth="1.2"
        />

        {/* Pillar 1: Date */}
        <g transform="translate(-265, 0)">
          <rect
            x="-86"
            y="-18"
            width="36"
            height="36"
            rx="9"
            fill="rgba(56, 189, 248, 0.12)"
            stroke="rgba(56, 189, 248, 0.35)"
            strokeWidth="1"
          />
          <rect x="-76" y="-10" width="16" height="18" rx="2" fill="none" stroke="#38bdf8" strokeWidth="1.6" />
          <path d="M -73,-4 H -63 M -73,2 H -65" stroke="#38bdf8" strokeWidth="1.5" strokeLinecap="round" />
          <text x="-38" y="-5" fill="#94a3b8" fontSize="10.5" fontWeight="700" letterSpacing="1.4">
            ISSUED ON
          </text>
          <text x="-38" y="15" fill="#ffffff" fontSize="15" fontWeight="700">
            {issueDateStr}
          </text>
        </g>

        <line x1="-130" y1="-22" x2="-130" y2="22" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />

        {/* Pillar 2: Score */}
        <g transform="translate(0, 0)">
          <rect
            x="-86"
            y="-18"
            width="36"
            height="36"
            rx="9"
            fill="rgba(251, 191, 36, 0.12)"
            stroke="rgba(251, 191, 36, 0.38)"
            strokeWidth="1"
          />
          <polygon
            points="-68,-11 -64,-3 -55,-3 -62,2 -59,10 -68,5 -77,10 -74,2 -81,-3 -72,-3"
            fill="#fbbf24"
          />
          <text x="-38" y="-5" fill="#fbbf24" fontSize="10.5" fontWeight="700" letterSpacing="1.4">
            SCORE EARNED
          </text>
          <text x="-38" y="15" fill="#ffffff" fontSize="15" fontWeight="800">
            {score || 0} PTS
          </text>
        </g>

        <line x1="130" y1="-22" x2="130" y2="22" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />

        {/* Pillar 3: Rank */}
        <g transform="translate(245, 0)">
          <rect
            x="-76"
            y="-18"
            width="36"
            height="36"
            rx="9"
            fill="rgba(168, 85, 247, 0.14)"
            stroke="rgba(168, 85, 247, 0.4)"
            strokeWidth="1"
          />
          <path
            d="M -66,-9 H -50 V -2 C -50,4 -54,8 -58,8 C -62,8 -66,4 -66,-2 Z M -58,8 V 13 M -63,13 H -53"
            stroke="#c084fc"
            strokeWidth="1.6"
            fill="none"
          />
          <text x="-28" y="-5" fill="#c084fc" fontSize="10.5" fontWeight="700" letterSpacing="1.4">
            STANDING
          </text>
          <text x="-28" y="15" fill="#ffffff" fontSize="15" fontWeight="800">
            {rankDisplay}
          </text>
        </g>
      </g>

      {/* EXECUTIVE FOOTER: CERTIFICATE ID (LEFT) + MEDAL (CENTER) + SIGNATURE (RIGHT) */}
      <g transform="translate(600, 648)">
        {/* Left: Credential Metadata */}
        <g transform="translate(-330, 0)">
          <text x="0" y="-14" textAnchor="middle" fill="#94a3b8" fontSize="10" fontWeight="700" letterSpacing="1.5">
            CREDENTIAL ID
          </text>
          <rect
            x="-120"
            y="-4"
            width="240"
            height="28"
            rx="8"
            fill="rgba(251, 191, 36, 0.08)"
            stroke="rgba(251, 191, 36, 0.35)"
            strokeWidth="1"
          />
          <text
            x="0"
            y="14"
            textAnchor="middle"
            fill="#fde68a"
            fontSize="11.5"
            fontWeight="800"
            fontFamily="monospace"
          >
            {certificateCode}
          </text>
          <text x="0" y="38" textAnchor="middle" fill="#64748b" fontSize="10.5" fontWeight="600">
            Issued by {displayOrg}
          </text>
        </g>

        {/* Center: Executive Rank Medallion */}
        <g transform="translate(0, -4)">
          {isRank1 ? (
            <>
              <path d="M -24,22 L -42,72 L -19,62 L 0,72 L -5,22 Z" fill="#b45309" stroke="#78350f" strokeWidth="1" />
              <path d="M 24,22 L 5,72 L 19,62 L 42,72 L 24,22 Z" fill="#b45309" stroke="#78350f" strokeWidth="1" />
              <circle cx="0" cy="0" r="46" fill={`url(#${pfx}-champagne)`} stroke="#fef08a" strokeWidth="2.4" filter={`url(#${pfx}-softGlow)`} />
              <circle cx="0" cy="0" r="40" stroke="#fbbf24" strokeWidth="1.4" strokeDasharray="4,3" fill="none" />
              <circle cx="0" cy="0" r="34" fill="#090d1b" stroke={`url(#${pfx}-champagne)`} strokeWidth="1.8" />
              <path d="M -15,6 L -19,-10 L -9,-2 L 0,-13 L 9,-2 L 19,-10 L 15,6 Z" fill="#fbbf24" />
              <text x="0" y="22" textAnchor="middle" fill="#fef08a" fontSize="9.5" fontWeight="900" letterSpacing="1">
                RANK #1
              </text>
            </>
          ) : isRank2 ? (
            <>
              <path d="M -24,22 L -42,72 L -19,62 L 0,72 L -5,22 Z" fill="#475569" stroke="#1e293b" strokeWidth="1" />
              <path d="M 24,22 L 5,72 L 19,62 L 42,72 L 24,22 Z" fill="#475569" stroke="#1e293b" strokeWidth="1" />
              <circle cx="0" cy="0" r="46" fill={`url(#${pfx}-silverMedal)`} stroke="#ffffff" strokeWidth="2.4" filter={`url(#${pfx}-softGlow)`} />
              <circle cx="0" cy="0" r="40" stroke="#cbd5e1" strokeWidth="1.4" strokeDasharray="4,3" fill="none" />
              <circle cx="0" cy="0" r="34" fill="#090d1b" stroke={`url(#${pfx}-silverMedal)`} strokeWidth="1.8" />
              <polygon points="0,-13 4,-3 14,-3 6,3 9,12 0,6 -9,12 -6,3 -14,-3 -4,-3" fill="#e2e8f0" />
              <text x="0" y="22" textAnchor="middle" fill="#f1f5f9" fontSize="9.5" fontWeight="900" letterSpacing="1">
                RANK #2
              </text>
            </>
          ) : isRank3 ? (
            <>
              <path d="M -24,22 L -42,72 L -19,62 L 0,72 L -5,22 Z" fill="#9a3412" stroke="#431407" strokeWidth="1" />
              <path d="M 24,22 L 5,72 L 19,62 L 42,72 L 24,22 Z" fill="#9a3412" stroke="#431407" strokeWidth="1" />
              <circle cx="0" cy="0" r="46" fill={`url(#${pfx}-bronze)`} stroke="#ffedd5" strokeWidth="2.4" filter={`url(#${pfx}-softGlow)`} />
              <circle cx="0" cy="0" r="40" stroke="#fb923c" strokeWidth="1.4" strokeDasharray="4,3" fill="none" />
              <circle cx="0" cy="0" r="34" fill="#090d1b" stroke={`url(#${pfx}-bronze)`} strokeWidth="1.8" />
              <polygon points="0,-13 4,-3 14,-3 6,3 9,12 0,6 -9,12 -6,3 -14,-3 -4,-3" fill="#fb923c" />
              <text x="0" y="22" textAnchor="middle" fill="#fed7aa" fontSize="9.5" fontWeight="900" letterSpacing="1">
                RANK #3
              </text>
            </>
          ) : (
            <>
              <path d="M -24,22 L -42,72 L -19,62 L 0,72 L -5,22 Z" fill="#0369a1" stroke="#0c4a6e" strokeWidth="1" />
              <path d="M 24,22 L 5,72 L 19,62 L 42,72 L 24,22 Z" fill="#0369a1" stroke="#0c4a6e" strokeWidth="1" />
              <circle cx="0" cy="0" r="46" fill={`url(#${pfx}-verifiedSeal)`} stroke="#67e8f9" strokeWidth="2.2" filter={`url(#${pfx}-softGlow)`} />
              <circle cx="0" cy="0" r="40" stroke="#38bdf8" strokeWidth="1.4" strokeDasharray="4,3" fill="none" />
              <circle cx="0" cy="0" r="34" fill="#090d1b" stroke={`url(#${pfx}-verifiedSeal)`} strokeWidth="1.8" />
              <text x="0" y="5" textAnchor="middle" fill="#67e8f9" fontSize="18" fontWeight="900" fontFamily="monospace">
                &lt;/&gt;
              </text>
              <text x="0" y="22" textAnchor="middle" fill="#bae6fd" fontSize="9" fontWeight="900" letterSpacing="1">
                VERIFIED
              </text>
            </>
          )}
        </g>

        {/* Right: Authorized Signature */}
        <g transform="translate(330, 0)">
          {instructorSignature ? (
            <g transform="translate(-100, -46)">
              <image
                href={instructorSignature}
                x="0"
                y="0"
                width="200"
                height="44"
                preserveAspectRatio="xMidYMid meet"
              />
            </g>
          ) : (
            <text
              x="0"
              y="-14"
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="26"
              fontWeight="400"
              fontFamily="'Brush Script MT', 'Dancing Script', Georgia, serif"
              fontStyle="italic"
            >
              {signer}
            </text>
          )}
          <line x1="-115" y1="-2" x2="115" y2="-2" stroke="rgba(255,255,255,0.32)" strokeWidth="1.4" />
          <text x="0" y="16" textAnchor="middle" fill="#ffffff" fontSize="12" fontWeight="800" letterSpacing="1.2">
            {signer.toUpperCase()}
          </text>
          <text x="0" y="32" textAnchor="middle" fill="#94a3b8" fontSize="10.5" fontWeight="600">
            {signerTitle}
          </text>
        </g>
      </g>

      {/* BOTTOM VERIFICATION LINK */}
      <g transform="translate(600, 756)">
        <circle cx="-265" cy="-4" r="8" fill="rgba(34, 197, 94, 0.16)" stroke="#22c55e" strokeWidth="1.2" />
        <path
          d="M -269,-4 L -266,-1 L -260,-7"
          stroke="#4ade80"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <text x="-248" y="0" textAnchor="start" fill="#94a3b8" fontSize="11.5" fontWeight="600">
          Verify authenticity at{' '}
          <tspan fill="#38bdf8" fontWeight="700">
            {verifyUrl}
          </tspan>
        </text>
      </g>
    </svg>
  );
}

