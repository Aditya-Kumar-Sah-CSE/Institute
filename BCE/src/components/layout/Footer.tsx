'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { resolvePlatformBrandName } from '@/lib/club-utils';
import './Footer.css';

interface FooterProps {
  companyName?: string;
}

export default function Footer({ companyName }: FooterProps) {
  const pathname = usePathname();

  // Hide footer on chat and code-arena to give full height to IDE/conversation interface with no bottom gap
  if (pathname?.includes('/chat') || pathname?.includes('/code-arena')) {
    return null;
  }

  const displayName = resolvePlatformBrandName(companyName);

  return (
    <footer className="app-global-footer">
      <div className="app-global-footer-container">
        <p className="app-global-footer-text">
          All rights are reserved @{displayName}
        </p>
      </div>
    </footer>
  );
}
