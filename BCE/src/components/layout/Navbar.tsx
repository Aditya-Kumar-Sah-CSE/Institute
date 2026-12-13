'use client';

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import NotificationBell from './NotificationBell';
import { ThemeToggle } from '@/components/ThemeToggle';
import './Navbar.css';

import type { Profile } from '@/types';
import { SUPER_ADMIN_EMAIL } from '@/lib/constants';
import { getIcon } from '@/lib/icon-mapper';
import { isOptimizableImageUrl, resolvePlatformBrandName, sanitizeClubPhotoUrl } from '@/lib/club-utils';
import { signOut } from '@/features/auth/actions/auth';
import { isAdminRole, isInstructorRole } from '@/lib/role-utils';
import { Menu, ArrowLeft, Smartphone, Monitor, Bot, Sliders, ChevronDown, Lock } from 'lucide-react';

const ITEM_GROUPS: Record<string, string> = {
  'Dashboard': 'Overview',
  'Overview': 'Overview',
  
  'Courses': 'Study',
  'My Courses': 'Study',
  'NPTEL Management': 'Study',
  'Leaderboard': 'Study',
  'Batch Doubts': 'Study',
  'Chat': 'Study',
  'Enrollments': 'Study',
  'Administration': 'Study',
  'Submissions': 'Study',
  'Review Submissions': 'Study',
  'Coding Club': 'Study',
  
  'Code Arena': 'Coding',
  'Coding Sheets': 'Coding',

  'Compiler': 'Compilers & Labs',
  'Node & Python Hub': 'Compilers & Labs',
  'SQL + LaTeX Lab': 'Compilers & Labs',
  'SQL Editor': 'Compilers & Labs',
  'LaTeX Editor': 'Compilers & Labs',
  
  'Mascot Sky Breaker': 'Games',
  'Multiplayer Games': 'Games',
  
  'Notices': 'General',
  'Feedback': 'General',
  'Profile': 'General',
  'Settings': 'General',
  'Super Admin': 'General',
};

const GROUP_ORDER = ['Overview', 'Study', 'Coding', 'Compilers & Labs', 'Games', 'General'];

interface NavbarProps {
  title?: string;
  companyName?: string;
  companyLogo?: string;
  profile?: Profile;
  currentView?: 'student' | 'admin' | 'instructor';
}

export default function Navbar({ title, companyName, companyLogo, profile, currentView = 'student' }: NavbarProps) {
  const [isMenuOpen, setIsMenuOpen] = React.useState(false);
  const [activeGroup, setActiveGroup] = React.useState<string | null>(null);

  const pathname = usePathname();
  const router = useRouter();

  const [mounted, setMounted] = React.useState(false);
  const [canGoBack, setCanGoBack] = React.useState(false);
  const [currentUrl, setCurrentUrl] = React.useState('');

  const displayCompanyName = companyName ? resolvePlatformBrandName(companyName) : undefined;
  const resolvedCompanyLogo = sanitizeClubPhotoUrl(companyLogo, 256);

  const [isLandscape, setIsLandscape] = React.useState(false);
  const [isStandalone, setIsStandalone] = React.useState(false);
  const [battleAiLocked, setBattleAiLocked] = React.useState(false);
  
  React.useEffect(() => {
    setMounted(true);
    if (typeof document !== 'undefined') {
      setBattleAiLocked(document.documentElement.dataset.battleAiLocked === '1');
    }
    const handleAiLock = (ev: Event) => {
      const locked = Boolean((ev as CustomEvent)?.detail?.locked);
      setBattleAiLocked(locked);
    };
    window.addEventListener('bce:battle-ai-lock', handleAiLock);
    return () => window.removeEventListener('bce:battle-ai-lock', handleAiLock);
  }, []);

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      const isStandaloneMode = window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone;
      setIsStandalone(isStandaloneMode);

      if (window.screen?.orientation) {
        setIsLandscape(window.screen.orientation.type.includes('landscape'));
        const handleOrientationChange = () => {
          setIsLandscape(window.screen.orientation.type.includes('landscape'));
        };
        window.screen.orientation.addEventListener('change', handleOrientationChange);
        return () => window.screen.orientation.removeEventListener('change', handleOrientationChange);
      }
    }
  }, []);

  const toggleOrientation = async () => {
    try {
      if (!isLandscape) {
        if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
          try {
            await document.documentElement.requestFullscreen();
          } catch (fsErr) {
            console.warn('Fullscreen request failed:', fsErr);
          }
        }
        
        if (window.screen && window.screen.orientation && 'lock' in window.screen.orientation) {
          try {
            await (window.screen.orientation as any).lock('landscape');
            setIsLandscape(true);
          } catch (lockErr: any) {
            console.warn('Orientation lock failed:', lockErr);
            if (lockErr.name === 'NotSupportedError' || lockErr.name === 'SecurityError') {
              alert('Rotate Display is not supported on this device/browser in this mode.');
            } else {
              alert(`Could not rotate display: ${lockErr.message}`);
            }
          }
        } else {
          alert('Display rotation is not supported by your browser.');
        }
      } else {
        if (window.screen && window.screen.orientation && 'unlock' in window.screen.orientation) {
          try {
            (window.screen.orientation as any).unlock();
          } catch (unlockErr) {
            console.warn('Orientation unlock failed:', unlockErr);
          }
        }
        if (document.fullscreenElement && document.exitFullscreen) {
          try {
            await document.exitFullscreen();
          } catch (fsErr) {
            console.warn('Exit fullscreen failed:', fsErr);
          }
        }
        setIsLandscape(false);
      }
    } catch (e: any) {
      console.error('Unexpected error in toggleOrientation:', e);
      alert(`Unexpected error: ${e.message}`);
    }
  };

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      setCurrentUrl(window.location.pathname + window.location.search);
    }
  }, [pathname]);

  React.useEffect(() => {
    if (!mounted || !currentUrl) return;

    const sessionStack = sessionStorage.getItem('bce:nav-stack');
    let stack: string[] = sessionStack ? JSON.parse(sessionStack) : [];

    const isBack = sessionStorage.getItem('bce:nav-is-back') === 'true';
    sessionStorage.removeItem('bce:nav-is-back');

    if (isBack) {
      setCanGoBack(stack.length > 1);
    } else {
      if (stack.length === 0 || stack[stack.length - 1] !== currentUrl) {
        stack.push(currentUrl);
        if (stack.length > 50) stack.shift();
        sessionStorage.setItem('bce:nav-stack', JSON.stringify(stack));
      }
      setCanGoBack(stack.length > 1);
    }
  }, [currentUrl, mounted]);

  const handleBack = () => {
    if (typeof window === 'undefined') return;

    const sessionStack = sessionStorage.getItem('bce:nav-stack');
    let stack: string[] = sessionStack ? JSON.parse(sessionStack) : [];

    if (stack.length > 1) {
      stack.pop();
      const prevUrl = stack[stack.length - 1];
      
      sessionStorage.setItem('bce:nav-stack', JSON.stringify(stack));
      sessionStorage.setItem('bce:nav-is-back', 'true');
      
      router.push(prevUrl);
    }
  };
  const pageTitle = title || (pathname === '/dashboard' ? 'Dashboard' : 
                    pathname.startsWith('/admin') ? 'Admin Panel' :
                    pathname.startsWith('/courses') ? 'Courses' : 
                    pathname.startsWith('/leaderboard') ? 'Leaderboard' :
                    pathname.startsWith('/profile') ? 'Profile' : '');

  // Logo always redirects to public landing page
  const homeLink = '/';

  // Build role switchers (Panels)
  const panelItems: { href: string; label: string; icon: string; style?: React.CSSProperties }[] = [];
  const isPlatformOwner = profile?.email?.trim().toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() || (profile?.role as string) === 'super_admin';
  const isAdminUser = isAdminRole(profile?.role) || isPlatformOwner;
  const isInstructorUser = isInstructorRole(profile?.role) || isPlatformOwner;

  if (profile) {
    if (isPlatformOwner) {
      panelItems.push({ href: '/super-admin', label: 'Super Admin Panel', icon: 'Admin', style: { color: 'var(--warning-foreground)', fontWeight: '700' } });
    }
    if (currentView !== 'student') {
      panelItems.push({ href: '/dashboard', label: 'Student View', icon: 'Dashboard' });
    }
    if (currentView !== 'admin' && isAdminUser) {
      const label = (profile.role as string)?.toLowerCase().includes('developer') || isPlatformOwner ? 'Developer Panel' : 'Admin Panel';
      panelItems.push({ href: '/admin', label, icon: 'Admin' });
    }
    if (currentView !== 'instructor' && isInstructorUser) {
      panelItems.push({ href: '/instructor', label: 'Instructor Panel', icon: 'Instructors' });
    }
  }

  // Build normal menu items
  const menuItems: { href: string; label: string; icon: string }[] = [];
  if (profile) {
    if (currentView === 'admin') {
      menuItems.push({ href: '/admin/nptel', label: 'NPTEL Management', icon: 'Courses' });
      menuItems.push({ href: '/admin/enrollments', label: 'Enrollments', icon: 'Enrollments' });
      menuItems.push({ href: '/admin/coding-club', label: 'Coding Club', icon: 'Award' });
      if (profile.email === SUPER_ADMIN_EMAIL) {
        menuItems.push({ href: '/admin/feedback', label: 'Feedback', icon: 'Feedback' });
      }
      menuItems.push({ href: '/leaderboard', label: 'Leaderboard', icon: 'Leaderboard' });
      menuItems.push({ href: '/doubts', label: 'Batch Doubts', icon: 'Doubts' });
      menuItems.push({ href: '/admin/notices', label: 'Notices', icon: 'Notices' });
    } else if (currentView === 'instructor') {
      menuItems.push({ href: '/admin/nptel', label: 'NPTEL Management', icon: 'Courses' });
      menuItems.push({ href: '/instructor/enrollments', label: 'Enrollments', icon: 'Enrollments' });
      menuItems.push({ href: '/leaderboard', label: 'Leaderboard', icon: 'Leaderboard' });
      menuItems.push({ href: '/instructor/notices', label: 'Notices', icon: 'Notices' });
    } else {
      // Student View
      menuItems.push({ href: '/notices', label: 'Notices', icon: 'Notices' });
    }

    // Common items (always present in mobile menu)
    menuItems.push({ href: '/code-arena', label: 'Code Arena', icon: 'Code' });
    menuItems.push({ href: '/code-arena/sheets', label: 'Coding Sheets', icon: 'Submissions' });
    menuItems.push({ href: '/code-arena/game', label: 'Mascot Sky Breaker', icon: 'Game' });
    menuItems.push({ href: '/games', label: 'Multiplayer Games', icon: 'Game' });
    menuItems.push({ href: '/dashboard/sql-editor', label: 'SQL Editor', icon: 'Database' });
    menuItems.push({ href: '/code-arena/compiler', label: 'Compiler', icon: 'Code' });
    menuItems.push({ href: '/node', label: 'Node & Python Hub', icon: 'Code' });
    menuItems.push({ href: '/lab', label: 'SQL + LaTeX Lab', icon: 'Database' });
    menuItems.push({ href: '/latex-editor', label: 'LaTeX Editor', icon: 'LaTeX' });
    menuItems.push({ href: '/courses', label: 'Courses', icon: 'Courses' });
    menuItems.push({ href: '/profile', label: 'Profile', icon: 'Profile' });
    menuItems.push({ href: '/settings', label: 'Settings', icon: 'Settings' });
  }

  return (
    <header className="dashboard-navbar" style={{ padding: '0 var(--space-md)' }} suppressHydrationWarning>
      <div className="navbar-left" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
        {mounted && canGoBack && (
          <button
            type="button"
            onClick={handleBack}
            className="navbar-back-btn desktop-only hidden md:flex"
            title="Go to previous page"
          >
            <ArrowLeft size={14} /> Back
          </button>
        )}

        {displayCompanyName && (
          <Link href={homeLink} className="company-branding-nav" style={{ padding: '0', display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
            {resolvedCompanyLogo ? (
              <Image unoptimized={!isOptimizableImageUrl(resolvedCompanyLogo)} src={resolvedCompanyLogo} alt={displayCompanyName} width={32} height={32} sizes="32px" className="company-nav-logo" style={{ width: '32px', height: '32px', objectFit: 'cover', borderRadius: '9999px' }} priority />
            ) : (
              <Image src="/icon-192x192.png" alt={displayCompanyName} width={32} height={32} sizes="32px" className="company-nav-logo" style={{ width: '32px', height: '32px', objectFit: 'cover', borderRadius: '9999px' }} priority />
            )}
            {/* Desktop only company name */}
            <span className="company-nav-name desktop-only hidden md:block" style={{ fontWeight: 'bold' }}>{displayCompanyName}</span>
          </Link>
        )}
        <h1 className="navbar-title desktop-only hidden md:block" style={{ marginLeft: 'var(--space-xs)' }}>{pageTitle}</h1>
      </div>

      <div className="navbar-center mobile-only md:hidden">
        {/* Hidden on mobile view per optimization */}
      </div>

      <div className="navbar-right" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
        {profile && (
          <div className="desktop-agent-buttons" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button 
              type="button"
              onClick={() => window.dispatchEvent(new Event('toggleSidebar'))}
              className="nav-toggle-sidebar-btn desktop-only-btn"
              style={{ padding: '6px', background: 'none', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              title="Toggle Menu Sidebar"
            >
              <Menu size={20} />
            </button>

            <button
              type="button"
              className={`nav-agent-btn ${battleAiLocked ? 'nav-agent-btn--locked' : ''}`}
              disabled={battleAiLocked}
              aria-disabled={battleAiLocked}
              aria-label={battleAiLocked ? 'Debuggerzz AI is disabled during live battles.' : 'Open Debuggerzz AI'}
              data-testid="navbar-debuggerzz-ai-btn"
              onClick={() => {
                if (battleAiLocked) return;
                window.dispatchEvent(new Event('toggleSmartAgentDrawer'));
              }}
              title={battleAiLocked ? 'Debuggerzz AI is disabled during live battles.' : 'Open Debuggerzz AI'}
            >
              {battleAiLocked ? <Lock size={14} aria-hidden="true" /> : <Bot size={14} aria-hidden="true" />}
              <span>Debuggerzz AI</span>
            </button>

            <div className="theme-toggle-nav-item">
              <ThemeToggle />
            </div>


          </div>
        )}

        {/* Notification Bell */}
        {profile && (
          <NotificationBell userId={profile.id} />
        )}

        {/* Hamburger Menu (Mobile Only) */}
        {profile && (
          <div className="mobile-menu-container">
            <button type="button" className="hamburger-btn" onClick={() => setIsMenuOpen(!isMenuOpen)}>
              ☰
            </button>
            {isMenuOpen && (
              <div className="mobile-dropdown">
                {/* Panels Switchers */}
                {panelItems.length > 0 && (
                  <>
                    <div className="mobile-group-title" style={{ marginTop: 0 }}>Panels</div>
                    {panelItems.map((item) => (
                      <Link 
                        key={item.href} 
                        href={item.href} 
                        onClick={() => setIsMenuOpen(false)} 
                        style={item.style}
                      >
                        {getIcon(item.icon, { size: 16, className: 'mobile-nav-icon' })} {item.label}
                      </Link>
                    ))}
                  </>
                )}

                {/* Grouped menu items */}
                {GROUP_ORDER.map((groupName, idx) => {
                  const itemsInGroup = menuItems.filter(item => (ITEM_GROUPS[item.label] || 'General') === groupName);
                  if (itemsInGroup.length === 0) return null;
                  const isGroupOpen = groupName === 'Overview' || activeGroup === groupName;

                  return (
                    <React.Fragment key={groupName}>
                      {(idx > 0 || panelItems.length > 0) && <div className="mobile-divider" />}
                      {groupName === 'Overview' ? (
                        <div className="mobile-group-title">{groupName}</div>
                      ) : (
                        <button
                          type="button"
                          className="mobile-group-title mobile-group-toggle"
                          aria-expanded={isGroupOpen}
                          onClick={() => setActiveGroup(current => (current === groupName ? null : groupName))}
                        >
                          {groupName}
                          <ChevronDown size={15} style={{ transform: isGroupOpen ? 'rotate(0deg)' : 'rotate(-90deg)', transition: 'transform 200ms ease' }} />
                        </button>
                      )}
                      {groupName === 'Overview' ? (
                        itemsInGroup.map((item) => (
                          <Link
                            key={item.href}
                            href={item.href}
                            onClick={() => setIsMenuOpen(false)}
                          >
                            {getIcon(item.icon, { size: 16, className: 'mobile-nav-icon' })} {item.label}
                          </Link>
                        ))
                      ) : (
                        <div className={`mobile-accordion-panel ${isGroupOpen ? 'is-open' : ''}`} aria-hidden={!isGroupOpen}>
                          <div className="mobile-accordion-inner">
                            {itemsInGroup.map((item) => (
                              <Link
                                key={item.href}
                                href={item.href}
                                onClick={() => setIsMenuOpen(false)}
                                tabIndex={isGroupOpen ? undefined : -1}
                              >
                                {getIcon(item.icon, { size: 16, className: 'mobile-nav-icon' })} {item.label}
                              </Link>
                            ))}
                          </div>
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
                
                {/* Mobile Theme Toggle Item */}
                <div className="mobile-divider" />
                {battleAiLocked && (
                  <div
                    className="mobile-ai-locked-banner"
                    title="Debuggerzz AI is disabled during live battles."
                    aria-label="Debuggerzz AI is disabled during live battles."
                  >
                    <Lock size={14} aria-hidden="true" />
                    <span>Debuggerzz AI is disabled during live battles.</span>
                  </div>
                )}
                <div className="mobile-theme-toggle mobile-theme-toggle-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--foreground)', fontWeight: 600, fontSize: '13px' }}>
                    <Sliders size={15} style={{ color: 'var(--primary)' }} />
                    <span>Theme Mode</span>
                  </div>
                  <ThemeToggle />
                </div>

                {isStandalone && (
                  <>
                    <div className="mobile-divider" />
                    <button type="button" onClick={toggleOrientation} className="mobile-logout-btn" style={{ marginBottom: '4px', color: 'var(--foreground)' }}>
                      {isLandscape ? <Monitor size={16} className="mobile-nav-icon" /> : <Smartphone size={16} className="mobile-nav-icon" />} Rotate Display
                    </button>
                  </>
                )}

                <form action={signOut} style={{ margin: 0, width: '100%' }}>
                  <button type="submit" className="mobile-logout-btn">
                    {getIcon('Logout', { size: 16, className: 'mobile-nav-icon' })} Logout
                  </button>
                </form>
              </div>
            )}
          </div>
        )}
      </div>

    </header>
  );
}
