'use client';

export interface ImageCompressOptions {
  maxDimension?: number;
  maxBytes?: number;
  initialQuality?: number;
  minQuality?: number;
  preferWebp?: boolean;
}

function replaceExtension(filename: string, nextExt: string): string {
  const base = filename.includes('.') ? filename.slice(0, filename.lastIndexOf('.')) : filename;
  return `${base}.${nextExt}`;
}

async function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

async function decodeImageDimensions(
  file: File
): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
      cleanup: () => bitmap.close(),
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

/**
 * Compresses and downscales bulky camera/gallery images in the browser before upload
 * so uploads stay fast and mobile memory never spikes. Preserves animated GIFs untouched.
 */
export async function compressImageFile(
  file: File,
  options: ImageCompressOptions = {}
): Promise<File> {
  const {
    maxDimension = 1440,
    maxBytes = 900 * 1024,
    initialQuality = 0.85,
    minQuality = 0.52,
    preferWebp = true,
  } = options;

  if (typeof window === 'undefined') return file;
  // Preserve GIF animation frames
  if (file.type === 'image/gif') return file;
  // Already tiny & fast
  if (file.size <= 140 * 1024) return file;

  let decoded: Awaited<ReturnType<typeof decodeImageDimensions>> | null = null;
  try {
    decoded = await decodeImageDimensions(file);
    const { width, height } = decoded;
    if (!width || !height) return file;

    const scale = Math.min(1, maxDimension / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    // If dimensions don't exceed limit and size is already under maxBytes, keep original
    if (scale === 1 && file.size <= maxBytes) {
      return file;
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    decoded.draw(ctx, targetW, targetH);

    const outputMime = preferWebp ? 'image/webp' : 'image/jpeg';
    let bestBlob: Blob | null = null;
    let q = initialQuality;

    while (q >= minQuality) {
      let blob = await canvasToBlob(canvas, outputMime, q);
      if ((!blob || (outputMime === 'image/webp' && blob.type !== 'image/webp')) && preferWebp) {
        blob = await canvasToBlob(canvas, 'image/jpeg', q);
      }
      if (blob) {
        bestBlob = blob;
        if (blob.size <= maxBytes) break;
      }
      q -= 0.12;
    }

    if (!bestBlob || bestBlob.size >= file.size) {
      return file;
    }

    const ext = bestBlob.type === 'image/webp' ? 'webp' : 'jpg';
    return new File([bestBlob], replaceExtension(file.name, ext), {
      type: bestBlob.type,
      lastModified: Date.now(),
    });
  } catch {
    return file;
  } finally {
    decoded?.cleanup();
    // Free canvas backing store aggressively on mobile browsers
  }
}

/**
 * Extracts a lightweight JPEG thumbnail (~25–50KB) from a video file in the browser
 * and immediately unloads the temporary video decoder to avoid memory bloat.
 */
export async function extractVideoThumbnail(
  videoFile: File,
  maxDimension = 540
): Promise<File | null> {
  if (typeof window === 'undefined' || !videoFile.type.startsWith('video/')) {
    return null;
  }

  const objectUrl = URL.createObjectURL(videoFile);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('Video metadata timeout')), 5000);
      video.onloadeddata = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Video load failed'));
      };
      video.src = objectUrl;
      video.load();
    });

    const targetSeek =
      Number.isFinite(video.duration) && video.duration > 0.6
        ? Math.min(0.4, video.duration / 3)
        : 0;

    if (targetSeek > 0) {
      await new Promise<void>((resolve) => {
        const seekTimeout = window.setTimeout(resolve, 1500);
        video.onseeked = () => {
          window.clearTimeout(seekTimeout);
          resolve();
        };
        try {
          video.currentTime = targetSeek;
        } catch {
          window.clearTimeout(seekTimeout);
          resolve();
        }
      });
    }

    const vw = video.videoWidth || 480;
    const vh = video.videoHeight || 640;
    const scale = Math.min(1, maxDimension / Math.max(vw, vh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vw * scale));
    canvas.height = Math.max(1, Math.round(vh * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const thumbBlob = await canvasToBlob(canvas, 'image/jpeg', 0.78);
    if (!thumbBlob) return null;

    return new File([thumbBlob], replaceExtension(videoFile.name, 'thumb.jpg'), {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
  } catch {
    return null;
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

