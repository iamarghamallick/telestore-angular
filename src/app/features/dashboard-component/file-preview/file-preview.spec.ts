import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Media, MediaType } from '../../../shared/models/media';
import { DashboardComponent } from '../dashboard-component';
import { FilePreview } from './file-preview';
import { previewMimeType } from './preview-file';

const image = { id: 'one', filename: 'First.png', mimeType: 'image/png', size: 10 } as Media;
const other = { ...image, id: 'two', filename: 'Second.png' };
const video = { ...image, id: 'movie', filename: 'Trip.MP4', mimeType: 'application/octet-stream' };
const audio = { ...image, id: 'track', filename: 'Recording.wav', mimeType: 'audio/x-wav' };

describe('preview file formats', () => {
  it('recognizes PDFs by MIME type and falls back to mixed-case extensions', () => {
    expect(previewMimeType({ ...image, mimeType: 'Application/PDF; charset=utf-8' })).toBe(
      'application/pdf',
    );
    expect(
      previewMimeType({ ...image, mimeType: 'application/octet-stream', extension: '.PDF' }),
    ).toBe('application/pdf');
    expect(previewMimeType({ ...image, mimeType: '', filename: 'photo.JpG' })).toBe('image/jpeg');
  });

  it('skips unsupported documents and active content', () => {
    expect(
      previewMimeType({ ...image, mimeType: 'text/html', filename: 'example.html' }),
    ).toBeUndefined();
    expect(
      previewMimeType({ ...image, mimeType: 'text/html', filename: 'example.jpg' }),
    ).toBeUndefined();
    expect(previewMimeType({ ...image, mimeType: '', filename: 'notes.pdf.zip' })).toBeUndefined();
  });

  it('recognizes playable types and distinguishes audio-only containers', () => {
    expect(previewMimeType(video)).toBe('video/mp4');
    expect(previewMimeType(audio)).toBe('audio/wav');
    expect(previewMimeType({ ...audio, mimeType: 'Audio/OGG; codecs=opus' })).toBe('audio/ogg');
    expect(previewMimeType({ ...video, filename: 'memo.webm', mediaType: MediaType.AUDIO })).toBe(
      'audio/webm',
    );
    expect(previewMimeType({ ...video, mimeType: 'text/html' })).toBeUndefined();
  });

  it('limits gallery navigation to supported files in the current results order', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const dashboard = TestBed.runInInjectionContext(() => new DashboardComponent());
    const zip = { ...image, id: 'zip', mimeType: 'application/zip', filename: 'archive.zip' };
    const pdf = { ...other, filename: 'Test.pdf', mimeType: 'application/pdf' };
    dashboard.media.set([pdf, zip, image, video, audio]);
    dashboard.openPreview(zip);
    expect(dashboard.preview()).toBeNull();
    dashboard.openMenuId.set('media-one');
    dashboard.openPreview(image);
    expect(dashboard.openMenuId()).toBeNull();
    expect(dashboard.preview()).toEqual({ files: [pdf, image, video, audio], index: 1 });
  });
});

describe('FilePreview', () => {
  let fixture: ComponentFixture<FilePreview>;
  let http: HttpTestingController;
  let root: HTMLElement;
  const createUrl = vi.fn(() => 'blob:sample');
  const revokeUrl = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      'ResizeObserver',
      class implements ResizeObserver {
        constructor(private callback: ResizeObserverCallback) {}
        observe() {
          const contentRect = new DOMRect(0, 0, 800, 600);
          this.callback([{ contentRect } as ResizeObserverEntry], this);
        }
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = createUrl;
        static override revokeObjectURL = revokeUrl;
      },
    );
    // jsdom does not implement the native modal lifecycle.
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(FilePreview<Media>);
    root = fixture.nativeElement;
    fixture.componentRef.setInput('selection', { files: [image, other], index: 0 });
    fixture.detectChanges();
  }, 30_000);

  afterEach(() => {
    fixture.destroy();
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    http.verify();
  });

  function download(id: string) {
    return http.expectOne(
      (req) => req.url.endsWith('/api/media/' + id + '/download') && req.responseType === 'blob',
    );
  }

  function press(key: string) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key }));
    fixture.detectChanges();
  }

  it('cancels prior requests when navigating and cancels the last request on destroy', () => {
    const first = download('one');
    press('ArrowRight');
    expect(first.cancelled).toBe(true);
    const second = download('two');
    press('ArrowRight');
    expect(second.cancelled).toBe(false);
    fixture.destroy();
    expect(second.cancelled).toBe(true);
  });

  it('reuses the original bytes for download, zooms and cleans up object URLs', () => {
    const opened = vi.fn();
    fixture.componentInstance.opened.subscribe(opened);
    download('one').flush(new Blob(['image']));
    expect(opened).toHaveBeenCalledWith(image);
    fixture.detectChanges();
    const img = root.querySelector('img')!;
    Object.defineProperties(img, { naturalWidth: { value: 400 }, naturalHeight: { value: 300 } });
    img.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(root.querySelector('a')!.download).toBe(image.filename);
    expect(root.querySelector('a')!.href).toBe(img.src);
    press('+');
    expect(img.style.width).toBe('500px');
    press('0');
    expect(img.style.width).toBe('400px');
    press('ArrowRight');
    expect(revokeUrl).toHaveBeenCalledWith('blob:sample');
    expect(root.querySelector('img')).toBeNull();
    download('two').flush(new Blob(['second image']));
    expect(opened).toHaveBeenCalledTimes(2);
    expect(opened).toHaveBeenLastCalledWith(other);
    fixture.detectChanges();
    fixture.destroy();
    expect(revokeUrl).toHaveBeenCalledTimes(2);
  });

  it('supports retry and keeps download available for a corrupt image', () => {
    const opened = vi.fn();
    fixture.componentInstance.opened.subscribe(opened);
    download('one').flush(new Blob(), { status: 503, statusText: 'Unavailable' });
    expect(opened).not.toHaveBeenCalled();
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Could not load');
    root.querySelector<HTMLButtonElement>('.retry')!.click();
    fixture.detectChanges();
    download('one').flush(new Blob(['invalid']));
    fixture.detectChanges();
    root.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Could not display');
    expect(root.querySelector('a')!.download).toBe(image.filename);
  });

  it('plays video and audio in separate native controls without intercepting player shortcuts', () => {
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    const previous = download('one');
    fixture.componentRef.setInput('selection', { files: [video, audio], index: 0 });
    fixture.detectChanges();
    expect(previous.cancelled).toBe(true);
    download(video.id).flush(new Blob(['video']));
    fixture.detectChanges();
    const movie = root.querySelector('video')!;
    expect(movie.controls).toBe(true);
    expect(movie.hasAttribute('playsinline')).toBe(true);
    expect(movie.autoplay).toBe(false);
    expect(root.querySelector('[aria-label="Zoom"]')).toBeNull();
    movie.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(root.querySelector('video')).toBe(movie);
    press('ArrowRight');
    expect(pause).toHaveBeenCalledOnce();
    expect(movie.hasAttribute('src')).toBe(false);
    download(audio.id).flush(new Blob(['audio']));
    fixture.detectChanges();
    const track = root.querySelector('audio')!;
    expect(track.controls).toBe(true);
    expect(track.src).toBe(root.querySelector('a')!.href);
    track.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('could not play the audio');
    expect(root.querySelector('a')!.download).toBe(audio.filename);
    expect(pause).toHaveBeenCalledTimes(2);
  });
});
