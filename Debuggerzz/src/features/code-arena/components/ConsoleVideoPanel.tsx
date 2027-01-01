'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  LoaderCircle,
  Maximize2,
  Minus,
  PlayCircle,
  Plus,
  Search,
} from 'lucide-react';
import { buildProblemVideoViewerPath, parseYouTubeVideoUrl } from '../utils/youtube';
import './ConsoleVideoPanel.css';

const VIDEO_HEIGHT_STORAGE_KEY = 'bce:video-player-height';
const MIN_VIDEO_HEIGHT = 180;
const MAX_VIDEO_HEIGHT = 680;
const DEFAULT_VIDEO_HEIGHT = 280;

function clampHeight(h: number): number {
  return Math.max(MIN_VIDEO_HEIGHT, Math.min(MAX_VIDEO_HEIGHT, Math.round(h)));
}

export interface ConsoleVideoPanelProps {
  problemId: string;
  problemTitle: string;
  youtubeUrl?: string | null;
  sheetId?: string | null;
  onExpandContainer?: () => void;
}

export default function ConsoleVideoPanel({
  problemId,
  problemTitle,
  youtubeUrl,
  sheetId,
  onExpandContainer,
}: ConsoleVideoPanelProps) {
  const [playerHeight, setPlayerHeight] = useState<number>(DEFAULT_VIDEO_HEIGHT);
  const [isDragging, setIsDragging] = useState(false);
  const [isFrameLoading, setIsFrameLoading] = useState(true);
  const [frameFailed, setFrameFailed] = useState(false);
  const [popupBlocked, setPopupBlocked] = useState(false);

  const heightRef = useRef(playerHeight);
  const dragStartRef = useRef<{ y: number; height: number; pointerId: number } | null>(null);

  useEffect(() => {
    heightRef.current = playerHeight;
  }, [playerHeight]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIDEO_HEIGHT_STORAGE_KEY);
      if (saved) {
        const parsed = Number.parseFloat(saved);
        if (Number.isFinite(parsed)) {
          setPlayerHeight(clampHeight(parsed));
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const parsedVideo = useMemo(() => parseYouTubeVideoUrl(youtubeUrl), [youtubeUrl]);
  const viewerUrl = useMemo(
    () => buildProblemVideoViewerPath(problemId, sheetId),
    [problemId, sheetId]
  );
  const isLocalProblem = String(problemId || '').startsWith('local-');

  // Reset transient state cleanly when problem or video URL changes.
  useEffect(() => {
    setIsFrameLoading(Boolean(parsedVideo));
    setFrameFailed(false);
    setPopupBlocked(false);
  }, [problemId, parsedVideo?.videoId]);

  const persistHeight = (h: number) => {
    try {
      window.localStorage.setItem(VIDEO_HEIGHT_STORAGE_KEY, String(h));
    } catch {
      // Ignore storage errors
    }
  };

  const adjustHeight = (delta: number) => {
    const next = clampHeight(heightRef.current + delta);
    setPlayerHeight(next);
    persistHeight(next);
    if (delta > 0) onExpandContainer?.();
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragStartRef.current = { y: e.clientY, height: heightRef.current, pointerId: e.pointerId };
    setIsDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start || e.pointerId !== start.pointerId) return;
      const next = clampHeight(start.height + (e.clientY - start.y));
      setPlayerHeight(next);
    };
    const onUp = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start || e.pointerId !== start.pointerId) return;
      dragStartRef.current = null;
      setIsDragging(false);
      persistHeight(heightRef.current);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [isDragging]);

  const handleOpenInNewTab = () => {
    const targetUrl = isLocalProblem && parsedVideo ? parsedVideo.watchUrl : viewerUrl;
    const popup = window.open(targetUrl, '_blank', 'noopener,noreferrer');
    if (!popup) {
      setPopupBlocked(true);
    } else {
      setPopupBlocked(false);
    }
  };

  if (!parsedVideo) {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(problemTitle || 'DSA solution')}`;
    return (
      <div className="cvp-empty" role="status">
        <PlayCircle size={26} style={{ opacity: 0.7 }} aria-hidden="true" />
        <p className="cvp-empty-title">No video solution available</p>
        <p className="cvp-empty-sub">This problem does not have a linked walkthrough video yet.</p>
        <a href={searchUrl} target="_blank" rel="noopener noreferrer" className="cvp-btn">
          <Search size={12} aria-hidden="true" />
          Search YouTube
        </a>
      </div>
    );
  }

  const expandTargetUrl = isLocalProblem ? parsedVideo.watchUrl : viewerUrl;

  return (
    <div className="cvp-root">
      <div className="cvp-toolbar">
        <span className="cvp-title-wrap" title={problemTitle}>
          <PlayCircle size={14} style={{ color: 'var(--primary, #22c55e)', flexShrink: 0 }} aria-hidden="true" />
          <span className="cvp-title-text">{problemTitle}</span>
        </span>

        <div className="cvp-actions">
          <button
            type="button"
            className="cvp-btn"
            onClick={() => adjustHeight(-50)}
            disabled={playerHeight <= MIN_VIDEO_HEIGHT}
            title="Decrease video height"
            aria-label="Decrease video height"
          >
            <Minus size={12} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="cvp-btn"
            onClick={() => adjustHeight(50)}
            disabled={playerHeight >= MAX_VIDEO_HEIGHT}
            title="Increase video height"
            aria-label="Increase video height"
          >
            <Plus size={12} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="cvp-btn cvp-btn-expand"
            onClick={handleOpenInNewTab}
            title="Open video in a dedicated browser tab while keeping the editor open"
          >
            <Maximize2 size={12} aria-hidden="true" />
            <span>Open in New Tab</span>
          </button>
          <a
            href={parsedVideo.watchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="cvp-btn"
            title="Watch directly on YouTube"
            aria-label="Watch directly on YouTube"
          >
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        </div>
      </div>

      {popupBlocked && (
        <div className="cvp-notice" role="alert">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <AlertTriangle size={13} style={{ color: '#eab308', flexShrink: 0 }} aria-hidden="true" />
            Browser blocked the new tab.
          </span>
          <a href={expandTargetUrl} target="_blank" rel="noopener noreferrer" onClick={() => setPopupBlocked(false)}>
            Open Video Viewer →
          </a>
        </div>
      )}

      {frameFailed ? (
        <div className="cvp-empty" role="alert">
          <AlertTriangle size={22} style={{ color: '#eab308' }} aria-hidden="true" />
          <p className="cvp-empty-title">Video preview failed to load</p>
          <a href={parsedVideo.watchUrl} target="_blank" rel="noopener noreferrer" className="cvp-btn cvp-btn-expand">
            <ExternalLink size={12} aria-hidden="true" />
            Watch on YouTube
          </a>
        </div>
      ) : (
        <>
          <div className="cvp-stage">
            <div
              className="cvp-frame-box"
              style={{
                width: `min(100%, ${Math.round((playerHeight * 16) / 9)}px)`,
                maxHeight: `${playerHeight}px`,
              }}
            >
              {isFrameLoading && (
                <div className="cvp-loading" aria-hidden="true">
                  <LoaderCircle size={15} className="animate-spin" />
                  Loading video...
                </div>
              )}
              <iframe
                key={`${problemId}:${parsedVideo.videoId}`}
                className="cvp-iframe"
                src={parsedVideo.embedUrl}
                title={`Video Solution: ${problemTitle}`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                allowFullScreen
                loading="lazy"
                referrerPolicy="strict-origin-when-cross-origin"
                onLoad={() => setIsFrameLoading(false)}
                onError={() => {
                  setIsFrameLoading(false);
                  setFrameFailed(true);
                }}
              />
            </div>
          </div>

          <div
            className={`cvp-resizer${isDragging ? ' is-dragging' : ''}`}
            role="separator"
            aria-orientation="horizontal"
            aria-label="Drag to resize video player height"
            title="Drag up or down to resize video height"
            onPointerDown={handleResizePointerDown}
          >
            <div className="cvp-resizer-pill" />
          </div>
        </>
      )}
    </div>
  );
}

