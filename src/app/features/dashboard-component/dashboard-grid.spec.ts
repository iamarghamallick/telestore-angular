import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FolderService } from '../../core/services/folder-service';
import { Media } from '../../shared/models/media';
import { DashboardComponent } from './dashboard-component';
import { FileThumbnail } from './file-thumbnail/file-thumbnail';
import { ThumbnailService } from './file-thumbnail/thumbnail-service';

const image = { id: 'photo', filename: 'Lake.png', mimeType: 'image/png', size: 2048 } as Media;
const pdf = { ...image, id: 'brief', filename: 'Brief.PDF', mimeType: 'application/octet-stream' };
const zip = { ...image, id: 'zip', filename: 'Files.zip', mimeType: 'application/zip' };
const video = { ...image, id: 'clip', filename: 'Trip.mp4', mimeType: 'video/mp4' };
const audio = { ...image, id: 'track', filename: 'Song.mp3', mimeType: 'audio/mpeg' };

describe('Drive layout', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        ThumbnailService,
        { provide: FolderService, useValue: { getAllFolders: () => of([]) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    http.verify();
  });

  function download(id: string) {
    return http.expectOne((request) => request.url.endsWith('/api/media/' + id + '/download'));
  }

  function trackVisibility() {
    const observers: ((entries: { isIntersecting: boolean }[]) => void)[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: (typeof observers)[number]) {
          observers.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
    return observers;
  }

  it('keeps the result set, waits for visibility and cancels downloads on return to list', () => {
    const observers = trackVisibility();
    const fixture = TestBed.createComponent(DashboardComponent);
    const dashboard = fixture.componentInstance;
    const root: HTMLElement = fixture.nativeElement;
    const toggle = (label: string) => {
      root.querySelector<HTMLButtonElement>(`button[aria-label="${label} view"]`)!.click();
      fixture.detectChanges();
    };
    fixture.detectChanges();
    http
      .expectOne((request) => request.url.endsWith('/api/media'))
      .flush({
        content: [image, audio, zip, pdf, video],
        number: 0,
        size: 20,
        totalElements: 5,
        totalPages: 1,
      });
    fixture.detectChanges();
    expect(root.querySelector('app-file-thumbnail')).toBeNull();
    dashboard.searchQuery.set('saved');
    dashboard.currentPage.set(2);
    toggle('Grid');
    expect(root.querySelectorAll('app-file-thumbnail')).toHaveLength(3);
    expect(root.querySelector('[aria-label="Preview Trip.mp4"]')).not.toBeNull();
    expect(root.querySelector('[aria-label="Preview Song.mp3"]')).not.toBeNull();
    expect(root.querySelector('[aria-label="Grid view"]')?.getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(localStorage.getItem('telestore.driveView')).toBe('grid');
    expect(dashboard.searchQuery()).toBe('saved');
    expect(dashboard.currentPage()).toBe(2);
    http.expectNone((request) => request.url.endsWith('/download'));
    for (const notify of observers.slice(0, 2)) notify([{ isIntersecting: true }]);
    fixture.detectChanges();
    const requests = [download(image.id), download(pdf.id)];
    http.expectNone((request) => request.url.endsWith('/open'));
    http.expectNone((request) => request.url.includes('/track/'));
    http.expectNone((request) => request.url.includes('/clip/'));
    expect(root.querySelector('[aria-label="Preview Files.zip"]')).toBeNull();
    expect(root.querySelector('[aria-label="Download Files.zip"]')).not.toBeNull();
    toggle('List');
    expect(requests.every((request) => request.cancelled)).toBe(true);
    expect(root.querySelector('app-file-thumbnail')).toBeNull();
    fixture.destroy();
  }, 30_000);

  it('keeps a decoded frame and its duration when the grid is hidden and restored', () => {
    const observers = trackVisibility();
    const frame = { src: 'data:image/webp;base64,AAAA', duration: '0:12' };
    const load = vi.spyOn(TestBed.inject(ThumbnailService), 'load').mockReturnValue(of(frame));
    const fixture = TestBed.createComponent(FileThumbnail);
    fixture.componentRef.setInput('file', video);
    fixture.componentRef.setInput('kind', 'video');
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    for (const isIntersecting of [true, false, true]) {
      observers[0]([{ isIntersecting }]);
      fixture.detectChanges();
      expect(root.querySelector('img')?.getAttribute('src')).toBe(frame.src);
      expect(root.textContent).toContain('0:12');
    }
    expect(load).toHaveBeenCalledOnce();
    observers[0]([{ isIntersecting: false }]);
    fixture.componentRef.setInput('file', { ...video, id: 'other' });
    fixture.detectChanges();
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).not.toContain('0:12');
    fixture.destroy();
  });

  it('restores the saved layout and works when preferences cannot be written', () => {
    localStorage.setItem('telestore.driveView', 'grid');
    const dashboard = TestBed.runInInjectionContext(() => new DashboardComponent());
    expect(dashboard.view()).toBe('grid');
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    dashboard.setView('list');
    expect(dashboard.view()).toBe('list');
  });

  it('limits concurrent requests, skips cancelled jobs and isolates failures', () => {
    const service = TestBed.inject(ThumbnailService);
    const onResult = vi.fn();
    const active = service.load(image).subscribe(onResult);
    service.load(pdf).subscribe(onResult);
    const queued = service.load({ ...image, id: 'queued' }).subscribe(onResult);
    const first = download(image.id);
    const second = download(pdf.id);
    http.expectNone((request) => request.url.includes('/queued/'));
    queued.unsubscribe();
    active.unsubscribe();
    expect(first.cancelled).toBe(true);
    second.flush(new Blob(), { status: 503, statusText: 'Unavailable' });
    expect(onResult).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('reuses a small thumbnail and regenerates it when the file changes', async () => {
    const service = TestBed.inject(ThumbnailService);
    const bitmap = { width: 2048, height: 1024, close: vi.fn() };
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    const src = 'data:image/webp;base64,AAAA';
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(src);
    const initial = firstValueFrom(service.load(image));
    download(image.id).flush(new Blob(['original']));
    expect(await initial).toEqual({ src });
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 512, 256);
    expect(bitmap.close).toHaveBeenCalledOnce();
    expect(await firstValueFrom(service.load(image))).toEqual({ src });
    const changed = service.load({ ...image, updatedAt: '2026-12-20' }).subscribe();
    const request = download(image.id);
    changed.unsubscribe();
    expect(request.cancelled).toBe(true);
  });

  it('captures a muted video frame, caches its duration and releases the player', async () => {
    const service = TestBed.inject(ThumbnailService);
    expect(await firstValueFrom(service.load(audio))).toBeNull();
    const player = document.createElement('video');
    Object.defineProperties(player, {
      videoWidth: { value: 1280 },
      videoHeight: { value: 720 },
      duration: { value: 12.5 },
      seekable: { value: { length: 1 } },
    });
    const release = vi.fn();
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = () => 'blob:video-test';
        static override revokeObjectURL = release;
      },
    );
    vi.spyOn(player, 'load').mockImplementation(() => {});
    vi.spyOn(document, 'createElement').mockReturnValueOnce(player);
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    const src = 'data:image/webp;base64,AAAA';
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(src);
    const result = firstValueFrom(service.load(video));
    download(video.id).flush(new Blob(['video']));
    expect(player.muted).toBe(true);
    expect(player.autoplay).toBe(false);
    player.dispatchEvent(new Event('loadeddata'));
    expect(player.currentTime).toBe(1.25);
    player.dispatchEvent(new Event('seeked'));
    expect(await result).toEqual({ src, duration: '0:12' });
    expect(drawImage).toHaveBeenCalledWith(player, 0, 0, 512, 288);
    expect(release).toHaveBeenCalledWith('blob:video-test');
    expect(player.hasAttribute('src')).toBe(false);
    expect(await firstValueFrom(service.load(video))).toEqual({ src, duration: '0:12' });
  });
});
