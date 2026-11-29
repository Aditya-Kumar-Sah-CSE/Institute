'use client';

import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import NextImage from 'next/image';
import { 
  Image as ImageIcon, Type, X, Loader2, Check, Palette, 
  Bold, Italic, Underline, AlignLeft, AlignCenter, AlignRight, Type as FontIcon 
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { createStorySignedUploadUrl, uploadStoryMedia, createStoryItem } from '@/features/stories/actions/stories';
import { compressImageFile, extractVideoThumbnail } from '@/lib/media-compression';

interface StoryComposerSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onStoryAdded: () => void;
}

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime'];
const MAX_VIDEO_SIZE_MB = 50;
const MAX_IMAGE_SIZE_MB = 25;

const TEXT_BG_GRADIENTS = [
  'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
  'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)',
  'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)',
  'linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)',
  'linear-gradient(135deg, #fa709a 0%, #fee140 100%)',
  'linear-gradient(135deg, #a18cd1 0%, #fbc2eb 100%)',
  'linear-gradient(135deg, #0f172a 0%, #1e3a5f 100%)',
  'linear-gradient(135deg, #1a1a1a 0%, #3d0025 100%)',
];

const FONT_OPTIONS = [
  { label: 'Sans', family: 'Inter, system-ui, sans-serif' },
  { label: 'Serif', family: 'Georgia, "Times New Roman", serif' },
  { label: 'Mono', family: '"Courier New", Courier, monospace' },
  { label: 'Cursive', family: '"Brush Script MT", "Caveat", cursive' },
  { label: 'Impact', family: 'Impact, "Arial Black", sans-serif' },
  { label: 'Comic', family: '"Comic Sans MS", "Chalkboard SE", sans-serif' }
];

const TEXT_COLORS = [
  '#ffffff', // White
  '#ffee00', // Neon Yellow
  '#00f0ff', // Neon Cyan
  '#ff007f', // Neon Pink
  '#39ff14', // Neon Lime
  '#ffd700', // Gold
  '#000000', // Pitch Black
];

const FONT_SIZES = [
  { label: 'S', size: '1.2rem' },
  { label: 'M', size: '1.5rem' },
  { label: 'L', size: '1.9rem' },
  { label: 'XL', size: '2.4rem' },
];

interface MediaDraft {
  id: string;
  file: File;
  previewUrl: string;
  thumbPreviewUrl?: string | null;
  thumbnailFile?: File | null;
  caption: string;
  type: string;
}

interface TextDraft {
  id: string;
  text: string;
  bg: string;
  font: string;
  textColor: string;
  isBold: boolean;
  isItalic: boolean;
  isUnderline: boolean;
  textAlign: 'left' | 'center' | 'right';
  fontSize: string;
}

type Mode = 'choose' | 'gallery' | 'gallery_preview' | 'text';

export default function StoryComposerSheet({ isOpen, onClose, onStoryAdded }: StoryComposerSheetProps) {
  const [mode, setMode] = useState<Mode>('choose');
  const [isUploading, setIsUploading] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number }>({ current: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);
  
  // Multi-media queue state
  const [mediaDrafts, setMediaDrafts] = useState<MediaDraft[]>([]);
  const [activeMediaIndex, setActiveMediaIndex] = useState(0);

  // Multi-text status queue state
  const [textContent, setTextContent] = useState('');
  const [selectedBg, setSelectedBg] = useState(0);
  const [selectedFont, setSelectedFont] = useState(0);
  const [selectedTextColor, setSelectedTextColor] = useState('#ffffff');
  const [isBold, setIsBold] = useState(true);
  const [isItalic, setIsItalic] = useState(false);
  const [isUnderline, setIsUnderline] = useState(false);
  const [textAlign, setTextAlign] = useState<'left' | 'center' | 'right'>('center');
  const [selectedSize, setSelectedSize] = useState(2); // Default 'L'
  const [textDrafts, setTextDrafts] = useState<TextDraft[]>([]);
  
  const fileInputRef = useRef<HTMLInputElement>(null);

  const mediaDraftsRef = useRef<MediaDraft[]>([]);
  useEffect(() => {
    mediaDraftsRef.current = mediaDrafts;
  }, [mediaDrafts]);

  useEffect(() => {
    setIsMounted(true);
    return () => {
      mediaDraftsRef.current.forEach((d) => {
        URL.revokeObjectURL(d.previewUrl);
        if (d.thumbPreviewUrl) URL.revokeObjectURL(d.thumbPreviewUrl);
      });
    };
  }, []);

  const revokeDraftUrls = (draft: MediaDraft) => {
    URL.revokeObjectURL(draft.previewUrl);
    if (draft.thumbPreviewUrl) URL.revokeObjectURL(draft.thumbPreviewUrl);
  };

  const handleClose = () => {
    if (isUploading) return;
    mediaDrafts.forEach(revokeDraftUrls);
    setMode('choose');
    setTextContent('');
    setError(null);
    setMediaDrafts([]);
    setTextDrafts([]);
    setActiveMediaIndex(0);
    onClose();
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setError(null);

    const newDrafts: MediaDraft[] = [];
    for (const file of files) {
      if (!ALLOWED_TYPES.includes(file.type)) {
        setError(`File type "${file.type}" is not supported.`);
        return;
      }
      const isVideo = file.type.startsWith('video/');
      const limitMb = isVideo ? MAX_VIDEO_SIZE_MB : MAX_IMAGE_SIZE_MB;
      if (file.size > limitMb * 1024 * 1024) {
        setError(`File "${file.name}" is too large. Maximum is ${limitMb}MB.`);
        return;
      }

      if (isVideo) {
        const thumbFile = await extractVideoThumbnail(file, 540);
        newDrafts.push({
          id: Math.random().toString(36).substring(2, 9),
          file,
          previewUrl: URL.createObjectURL(file),
          thumbnailFile: thumbFile,
          thumbPreviewUrl: thumbFile ? URL.createObjectURL(thumbFile) : null,
          caption: '',
          type: 'video',
        });
      } else {
        newDrafts.push({
          id: Math.random().toString(36).substring(2, 9),
          file,
          previewUrl: URL.createObjectURL(file),
          caption: '',
          type: 'image',
        });
      }
    }

    setMediaDrafts(prev => [...prev, ...newDrafts]);
    setMode('gallery_preview');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRemoveMedia = (id: string) => {
    setMediaDrafts(prev => {
      const removed = prev.find(m => m.id === id);
      if (removed) revokeDraftUrls(removed);
      const filtered = prev.filter(m => m.id !== id);
      if (filtered.length === 0) setMode('choose');
      return filtered;
    });
    if (activeMediaIndex >= mediaDrafts.length - 1) {
      setActiveMediaIndex(Math.max(0, mediaDrafts.length - 2));
    }
  };

  const handleUpdateMediaCaption = (id: string, caption: string) => {
    setMediaDrafts(prev => prev.map(m => m.id === id ? { ...m, caption } : m));
  };

  const uploadMediaDirectOrFallback = async (
    supabase: ReturnType<typeof createClient>,
    fileToUpload: File
  ): Promise<{ url: string; mediaType: 'image' | 'video' | 'text' }> => {
    try {
      const signed = await createStorySignedUploadUrl({
        filename: fileToUpload.name,
        mimeType: fileToUpload.type || 'application/octet-stream',
        fileSize: fileToUpload.size,
      });

      const { error: signedUploadErr } = await supabase.storage
        .from('story_media')
        .uploadToSignedUrl(signed.path, signed.token, fileToUpload, {
          contentType: fileToUpload.type || 'application/octet-stream',
          cacheControl: '31536000',
          upsert: true,
        });

      if (signedUploadErr) {
        throw new Error(signedUploadErr.message);
      }

      return { url: signed.publicUrl, mediaType: signed.mediaType };
    } catch (directErr) {
      // Fallback to server action only when payload stays safely under Next.js 5MB body limit
      if (fileToUpload.size <= 4 * 1024 * 1024) {
        const formData = new FormData();
        formData.append('file', fileToUpload);
        const uploadRes = await uploadStoryMedia(formData);
        if (uploadRes?.url) {
          return { url: uploadRes.url, mediaType: uploadRes.mediaType };
        }
      }
      throw directErr;
    }
  };

  const handlePostAllMedia = async () => {
    if (!mediaDrafts.length || isUploading) return;
    setError(null);
    setIsUploading(true);
    setUploadProgress({ current: 0, total: mediaDrafts.length });

    try {
      const supabase = createClient();
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) throw new Error('Not authenticated');

      for (let i = 0; i < mediaDrafts.length; i++) {
        setUploadProgress({ current: i + 1, total: mediaDrafts.length });
        const draft = mediaDrafts[i];

        const preparedFile =
          draft.type === 'image'
            ? await compressImageFile(draft.file, { maxDimension: 1440, maxBytes: 900 * 1024 })
            : draft.file;

        const uploadRes = await uploadMediaDirectOrFallback(supabase, preparedFile);

        let uploadedThumbUrl: string | null = null;
        if (draft.type === 'video') {
          const thumbFile = draft.thumbnailFile || (await extractVideoThumbnail(draft.file, 540));
          if (thumbFile) {
            try {
              const thumbUpload = await uploadMediaDirectOrFallback(supabase, thumbFile);
              uploadedThumbUrl = thumbUpload.url;
            } catch {
              // Video thumbnail is best-effort; do not block story creation if thumb fails
            }
          }
        }

        await createStoryItem({
          mediaUrl: uploadRes.url,
          thumbnailUrl: uploadedThumbUrl,
          mediaType: uploadRes.mediaType,
          caption: draft.caption.trim(),
        });
      }
      onStoryAdded();
      handleClose();
    } catch (err: any) {
      setError(err?.message || 'Upload failed. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleAddTextSlide = () => {
    if (!textContent.trim()) return;
    const newSlide: TextDraft = {
      id: Math.random().toString(36).substring(2, 9),
      text: textContent.trim(),
      bg: TEXT_BG_GRADIENTS[selectedBg],
      font: FONT_OPTIONS[selectedFont].family,
      textColor: selectedTextColor,
      isBold,
      isItalic,
      isUnderline,
      textAlign,
      fontSize: FONT_SIZES[selectedSize].size
    };
    setTextDrafts(prev => [...prev, newSlide]);
    setTextContent('');
  };

  const handleRemoveTextSlide = (id: string) => {
    setTextDrafts(prev => prev.filter(s => s.id !== id));
  };

  const handlePostAllText = async () => {
    const allSlides: TextDraft[] = [...textDrafts];
    if (textContent.trim()) {
      allSlides.push({
        id: Math.random().toString(36).substring(2, 9),
        text: textContent.trim(),
        bg: TEXT_BG_GRADIENTS[selectedBg],
        font: FONT_OPTIONS[selectedFont].family,
        textColor: selectedTextColor,
        isBold,
        isItalic,
        isUnderline,
        textAlign,
        fontSize: FONT_SIZES[selectedSize].size
      });
    }

    if (!allSlides.length || isUploading) return;
    setError(null);
    setIsUploading(true);
    setUploadProgress({ current: 0, total: allSlides.length });

    try {
      for (let i = 0; i < allSlides.length; i++) {
        setUploadProgress({ current: i + 1, total: allSlides.length });
        const slide = allSlides[i];
        const payload = JSON.stringify(slide);
        await createStoryItem({
          mediaUrl: null,
          thumbnailUrl: selectedBg.toString(),
          mediaType: 'text',
          caption: payload,
        });
      }
      onStoryAdded();
      handleClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to post stories. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  if (!isMounted) return null;

  return createPortal((
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleClose}
            style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', zIndex: 100000001 }}
          />
          
          {/* Bottom Sheet */}
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            style={{ position: 'fixed', bottom: 0, left: 0, right: 0, width: '100%', maxWidth: '36rem', maxHeight: 'min(90dvh, 760px)', margin: '0 auto', borderRadius: '1.5rem 1.5rem 0 0', zIndex: 100000002, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
            className="bg-slate-100 dark:bg-slate-900 shadow-[0_-10px_40px_rgba(0,0,0,0.3)]"
          >
            {/* Handle Bar */}
            <div style={{ display: 'flex', justifyContent: 'center', paddingTop: '0.75rem', paddingBottom: '0.5rem' }}>
              <div className="w-12 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full" />
            </div>
            
            <div style={{ flex: '1 1 auto', padding: '0.5rem clamp(0.75rem, 4vw, 1.5rem) 0', display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
              {/* Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                {mode !== 'choose' ? (
                  <button
                    onClick={() => { setMode('choose'); setError(null); }}
                    style={{ fontSize: '0.9rem', color: '#64748b', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                  >
                    ← Back
                  </button>
                ) : (
                  <h2 className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-neon-cyan to-neon-purple">
                    Share Progress
                  </h2>
                )}

                <button
                  onClick={handleClose}
                  disabled={isUploading}
                  style={{ padding: '0.5rem', borderRadius: '9999px', cursor: 'pointer' }}
                  className="bg-slate-200 dark:bg-slate-800 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              {/* Error */}
              {error && (
                <div style={{ marginBottom: '1rem', padding: '0.75rem 1rem', borderRadius: '0.75rem', backgroundColor: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: '#ef4444', fontSize: '0.875rem' }}>
                  {error}
                </div>
              )}

              {/* Upload progress */}
              {isUploading ? (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '2.5rem 0', gap: '1rem' }}>
                  <Loader2 size={40} className="text-cyan-500 animate-spin" />
                  <p className="text-slate-600 dark:text-slate-300 font-medium">
                    Posting story {uploadProgress.current} of {uploadProgress.total}...
                  </p>
                  <div style={{ width: '80%', height: '6px', backgroundColor: 'rgba(148, 163, 184, 0.2)', borderRadius: '9999px', overflow: 'hidden' }}>
                    <div style={{ width: `${(uploadProgress.current / uploadProgress.total) * 100}%`, height: '100%', backgroundColor: '#22d3ee', transition: 'width 0.3s ease' }} />
                  </div>
                </div>
              ) : mode === 'choose' ? (
                /* ─── Choose Mode ──────────────────────────────────── */
                <>
                  <div style={{ display: 'flex', justifyContent: 'center', gap: '2.5rem', padding: '0.75rem 0 1rem' }}>
                    {/* Gallery option */}
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        style={{ width: '4rem', height: '4rem', borderRadius: '9999px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', border: '1px solid #a5f3fc', backgroundColor: 'rgba(207, 250, 254, 0.4)' }}
                        className="hover:scale-105 active:scale-95 transition-all shadow-sm"
                      >
                        <ImageIcon className="text-cyan-600 dark:text-cyan-400" size={32} />
                      </button>
                      <span style={{ fontSize: '0.75rem', fontWeight: 600 }} className="text-slate-600 dark:text-slate-400">Gallery</span>
                    </div>

                    {/* Text option */}
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                      <button
                        onClick={() => setMode('text')}
                        style={{ width: '4rem', height: '4rem', borderRadius: '9999px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', border: '1px solid #e9d5ff', backgroundColor: 'rgba(243, 232, 255, 0.4)' }}
                        className="hover:scale-105 active:scale-95 transition-all shadow-sm"
                      >
                        <Type className="text-purple-600 dark:text-purple-400" size={32} />
                      </button>
                      <span style={{ fontSize: '0.75rem', fontWeight: 600 }} className="text-slate-600 dark:text-slate-400">Text</span>
                    </div>
                  </div>

                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                    multiple
                    style={{ display: 'none' }}
                    ref={fileInputRef}
                    onChange={handleFileSelect}
                  />

                  <p style={{ textAlign: 'center', fontSize: '0.75rem', color: '#94a3b8', marginTop: '0.75rem' }}>
                    Images auto-compressed (up to {MAX_IMAGE_SIZE_MB}MB) · Videos up to {MAX_VIDEO_SIZE_MB}MB · 24h
                  </p>
                </>
              ) : mode === 'gallery_preview' ? (
                /* ─── Gallery Preview Mode ─────────────────────────── */
                <div style={{ flex: '1 1 auto', minHeight: 0, maxHeight: 'calc(90dvh - 140px)', overflowY: 'auto', paddingRight: '4px' }}>
                  {/* Current Active Media Large Preview */}
                  {mediaDrafts[activeMediaIndex] && (
                    <div style={{ position: 'relative', width: '100%', height: '14rem', borderRadius: '1rem', overflow: 'hidden', marginBottom: '1rem', backgroundColor: '#0f172a', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {mediaDrafts[activeMediaIndex].type === 'video' ? (
                        <video
                          src={mediaDrafts[activeMediaIndex].previewUrl}
                          poster={mediaDrafts[activeMediaIndex].thumbPreviewUrl || undefined}
                          preload="metadata"
                          playsInline
                          controls
                          style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                        />
                      ) : (
                        <NextImage src={mediaDrafts[activeMediaIndex].previewUrl} alt="Preview" fill style={{ objectFit: 'contain' }} unoptimized />
                      )}
                      
                      <button
                        onClick={() => handleRemoveMedia(mediaDrafts[activeMediaIndex].id)}
                        style={{ position: 'absolute', top: '10px', right: '10px', width: '32px', height: '32px', borderRadius: '50%', background: 'rgba(0,0,0,0.6)', color: 'white', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                      >
                        <X size={18} />
                      </button>
                    </div>
                  )}

                  {/* Caption input for active media */}
                  {mediaDrafts[activeMediaIndex] && (
                    <input
                      type="text"
                      placeholder={`Add caption for story #${activeMediaIndex + 1}...`}
                      value={mediaDrafts[activeMediaIndex].caption}
                      onChange={e => handleUpdateMediaCaption(mediaDrafts[activeMediaIndex].id, e.target.value)}
                      style={{
                        width: '100%',
                        borderRadius: '0.75rem',
                        padding: '0.75rem 1rem',
                        fontSize: '0.9rem',
                        outline: 'none',
                        border: '1px solid',
                        marginBottom: '1rem',
                      }}
                      className="bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-cyan-400"
                    />
                  )}

                  {/* Thumbnail Strip */}
                  <div style={{ marginBottom: '1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
                      <span style={{ fontSize: '0.75rem', fontWeight: 600 }} className="text-slate-500">Selected Stories ({mediaDrafts.length})</span>
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        style={{ fontSize: '0.75rem', fontWeight: 'bold', color: '#22d3ee', background: 'none', border: 'none', cursor: 'pointer' }}
                      >
                        + Add More
                      </button>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', overflowX: 'auto', paddingBottom: '4px' }}>
                      {mediaDrafts.map((draft, idx) => (
                        <div
                          key={draft.id}
                          onClick={() => setActiveMediaIndex(idx)}
                          style={{
                            position: 'relative',
                            width: '4rem',
                            height: '4rem',
                            borderRadius: '0.75rem',
                            overflow: 'hidden',
                            flexShrink: 0,
                            cursor: 'pointer',
                            border: activeMediaIndex === idx ? '3px solid #22d3ee' : '1px solid rgba(148, 163, 184, 0.2)',
                            boxShadow: activeMediaIndex === idx ? '0 0 10px rgba(34, 211, 238, 0.4)' : 'none',
                          }}
                        >
                          {draft.type === 'video' ? (
                            draft.thumbPreviewUrl ? (
                              <NextImage src={draft.thumbPreviewUrl} alt="Video thumb" fill style={{ objectFit: 'cover' }} unoptimized />
                            ) : (
                              <div style={{ width: '100%', height: '100%', background: 'linear-gradient(135deg, #1e293b, #0f172a)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#22d3ee', fontSize: '18px' }}>
                                ▶
                              </div>
                            )
                          ) : (
                            <NextImage src={draft.previewUrl} alt="Thumb" fill style={{ objectFit: 'cover' }} unoptimized />
                          )}
                          <span style={{ position: 'absolute', bottom: '2px', right: '4px', fontSize: '10px', color: 'white', fontWeight: 'bold', textShadow: '0 1px 3px black' }}>
                            #{idx + 1}
                          </span>
                        </div>
                      ))}

                      <button
                        onClick={() => fileInputRef.current?.click()}
                        style={{
                          width: '4rem',
                          height: '4rem',
                          borderRadius: '0.75rem',
                          border: '2px dashed rgba(34, 211, 238, 0.4)',
                          backgroundColor: 'rgba(34, 211, 238, 0.05)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          flexShrink: 0,
                          color: '#22d3ee'
                        }}
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                    multiple
                    style={{ display: 'none' }}
                    ref={fileInputRef}
                    onChange={handleFileSelect}
                  />

                  {/* Post button */}
                  <button
                    onClick={handlePostAllMedia}
                    disabled={!mediaDrafts.length}
                    style={{
                      width: '100%',
                      position: 'sticky',
                      bottom: 0,
                      zIndex: 2,
                      marginTop: '0.75rem',
                      padding: '0.75rem 0 max(0.75rem, env(safe-area-inset-bottom, 0.75rem))',
                      borderRadius: '0.75rem',
                      border: 'none',
                      fontWeight: 700,
                      fontSize: '0.95rem',
                      cursor: mediaDrafts.length ? 'pointer' : 'not-allowed',
                      background: mediaDrafts.length ? 'linear-gradient(135deg, #22d3ee, #818cf8)' : 'rgba(100,116,139,0.3)',
                      color: mediaDrafts.length ? 'white' : '#64748b',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.5rem',
                    }}
                  >
                    <Check size={18} /> Post {mediaDrafts.length} {mediaDrafts.length === 1 ? 'Story' : 'Stories'} 🚀
                  </button>
                </div>
              ) : (
                /* ─── Text Status Mode ─────────────────────────────── */
                <div style={{ flex: '1 1 auto', minHeight: 0, maxHeight: 'calc(90dvh - 140px)', overflowY: 'auto', paddingRight: '4px' }}>
                  {/* Text Drafts Queue Bar */}
                  {textDrafts.length > 0 && (
                    <div style={{ marginBottom: '0.75rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                        <span style={{ fontSize: '0.75rem', fontWeight: 600 }} className="text-slate-500">Queued Stories ({textDrafts.length})</span>
                      </div>
                      <div style={{ display: 'flex', gap: '0.4rem', overflowX: 'auto', paddingBottom: '4px' }}>
                        {textDrafts.map((slide, i) => (
                          <div
                            key={slide.id}
                            style={{
                              padding: '0.4rem 0.75rem',
                              borderRadius: '0.5rem',
                              background: slide.bg,
                              color: slide.textColor,
                              fontSize: '0.75rem',
                              fontWeight: 'bold',
                              whiteSpace: 'nowrap',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              boxShadow: '0 2px 6px rgba(0,0,0,0.2)'
                            }}
                          >
                            <span>Slide {i + 1}</span>
                            <button
                              onClick={() => handleRemoveTextSlide(slide.id)}
                              style={{ background: 'rgba(0,0,0,0.4)', color: 'white', border: 'none', borderRadius: '50%', width: '16px', height: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontSize: '10px' }}
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Preview Canvas */}
                  <div
                    style={{
                      height: '13rem',
                      borderRadius: '1rem',
                      background: TEXT_BG_GRADIENTS[selectedBg],
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '1.5rem',
                      marginBottom: '1rem',
                      cursor: 'text',
                      position: 'relative',
                      overflow: 'hidden',
                      boxShadow: '0 8px 24px rgba(0,0,0,0.2)'
                    }}
                    onClick={() => document.getElementById('text-status-input')?.focus()}
                  >
                    {textContent ? (
                      <p 
                        style={{ 
                          color: selectedTextColor, 
                          fontFamily: FONT_OPTIONS[selectedFont].family,
                          fontWeight: isBold ? 700 : 400,
                          fontStyle: isItalic ? 'italic' : 'normal',
                          textDecoration: isUnderline ? 'underline' : 'none',
                          textAlign: textAlign,
                          fontSize: FONT_SIZES[selectedSize].size,
                          lineHeight: 1.35, 
                          textShadow: '0 2px 12px rgba(0,0,0,0.4)', 
                          wordBreak: 'break-word',
                          maxWidth: '100%'
                        }}
                      >
                        {textContent}
                      </p>
                    ) : (
                      <p style={{ color: 'rgba(255,255,255,0.6)', fontWeight: 600, fontSize: '1.1rem', textAlign: 'center', fontFamily: FONT_OPTIONS[selectedFont].family }}>
                        Type something...
                      </p>
                    )}
                  </div>

                  {/* Text input */}
                  <textarea
                    id="text-status-input"
                    value={textContent}
                    onChange={e => setTextContent(e.target.value)}
                    placeholder="What's on your mind?"
                    maxLength={200}
                    rows={2}
                    style={{
                      width: '100%',
                      borderRadius: '0.75rem',
                      padding: '0.75rem 1rem',
                      resize: 'none',
                      fontSize: '0.95rem',
                      outline: 'none',
                      border: '1px solid',
                      marginBottom: '0.75rem',
                      fontFamily: FONT_OPTIONS[selectedFont].family,
                    }}
                    className="bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-cyan-400"
                  />

                  {/* 1. Font Family Selector */}
                  <div style={{ marginBottom: '0.75rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.4rem' }}>
                      <FontIcon size={14} className="text-cyan-500" />
                      <span style={{ fontSize: '0.75rem', fontWeight: 600 }} className="text-slate-500">Font Family</span>
                    </div>
                    <div style={{ display: 'flex', gap: '0.4rem', overflowX: 'auto', paddingBottom: '4px' }}>
                      {FONT_OPTIONS.map((font, i) => (
                        <button
                          key={i}
                          onClick={() => setSelectedFont(i)}
                          style={{
                            padding: '0.35rem 0.75rem',
                            borderRadius: '9999px',
                            fontFamily: font.family,
                            fontSize: '0.8rem',
                            whiteSpace: 'nowrap',
                            cursor: 'pointer',
                            border: selectedFont === i ? '1px solid #22d3ee' : '1px solid rgba(148, 163, 184, 0.2)',
                            background: selectedFont === i ? 'rgba(34, 211, 238, 0.15)' : 'rgba(148, 163, 184, 0.05)',
                            color: selectedFont === i ? '#22d3ee' : 'inherit',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          {font.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 2. Text Formatting & Alignment Toolbar */}
                  <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                    {/* Bold / Italic / Underline */}
                    <div style={{ display: 'flex', gap: '0.25rem', backgroundColor: 'rgba(148, 163, 184, 0.1)', padding: '3px', borderRadius: '0.5rem' }}>
                      <button
                        onClick={() => setIsBold(!isBold)}
                        style={{
                          padding: '0.4rem 0.6rem',
                          borderRadius: '0.375rem',
                          border: 'none',
                          cursor: 'pointer',
                          background: isBold ? 'rgba(34, 211, 238, 0.25)' : 'transparent',
                          color: isBold ? '#22d3ee' : 'inherit',
                          display: 'flex',
                          alignItems: 'center',
                        }}
                        title="Bold"
                      >
                        <Bold size={15} />
                      </button>
                      <button
                        onClick={() => setIsItalic(!isItalic)}
                        style={{
                          padding: '0.4rem 0.6rem',
                          borderRadius: '0.375rem',
                          border: 'none',
                          cursor: 'pointer',
                          background: isItalic ? 'rgba(34, 211, 238, 0.25)' : 'transparent',
                          color: isItalic ? '#22d3ee' : 'inherit',
                          display: 'flex',
                          alignItems: 'center',
                        }}
                        title="Italic"
                      >
                        <Italic size={15} />
                      </button>
                      <button
                        onClick={() => setIsUnderline(!isUnderline)}
                        style={{
                          padding: '0.4rem 0.6rem',
                          borderRadius: '0.375rem',
                          border: 'none',
                          cursor: 'pointer',
                          background: isUnderline ? 'rgba(34, 211, 238, 0.25)' : 'transparent',
                          color: isUnderline ? '#22d3ee' : 'inherit',
                          display: 'flex',
                          alignItems: 'center',
                        }}
                        title="Underline"
                      >
                        <Underline size={15} />
                      </button>
                    </div>

                    {/* Alignment */}
                    <div style={{ display: 'flex', gap: '0.25rem', backgroundColor: 'rgba(148, 163, 184, 0.1)', padding: '3px', borderRadius: '0.5rem' }}>
                      <button
                        onClick={() => setTextAlign('left')}
                        style={{
                          padding: '0.4rem 0.6rem',
                          borderRadius: '0.375rem',
                          border: 'none',
                          cursor: 'pointer',
                          background: textAlign === 'left' ? 'rgba(34, 211, 238, 0.25)' : 'transparent',
                          color: textAlign === 'left' ? '#22d3ee' : 'inherit',
                        }}
                        title="Align Left"
                      >
                        <AlignLeft size={15} />
                      </button>
                      <button
                        onClick={() => setTextAlign('center')}
                        style={{
                          padding: '0.4rem 0.6rem',
                          borderRadius: '0.375rem',
                          border: 'none',
                          cursor: 'pointer',
                          background: textAlign === 'center' ? 'rgba(34, 211, 238, 0.25)' : 'transparent',
                          color: textAlign === 'center' ? '#22d3ee' : 'inherit',
                        }}
                        title="Align Center"
                      >
                        <AlignCenter size={15} />
                      </button>
                      <button
                        onClick={() => setTextAlign('right')}
                        style={{
                          padding: '0.4rem 0.6rem',
                          borderRadius: '0.375rem',
                          border: 'none',
                          cursor: 'pointer',
                          background: textAlign === 'right' ? 'rgba(34, 211, 238, 0.25)' : 'transparent',
                          color: textAlign === 'right' ? '#22d3ee' : 'inherit',
                        }}
                        title="Align Right"
                      >
                        <AlignRight size={15} />
                      </button>
                    </div>

                    {/* Font Size */}
                    <div style={{ display: 'flex', gap: '0.25rem', backgroundColor: 'rgba(148, 163, 184, 0.1)', padding: '3px', borderRadius: '0.5rem' }}>
                      {FONT_SIZES.map((sz, i) => (
                        <button
                          key={i}
                          onClick={() => setSelectedSize(i)}
                          style={{
                            padding: '0.3rem 0.5rem',
                            borderRadius: '0.375rem',
                            border: 'none',
                            cursor: 'pointer',
                            fontSize: '0.75rem',
                            fontWeight: 'bold',
                            background: selectedSize === i ? 'rgba(34, 211, 238, 0.25)' : 'transparent',
                            color: selectedSize === i ? '#22d3ee' : 'inherit',
                          }}
                        >
                          {sz.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 3. Text Color Selector */}
                  <div style={{ marginBottom: '0.75rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.4rem' }}>
                      <Palette size={14} className="text-purple-400" />
                      <span style={{ fontSize: '0.75rem', fontWeight: 600 }} className="text-slate-500">Text Color</span>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      {TEXT_COLORS.map((c, i) => (
                        <button
                          key={i}
                          onClick={() => setSelectedTextColor(c)}
                          style={{
                            width: '1.75rem',
                            height: '1.75rem',
                            borderRadius: '50%',
                            backgroundColor: c,
                            border: selectedTextColor === c ? '3px solid #22d3ee' : '1px solid rgba(255,255,255,0.2)',
                            outline: selectedTextColor === c ? '1px solid rgba(34,211,238,0.4)' : 'none',
                            cursor: 'pointer',
                            transition: 'transform 0.15s',
                          }}
                          onMouseEnter={e => (e.currentTarget.style.transform = 'scale(1.15)')}
                          onMouseLeave={e => (e.currentTarget.style.transform = 'scale(1)')}
                        />
                      ))}
                    </div>
                  </div>

                  {/* 4. Background Selector */}
                  <div style={{ marginBottom: '1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.4rem' }}>
                      <Palette size={14} className="text-cyan-400" />
                      <span style={{ fontSize: '0.75rem', fontWeight: 600 }} className="text-slate-500">Background Gradient</span>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      {TEXT_BG_GRADIENTS.map((bg, i) => (
                        <button
                          key={i}
                          onClick={() => setSelectedBg(i)}
                          style={{
                            width: '1.75rem',
                            height: '1.75rem',
                            borderRadius: '50%',
                            background: bg,
                            border: selectedBg === i ? '3px solid #22d3ee' : '2px solid transparent',
                            outline: selectedBg === i ? '1px solid rgba(34,211,238,0.3)' : 'none',
                            cursor: 'pointer',
                            transition: 'transform 0.15s',
                          }}
                          onMouseEnter={e => (e.currentTarget.style.transform = 'scale(1.15)')}
                          onMouseLeave={e => (e.currentTarget.style.transform = 'scale(1)')}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div style={{ position: 'sticky', bottom: 0, zIndex: 2, display: 'flex', gap: '0.5rem', marginTop: '0.75rem', padding: '0.5rem 0 max(0.75rem, env(safe-area-inset-bottom, 0.75rem))', background: 'linear-gradient(180deg, rgba(15,23,42,0.92), rgba(15,23,42,1))' }}>
                    <button
                      onClick={handleAddTextSlide}
                      disabled={!textContent.trim()}
                      style={{
                        padding: '0.75rem 1rem',
                        borderRadius: '0.75rem',
                        border: '1px solid rgba(34,211,238,0.4)',
                        fontWeight: 600,
                        fontSize: '0.85rem',
                        cursor: textContent.trim() ? 'pointer' : 'not-allowed',
                        background: 'rgba(34,211,238,0.1)',
                        color: textContent.trim() ? '#22d3ee' : '#64748b',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      + Queue Slide
                    </button>
                    <button
                      onClick={handlePostAllText}
                      disabled={!textDrafts.length && !textContent.trim()}
                      style={{
                        flex: 1,
                        padding: '0.75rem',
                        borderRadius: '0.75rem',
                        border: 'none',
                        fontWeight: 700,
                        fontSize: '0.95rem',
                        cursor: (textDrafts.length || textContent.trim()) ? 'pointer' : 'not-allowed',
                        background: (textDrafts.length || textContent.trim()) ? 'linear-gradient(135deg, #22d3ee, #818cf8)' : 'rgba(100,116,139,0.3)',
                        color: (textDrafts.length || textContent.trim()) ? 'white' : '#64748b',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.5rem',
                      }}
                    >
                      <Check size={18} /> Post {textDrafts.length + (textContent.trim() ? 1 : 0)} {(textDrafts.length + (textContent.trim() ? 1 : 0)) === 1 ? 'Story' : 'Stories'} 🚀
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  ), document.body);
}
