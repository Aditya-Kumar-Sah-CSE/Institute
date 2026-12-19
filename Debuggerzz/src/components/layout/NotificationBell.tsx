'use client';

import React, { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { markNotificationAsRead, markAllNotificationsAsRead } from '@/features/notifications/actions/notifications';
import './NotificationBell.css';

interface Notification {
  id: string;
  user_id: string;
  type: string;
  message: string;
  link: string;
  is_read: boolean;
  created_at: string;
}

export default function NotificationBell({ userId }: { userId: string }) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sb = createClient();
    let active = true;
    let channel: ReturnType<typeof sb.channel> | null = null;
    let deferredTimer: number | null = null;

    const cleanupChannel = () => {
      if (channel) {
        sb.removeChannel(channel);
        channel = null;
      }
    };

    const subscribeNotifications = () => {
      if (!active || channel) return;
      channel = sb
        .channel(`public:notifications:user_id=eq.${userId}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
          (payload) => {
            setNotifications((prev) => [payload.new as Notification, ...prev]);
          }
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
          (payload) => {
            setNotifications((prev) =>
              prev.map(n => n.id === payload.new.id ? payload.new as Notification : n)
            );
          }
        )
        .subscribe();
    };

    const fetchNotifications = async () => {
      const { data } = await sb
        .from('notifications')
        .select('id, user_id, type, message, link, is_read, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(20);

      if (active && data) setNotifications(data);
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let fetchIdleId: number | null = null;
    if (typeof win.requestIdleCallback === 'function') {
      fetchIdleId = win.requestIdleCallback(() => void fetchNotifications(), { timeout: 1500 });
    } else {
      void fetchNotifications();
    }
    deferredTimer = window.setTimeout(subscribeNotifications, 900);

    const handlePageHide = () => cleanupChannel();
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted && active) {
        subscribeNotifications();
      }
    };

    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      active = false;
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      if (fetchIdleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(fetchIdleId);
      }
      if (deferredTimer !== null) window.clearTimeout(deferredTimer);
      cleanupChannel();
    };
  }, [userId]);

  // Click outside to close
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const unreadCount = notifications.filter(n => !n.is_read).length;

  // Sync with PWA App Badge
  useEffect(() => {
    if (typeof window !== 'undefined' && 'setAppBadge' in navigator && typeof navigator.setAppBadge === 'function') {
      if (unreadCount > 0) {
        navigator.setAppBadge(unreadCount).catch(() => {});
      } else {
        if ('clearAppBadge' in navigator && typeof navigator.clearAppBadge === 'function') {
          navigator.clearAppBadge().catch(() => {});
        }
      }
    }
  }, [unreadCount]);

  const handleNotificationClick = async (id: string, link: string) => {
    setIsOpen(false);
    await markNotificationAsRead(id);
    // State is optimistically updated or updated via realtime
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: true } : n));
  };

  const handleMarkAllRead = async () => {
    await markAllNotificationsAsRead(userId);
    setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
  };

  return (
    <div className="notification-bell-container" ref={dropdownRef}>
      <button suppressHydrationWarning className="bell-btn" onClick={() => setIsOpen(!isOpen)}>
        🔔
        {unreadCount > 0 && <span className="notification-badge">{unreadCount > 9 ? '9+' : unreadCount}</span>}
      </button>

      {isOpen && (
        <div className="notification-dropdown">
          <div className="notification-header">
            <h3>Notifications</h3>
            {unreadCount > 0 && (
              <button className="mark-all-btn" onClick={handleMarkAllRead}>
                Mark all as read
              </button>
            )}
          </div>
          <div className="notification-list">
            {notifications.length === 0 ? (
              <div className="notification-empty">No notifications yet.</div>
            ) : (
              <>
                {(showAll ? notifications : notifications.slice(0, 5)).map((n) => (
                  <Link 
                    key={n.id} 
                    href={n.link || '#'} 
                    className={`notification-item ${n.is_read ? 'read' : 'unread'}`}
                    onClick={() => handleNotificationClick(n.id, n.link || '#')}
                  >
                    <div className="notification-icon">
                      {n.type === 'reply' ? '💬' : 
                       n.type === 'upvote' ? '👍' : 
                       n.type === 'notice' ? '📢' : '🔔'}
                    </div>
                    <div className="notification-content">
                      <p>{n.message}</p>
                      <span suppressHydrationWarning className="notification-time">
                        {new Date(n.created_at).toLocaleDateString()} {new Date(n.created_at).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                      </span>
                    </div>
                    {!n.is_read && <div className="unread-dot"></div>}
                  </Link>
                ))}
                {!showAll && notifications.length > 5 && (
                  <button 
                    onClick={(e) => {
                      e.preventDefault();
                      setShowAll(true);
                    }}
                    style={{
                      width: '100%',
                      padding: '12px',
                      background: 'transparent',
                      borderBottom: 'none',
                      borderLeft: 'none',
                      borderRight: 'none',
                      borderTop: '1px solid var(--glass-border)',
                      color: 'var(--primary)',
                      cursor: 'pointer',
                      fontWeight: 'bold',
                      fontSize: 'var(--text-sm)'
                    }}
                  >
                    Read more
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
