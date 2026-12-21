import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  EMPTY,
  Observable,
  Subject,
  catchError,
  defer,
  finalize,
  from,
  map,
  mergeAll,
  of,
  switchMap,
  take,
  takeUntil,
  tap,
  timeout,
} from 'rxjs';
import { MediaService } from '../../../core/services/media-service';
import { Media } from '../../../shared/models/media';
import { openPdf, renderPage } from '../file-preview/pdf-preview';
import { previewMimeType } from '../file-preview/preview-file';

const thumbnailWidth = 512;
const cacheLimit = 48;

export interface Thumbnail {
  src: string;
  duration?: string;
}

// Scoped to one dashboard session. Only the reduced images stay in memory.
@Injectable()
export class ThumbnailService {
  private readonly media = inject(MediaService);
  private readonly cache = new Map<string, Thumbnail>();
  private readonly jobs = new Subject<Observable<unknown>>();

  constructor() {
    // The API serves originals. Bound the number of downloads and decoders.
    this.jobs.pipe(mergeAll(2), takeUntilDestroyed()).subscribe();
  }

  load(file: Media): Observable<Thumbnail | null> {
    const mime = previewMimeType(file);
    if (!mime || mime.startsWith('audio/')) return of(null);
    const key = [file.id, file.updatedAt, file.size, mime].join(':');
    const cached = this.cache.get(key);
    if (cached) return of(cached);

    return new Observable((subscriber) => {
      const cancelled = new Subject<void>();
      const job = defer(() => (subscriber.closed ? EMPTY : this.media.download(file.id))).pipe(
        switchMap((blob) => {
          if (mime === 'application/pdf') return pdfThumbnail(blob);
          const source = blob.slice(0, blob.size, mime);
          if (mime.startsWith('video/')) return videoThumbnail(source);
          return imageThumbnail(source);
        }),
        take(1),
        tap((thumbnail) => {
          if (this.cache.size >= cacheLimit) this.cache.delete(this.cache.keys().next().value!);
          this.cache.set(key, thumbnail);
        }),
        catchError(() => of(null)),
        takeUntil(cancelled),
        tap(subscriber),
      );
      this.jobs.next(job);
      return () => cancelled.next();
    });
  }
}

function encode(canvas: HTMLCanvasElement): Thumbnail {
  return { src: canvas.toDataURL('image/webp', 0.85) };
}

function captureFrame(source: CanvasImageSource, width: number, height: number): Thumbnail {
  if (!width || !height) throw new Error('No frame available');
  const scale = Math.min(1, thumbnailWidth / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas unavailable');
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return encode(canvas);
}

async function imageThumbnail(blob: Blob): Promise<Thumbnail> {
  const image = await createImageBitmap(blob);
  try {
    return captureFrame(image, image.width, image.height);
  } finally {
    image.close();
  }
}

function pdfThumbnail(blob: Blob): Observable<Thumbnail> {
  return openPdf(blob).pipe(
    switchMap((pdf) => pdf.getPage(1)),
    switchMap((page) => {
      const canvas = document.createElement('canvas');
      const { width, height } = page.getViewport({ scale: 1 });
      const scale = Math.min(thumbnailWidth / width, 768 / height);
      const task = renderPage(page, canvas, scale, 1);
      return from(task.promise).pipe(
        map(() => encode(canvas)),
        finalize(() => task.cancel()),
      );
    }),
  );
}

function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return (hours ? hours + ':' + pad(minutes) : minutes) + ':' + pad(Math.floor(seconds % 60));
}

function videoThumbnail(blob: Blob): Observable<Thumbnail> {
  return new Observable<Thumbnail>((subscriber) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(blob);
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    const capture = () => {
      try {
        const thumbnail = captureFrame(video, video.videoWidth, video.videoHeight);
        if (Number.isFinite(video.duration)) thumbnail.duration = formatDuration(video.duration);
        subscriber.next(thumbnail);
        subscriber.complete();
      } catch (error) {
        subscriber.error(error);
      }
    };

    video.onerror = () => subscriber.error(video.error);
    video.onloadeddata = () => {
      // Skip opening fades without starting playback. Use the first frame for unseekable clips.
      if (!video.seekable.length || !Number.isFinite(video.duration) || video.duration < 0.2) {
        capture();
        return;
      }
      video.onseeked = capture;
      video.currentTime = Math.min(2, video.duration * 0.1);
    };
    video.src = url;
    return () => {
      video.onloadeddata = video.onseeked = video.onerror = null;
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    };
  }).pipe(timeout(10_000));
}
