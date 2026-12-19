'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { resolvePlatformBrandName } from '@/lib/club-utils';
import './Footer.css';

interface FooterProps {
  companyName?: string;
}

export default function Footer({ companyName: initialCompanyName }: FooterProps) {
  const pathname = usePathname();
  const [companyName, setCompanyName] = useState<string>(initialCompanyName || '');

  useEffect(() => {
    if (initialCompanyName) {
      setCompanyName(initialCompanyName);
      return;
    }

    const fetchCompanyName = async () => {
      try {
        const supabase = createClient();
        const { data } = await supabase
          .from('company_settings')
          .select('company_name')
          .single();

        if (data?.company_name) {
          setCompanyName(data.company_name);
        } else {
          setCompanyName('Debuggerzz');
        }
      } catch (err) {
        setCompanyName('Debuggerzz');
      }
    };

    fetchCompanyName();
  }, [initialCompanyName]);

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
