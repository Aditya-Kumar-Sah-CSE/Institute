'use client';

import React from 'react';
import {
  PLATFORM_LINK_META,
  type ExternalLinkPlatform,
  type ExternalPlatformLink,
} from '../utils/externalLinks';

export function PlatformBrandIcon({
  platform,
  size = 13,
}: {
  platform: ExternalLinkPlatform;
  size?: number;
}) {
  switch (platform) {
    case 'leetcode':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M13.48 3.1a1.1 1.1 0 0 1 1.56 0l1.1 1.1-5.4 5.4a3.2 3.2 0 0 0 0 4.53l2.63 2.62a3.2 3.2 0 0 0 4.53 0l1.38-1.38a1.1 1.1 0 1 1 1.56 1.56l-1.38 1.38a5.4 5.4 0 0 1-7.64 0l-2.63-2.63a5.4 5.4 0 0 1 0-7.64l4.3-4.3Z"
            fill="#FFA116"
          />
          <path
            d="M10.1 13.05h8.2a1.1 1.1 0 1 1 0 2.2h-8.2a1.1 1.1 0 1 1 0-2.2Z"
            fill="#cbd5e1"
          />
        </svg>
      );
    case 'gfg':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M10.8 11.4a3.8 3.8 0 1 0-1.1 2.7l-1.4-1.4a1.8 1.8 0 1 1 0-2.55h3.9v1.25h-1.4ZM13.2 11.4a3.8 3.8 0 1 1 1.1 2.7l1.4-1.4a1.8 1.8 0 1 0 0-2.55h-3.9v1.25h1.4Z"
            fill="#4ADE80"
          />
          <path
            d="M4.5 11.5h6.1v1.8H4.5zM13.4 11.5h6.1v1.8h-6.1z"
            fill="#22C55E"
          />
        </svg>
      );
    case 'coding_ninjas':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill="#F66C3B" fillOpacity="0.18" stroke="#FB923C" strokeWidth="1.6" />
          <path d="M7.5 10.5c1.8-.9 7.2-.9 9 0l-.8 3.3c-2 .8-5.4.8-7.4 0l-.8-3.3Z" fill="#FB923C" />
          <circle cx="10.2" cy="12" r="1" fill="#0f172a" />
          <circle cx="13.8" cy="12" r="1" fill="#0f172a" />
        </svg>
      );
    case 'a2z':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="2.5" y="4.5" width="19" height="15" rx="4" fill="#EF4444" fillOpacity="0.18" stroke="#F87171" strokeWidth="1.6" />
          <text
            x="12"
            y="14.7"
            textAnchor="middle"
            fontSize="7.4"
            fontWeight="900"
            fill="#F87171"
            fontFamily="system-ui, sans-serif"
          >
            A2Z
          </text>
        </svg>
      );
    case 'codechef':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M6.5 14a3.5 3.5 0 0 1 1.4-6.7 4.2 4.2 0 0 1 8.2 0 3.5 3.5 0 0 1 1.4 6.7v3.2a1.3 1.3 0 0 1-1.3 1.3H7.8a1.3 1.3 0 0 1-1.3-1.3V14Z"
            stroke="#C084FC"
            strokeWidth="1.7"
            fill="#C084FC"
            fillOpacity="0.16"
          />
          <line x1="8" y1="15.5" x2="16" y2="15.5" stroke="#C084FC" strokeWidth="1.5" />
        </svg>
      );
    case 'codeforces':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3.5" y="10.5" width="4.2" height="9.5" rx="1" fill="#FACC15" />
          <rect x="9.9" y="4.5" width="4.2" height="15.5" rx="1" fill="#60A5FA" />
          <rect x="16.3" y="12.5" width="4.2" height="7.5" rx="1" fill="#EF4444" />
        </svg>
      );
    case 'hackerrank':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 2.5 20.5 7.25v9.5L12 21.5 3.5 16.75v-9.5L12 2.5Z"
            fill="#2EC866"
            fillOpacity="0.18"
            stroke="#2EC866"
            strokeWidth="1.6"
          />
          <path d="M8.5 8v8M15.5 8v8M8.5 12h7" stroke="#2EC866" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'hackerearth':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="4" fill="#3B82F6" fillOpacity="0.18" stroke="#93C5FD" strokeWidth="1.6" />
          <text
            x="12"
            y="15.2"
            textAnchor="middle"
            fontSize="9"
            fontWeight="900"
            fill="#93C5FD"
            fontFamily="system-ui, sans-serif"
          >
            HE
          </text>
        </svg>
      );
  }
}

export default function PlatformLinkIcons({
  links,
  size = 'sm',
  showProblemId = false,
  prefixLabel,
}: {
  links: ExternalPlatformLink[];
  size?: 'sm' | 'md';
  showProblemId?: boolean;
  prefixLabel?: string;
}) {
  if (!links || links.length === 0) return null;

  const isSmall = size === 'sm';

  return (
    <div
      style={{
        display: 'inline-flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: isSmall ? '5px' : '6px',
        maxWidth: '100%',
        minWidth: 0,
      }}
    >
      {prefixLabel && (
        <span
          style={{
            fontSize: isSmall ? '10px' : '11px',
            fontWeight: 700,
            color: 'var(--text-muted)',
            marginRight: '2px',
          }}
        >
          {prefixLabel}
        </span>
      )}
      {links.map((lnk) => {
        const meta = PLATFORM_LINK_META[lnk.platform];
        const tooltip = `${lnk.label}${lnk.problem_id ? ` (${lnk.problem_id})` : ''}${lnk.title ? ` — ${lnk.title}` : ''}${lnk.premium ? ' (Premium)' : ''}`;
        return (
          <a
            key={`${lnk.platform}:${lnk.url}`}
            href={lnk.url}
            target="_blank"
            rel="noopener noreferrer"
            title={tooltip}
            aria-label={tooltip}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: isSmall ? '4px' : '5px',
              height: isSmall ? '22px' : '26px',
              padding: isSmall ? '0 7px' : '0 9px',
              borderRadius: '6px',
              fontSize: isSmall ? '10px' : '11px',
              fontWeight: 800,
              textDecoration: 'none',
              color: meta.color,
              background: meta.bg,
              border: `1px solid ${meta.border}`,
              whiteSpace: 'nowrap',
              maxWidth: '100%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              flexShrink: 0,
              transition: 'transform 0.15s ease, filter 0.15s ease',
            }}
          >
            <span style={{ display: 'inline-flex', flexShrink: 0 }}>
              <PlatformBrandIcon platform={lnk.platform} size={isSmall ? 12 : 14} />
            </span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {isSmall ? meta.shortLabel : lnk.label}
              {showProblemId && lnk.problem_id ? ` · ${lnk.problem_id}` : ''}
              {lnk.premium ? ' ★' : ''}
            </span>
          </a>
        );
      })}
    </div>
  );
}

