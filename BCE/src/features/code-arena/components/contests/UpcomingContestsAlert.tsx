'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Bell, ExternalLink, Timer, Radio, Calendar, RefreshCw, MoreVertical, X, ChefHat, BarChart3, Code2, Trophy, Globe, Zap, CheckCircle2, AlertCircle, BookOpen, Flame } from 'lucide-react';
import type { UnifiedContest } from '@/app/api/coding/contests/route';
import { loadContestsCache, saveContestsCache, fetchFreshContests } from '@/features/code-arena/lib/contestCache';

export function formatTimeRemaining(targetTimeMs: number): string {
  const diff = Math.max(0, targetTimeMs - Date.now());
  if (diff <= 0) return '00h 00m 00s';

  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((diff % (1000 * 60)) / 1000);

  if (days > 0) {
    return `${days}d ${hours.toString().padStart(2, '0')}h ${minutes.toString().padStart(2, '0')}m`;
  }
  return `${hours.toString().padStart(2, '0')}h ${minutes.toString().padStart(2, '0')}m ${seconds.toString().padStart(2, '0')}s`;
}

interface UpcomingContestsAlertProps {
  initialExpand?: boolean;
}

interface RegistrationState {
  status: 'unverified' | 'pending_verification' | 'verifying' | 'verified' | 'failed';
  registered: boolean;
}

export default function UpcomingContestsAlert({ initialExpand = false }: UpcomingContestsAlertProps) {
  const [isExpanded, setIsExpanded] = useState(initialExpand);
  const [contests, setContests] = useState<UnifiedContest[]>([]);
  const [loading, setLoading] = useState(false);
  const [isBackgroundFetching, setIsBackgroundFetching] = useState(false);
  const [hasFetched, setHasFetched] = useState(false);
  const [isCachedNotice, setIsCachedNotice] = useState(false);
  const [selectedPlatform, setSelectedPlatform] = useState<'ALL' | 'CODECHEF' | 'CODEFORCES' | 'LEETCODE' | 'GEEKSFORGEEKS' | 'CODE360'>('ALL');
  const [registrations, setRegistrations] = useState<Record<string, RegistrationState>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [, setNowTick] = useState(Date.now());
  const initialLoadCompleted = useRef(false);

  // Fetch registrations from database
  const fetchRegistrations = async () => {
    try {
      const res = await fetch('/api/coding/contests/registrations');
      if (res.ok) {
        const json = await res.json();
        const map: Record<string, RegistrationState> = {};
        if (Array.isArray(json.registrations)) {
          json.registrations.forEach((r: any) => {
            map[r.contest_id] = {
              status: r.status || (r.registered ? 'verified' : 'unverified'),
              registered: Boolean(r.registered)
            };
          });
        }
        setRegistrations(map);
      }
    } catch (e) {
      console.warn('Failed to fetch contest registrations from DB:', e);
    }
  };

  /**
   * Main contest loader with 10-minute client-side caching & background revalidation.
   */
  const loadContestsData = async (forceNetwork: boolean = false) => {
    setErrorMessage(null);
    setIsCachedNotice(false);

    // 1. Try reading from client cache first (hydration-safe)
    const cached = loadContestsCache();

    if (cached && !forceNetwork) {
      // Instantly render cached data without waiting for network
      setContests(cached.data);
      setHasFetched(true);

      if (!cached.isStale) {
        // Cache is fresh (<= 10 mins) -> No background fetch needed
        setLoading(false);
        setIsBackgroundFetching(false);
        fetchRegistrations();
        return;
      }

      // Cache is stale (> 10 mins) -> Render stale cards immediately and fetch fresh data in background
      setIsBackgroundFetching(true);
      try {
        const [freshContests] = await Promise.all([
          fetchFreshContests(),
          fetchRegistrations()
        ]);
        setContests(freshContests);
      } catch (err) {
        console.warn('Background revalidation failed, retaining cached contests:', err);
        setIsCachedNotice(true);
      } finally {
        setIsBackgroundFetching(false);
      }
      return;
    }

    // 2. No valid cache found or forceNetwork is true -> Show loading state and fetch
    try {
      setLoading(true);
      const [freshContests] = await Promise.all([
        fetchFreshContests(),
        fetchRegistrations()
      ]);
      setContests(freshContests);
      setHasFetched(true);
    } catch (e: any) {
      console.warn('Failed to fetch upcoming contests:', e);
      if (contests.length > 0) {
        setIsCachedNotice(true);
      } else {
        setErrorMessage('Failed to fetch live contest schedules. Please check your network connection.');
      }
    } finally {
      setLoading(false);
    }
  };

  // Hydration-safe initial check on client mount
  useEffect(() => {
    if (initialLoadCompleted.current) return;
    initialLoadCompleted.current = true;

    // Check if cache exists synchronously on client
    const cached = loadContestsCache();
    if (cached) {
      setContests(cached.data);
      setHasFetched(true);
      if (cached.isStale || initialExpand) {
        loadContestsData(false);
      }
    } else if (initialExpand) {
      loadContestsData(false);
    }
  }, [initialExpand]);

  // Handle clicking "Register Now" - opens official registration page & records intent in DB
  const handleRegisterClick = async (c: UnifiedContest) => {
    window.open(c.registerUrl, '_blank', 'noopener,noreferrer');
    
    // Update local state to pending_verification
    setRegistrations(prev => ({
      ...prev,
      [c.id]: { status: 'pending_verification', registered: false }
    }));

    try {
      await fetch('/api/coding/contests/registrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform: c.platform,
          contestId: c.id,
          status: 'pending_verification',
          endTime: c.endTime
        })
      });
    } catch (e) {
      console.warn('Failed to record registration intent in DB:', e);
    }
  };

  // Handle registration verification
  const handleVerifyRegistration = async (c: UnifiedContest) => {
    setErrorMessage(null);
    setRegistrations(prev => ({
      ...prev,
      [c.id]: { status: 'verifying', registered: false }
    }));

    try {
      const res = await fetch('/api/coding/contests/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform: c.platform,
          contestId: c.id,
          userConfirmed: true,
          endTime: c.endTime
        })
      });

      const json = await res.json();
      if (res.ok && json.registered) {
        setRegistrations(prev => ({
          ...prev,
          [c.id]: { status: 'verified', registered: true }
        }));
      } else {
        setErrorMessage(json.error || `Could not verify registration for ${c.platform}. Please ensure registration is complete.`);
        setRegistrations(prev => ({
          ...prev,
          [c.id]: { status: 'failed', registered: false }
        }));
      }
    } catch (e: any) {
      setErrorMessage(e.message || 'Verification service error. Please try again.');
      setRegistrations(prev => ({
        ...prev,
        [c.id]: { status: 'failed', registered: false }
      }));
    }
  };

  const handleToggle = () => {
    const nextState = !isExpanded;
    setIsExpanded(nextState);
    if (nextState && (!hasFetched || contests.length === 0) && !loading) {
      loadContestsData(false);
    }
  };

  // Update timer tick every second without drift
  useEffect(() => {
    if (!isExpanded) return;
    const timer = setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [isExpanded]);

  const filteredContests = contests.filter((c) => {
    if (selectedPlatform !== 'ALL' && c.platform !== selectedPlatform) return false;
    return true;
  });

  const getPlatformBadge = (platform: string) => {
    switch (platform) {
      case 'CODECHEF':
        return { name: 'CodeChef', icon: <ChefHat size={13} />, color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.15)', border: 'rgba(245, 158, 11, 0.4)' };
      case 'CODEFORCES':
        return { name: 'Codeforces', icon: <BarChart3 size={13} />, color: 'var(--foreground)', bg: 'var(--secondary)', border: 'var(--border)' };
      case 'LEETCODE':
        return { name: 'LeetCode', icon: <Code2 size={13} />, color: 'var(--warning-foreground)', bg: 'var(--warning-subtle)', border: 'var(--warning-border)' };
      case 'GEEKSFORGEEKS':
        return { name: 'GeeksforGeeks', icon: <BookOpen size={13} />, color: 'var(--primary)', bg: 'var(--subtle-green)', border: 'var(--subtle-green-border)' };
      case 'CODE360':
        return { name: 'Code 360', icon: <Flame size={13} />, color: 'var(--warning-foreground)', bg: 'var(--warning-subtle)', border: 'var(--warning-border)' };
      default:
        return { name: platform, icon: <Trophy size={13} />, color: 'var(--foreground)', bg: 'var(--secondary)', border: 'var(--border)' };
    }
  };

  return (
    <div className="upcoming-contests-alert-card" style={{
      background: 'var(--card)',
      border: '1px solid var(--border)',
      borderRadius: 'var(--radius-lg)',
      padding: '16px 20px',
      marginBottom: '20px',
      boxShadow: 'var(--shadow-sm)',
      transition: 'border-color 0.2s ease',
    }}>
      <div 
        onClick={handleToggle}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          cursor: 'pointer',
          userSelect: 'none',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0 }}>
          <div style={{
            width: '36px',
            height: '36px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--subtle-green)',
            border: '1px solid var(--subtle-green-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--primary)',
            flexShrink: 0,
          }}>
            <Bell size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--foreground)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              Upcoming & Live Contests Alert
              {(loading || isBackgroundFetching) && (
                <RefreshCw size={14} className="spin animate-spin" style={{ color: 'var(--primary)' }} />
              )}
            </h3>
            <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--muted-foreground)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {isExpanded ? 'Live countdown timers and contest registration status' : 'Track upcoming contests on Codeforces, LeetCode, CodeChef, GFG & Code 360'}
            </p>
          </div>
        </div>

        {/* Toggle Button */}
        <button
          type="button"
          suppressHydrationWarning
          onClick={(e) => {
            e.stopPropagation();
            handleToggle();
          }}
          aria-label={isExpanded ? 'Close Contests' : 'View Contests'}
          title={isExpanded ? 'Close Contests' : 'View Contests'}
          style={{
            background: isExpanded ? 'var(--destructive-subtle)' : 'var(--secondary)',
            border: isExpanded ? '1px solid var(--destructive-border)' : '1px solid var(--border)',
            borderRadius: 'var(--radius-md)',
            width: '36px',
            height: '36px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: isExpanded ? 'var(--destructive)' : 'var(--foreground)',
            cursor: 'pointer',
            flexShrink: 0,
            transition: 'background-color 0.2s ease, border-color 0.2s ease',
          }}
        >
          {isExpanded ? <X size={18} /> : <MoreVertical size={18} />}
        </button>
      </div>

      {/* Expanded Content Area */}
      {isExpanded && (
        <div style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1px solid var(--border)' }}>
          {/* Subtle Cached Data Notice */}
          {isCachedNotice && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              padding: '8px 12px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--secondary)',
              border: '1px solid var(--border)',
              color: 'var(--muted-foreground)',
              fontSize: '12px',
              marginBottom: '12px',
              fontWeight: 600
            }}>
              <span>Showing recently cached contests (offline fallback)</span>
              <button
                type="button"
                onClick={() => loadContestsData(true)}
                style={{ background: 'none', border: 'none', color: 'var(--primary)', cursor: 'pointer', fontSize: '12px', textDecoration: 'underline', fontWeight: 700 }}
              >
                Retry Network
              </button>
            </div>
          )}

          {/* Error / Verification Toast Banner */}
          {errorMessage && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              padding: '10px 14px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--destructive-subtle)',
              border: '1px solid var(--destructive-border)',
              color: 'var(--destructive)',
              fontSize: '12px',
              marginBottom: '14px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{errorMessage}</span>
              </div>
              <button 
                type="button"
                suppressHydrationWarning
                onClick={() => setErrorMessage(null)} 
                style={{ background: 'none', border: 'none', color: 'var(--destructive)', cursor: 'pointer', fontSize: '14px', fontWeight: 'bold' }}
              >
                ✕
              </button>
            </div>
          )}

          {/* Platform Filter Buttons */}
          <div style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '6px',
            background: 'var(--secondary)',
            padding: '5px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border)',
            marginBottom: '14px',
          }}>
            {(['ALL', 'CODECHEF', 'CODEFORCES', 'LEETCODE', 'GEEKSFORGEEKS', 'CODE360'] as const).map((plt) => (
              <button
                type="button"
                suppressHydrationWarning
                key={plt}
                onClick={() => setSelectedPlatform(plt)}
                style={{
                  padding: '6px 12px',
                  fontSize: '12px',
                  fontWeight: 600,
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  background: selectedPlatform === plt ? 'var(--primary)' : 'transparent',
                  color: selectedPlatform === plt ? 'var(--primary-foreground)' : 'var(--muted-foreground)',
                  cursor: 'pointer',
                  transition: 'background-color 0.15s ease, color 0.15s ease',
                  flex: '1 1 auto',
                  textAlign: 'center',
                }}
              >
                {plt === 'ALL' ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><Globe size={13} /> All</span>
                ) : plt === 'CODECHEF' ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><ChefHat size={13} /> CodeChef</span>
                ) : plt === 'CODEFORCES' ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><BarChart3 size={13} /> Codeforces</span>
                ) : plt === 'LEETCODE' ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><Code2 size={13} /> LeetCode</span>
                ) : plt === 'GEEKSFORGEEKS' ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><BookOpen size={13} /> GFG</span>
                ) : (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><Flame size={13} /> Code 360</span>
                )}
              </button>
            ))}
          </div>

          {/* Contest Cards Grid */}
          {filteredContests.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', background: 'var(--secondary)', borderRadius: 'var(--radius-md)', border: '1px dashed var(--border)' }}>
              {loading ? 'Fetching live contest schedules...' : 'No upcoming contests found for this platform filter.'}
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', gap: '12px' }}>
              {filteredContests.map((c) => {
                const badge = getPlatformBadge(c.platform);
                const now = Date.now();
                const isLive = c.status === 'LIVE' || (now >= c.startTime && now <= c.endTime);
                const isStartingSoon = c.status === 'STARTING_SOON' || (!isLive && c.startTime - now <= 3 * 3600 * 1000);
                
                const regState = registrations[c.id] || { status: 'unverified', registered: false };
                const isVerifiedRegistered = regState.registered && regState.status === 'verified';
                const isPendingVerification = regState.status === 'pending_verification';
                const isVerifying = regState.status === 'verifying';

                return (
                  <div
                    key={c.id}
                    style={{
                      background: isLive ? 'var(--subtle-green)' : 'var(--bg-elevated)',
                      border: isLive ? '1px solid var(--subtle-green-border)' : isStartingSoon ? '1px solid var(--warning-border)' : '1px solid var(--border)',
                      borderRadius: 'var(--radius-md)',
                      padding: '14px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '12px',
                      minWidth: 0,
                      transition: 'border-color 0.2s ease',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '3px 8px',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '11px',
                          fontWeight: 700,
                          background: badge.bg,
                          color: badge.color,
                          border: `1px solid ${badge.border}`,
                        }}>
                          <span>{badge.icon}</span>
                          <span>{badge.name}</span>
                        </span>

                        {isLive ? (
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '11px',
                            fontWeight: 700,
                            color: 'var(--primary)',
                            background: 'var(--subtle-green)',
                            border: '1px solid var(--subtle-green-border)',
                            padding: '2px 8px',
                            borderRadius: 'var(--radius-sm)',
                          }}>
                            <Radio size={12} /> Live Now
                          </span>
                        ) : isStartingSoon ? (
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '11px',
                            fontWeight: 700,
                            color: 'var(--warning-foreground)',
                            background: 'var(--warning-subtle)',
                            border: '1px solid var(--warning-border)',
                            padding: '2px 8px',
                            borderRadius: 'var(--radius-sm)',
                          }}>
                            <Zap size={12} /> Starting Soon
                          </span>
                        ) : (
                          <span style={{ fontSize: '11px', color: 'var(--muted-foreground)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                            <Calendar size={12} /> {new Date(c.startTime).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </span>
                        )}
                      </div>

                      <h4 style={{ margin: '0 0 6px 0', fontSize: '14px', fontWeight: 700, color: 'var(--foreground)', lineHeight: '1.35' }}>
                        {c.title}
                      </h4>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: isLive ? 'var(--primary)' : isStartingSoon ? 'var(--warning-foreground)' : 'var(--muted-foreground)', fontWeight: 700 }}>
                        <Timer size={14} />
                        <span>
                          {isLive ? `Ends in ${formatTimeRemaining(c.endTime)}` : `Starts in ${formatTimeRemaining(c.startTime)}`}
                        </span>
                      </div>
                    </div>

                    {/* Registration Action Buttons */}
                    {isVerifiedRegistered ? (
                      <button
                        type="button"
                        disabled
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          padding: '8px 14px',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'default',
                          background: 'var(--subtle-green)',
                          color: 'var(--primary)',
                          border: '1px solid var(--subtle-green-border)',
                        }}
                      >
                        <CheckCircle2 size={14} /> Registered
                      </button>
                    ) : isVerifying ? (
                      <button
                        type="button"
                        disabled
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          padding: '8px 14px',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '12px',
                          fontWeight: 600,
                          background: 'var(--secondary)',
                          color: 'var(--muted-foreground)',
                          border: '1px solid var(--border)',
                          cursor: 'wait'
                        }}
                      >
                        <RefreshCw size={13} className="animate-spin" /> Verifying...
                      </button>
                    ) : isPendingVerification ? (
                      <button
                        type="button"
                        onClick={() => handleVerifyRegistration(c)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          padding: '8px 14px',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          background: 'var(--warning-subtle)',
                          color: 'var(--warning-foreground)',
                          border: '1px solid var(--warning-border)',
                          transition: 'opacity 0.2s ease',
                        }}
                        title="Click to confirm you completed registration on official site"
                      >
                        <Zap size={13} /> Confirm Registration
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRegisterClick(c)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          padding: '8px 14px',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          background: 'var(--primary)',
                          color: 'var(--primary-foreground)',
                          border: '1px solid var(--primary)',
                          transition: 'background-color 0.2s ease',
                        }}
                      >
                        {isLive ? (
                          <>
                            <Radio size={13} /> Enter Live Contest
                          </>
                        ) : (
                          <>
                            Register Now <ExternalLink size={13} />
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
