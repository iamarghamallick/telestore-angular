import { DecimalPipe } from '@angular/common';
import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  heroArrowDownTray,
  heroArrowPath,
  heroArrowsPointingOut,
  heroChevronDown,
  heroChevronLeft,
  heroChevronRight,
  heroChevronUp,
  heroExclamationTriangle,
  heroFilm,
  heroMinus,
  heroMusicalNote,
  heroPhoto,
  heroPlus,
  heroXMark,
} from '@ng-icons/heroicons/outline';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { EMPTY, from, switchMap } from 'rxjs';
import { MediaService } from '../../../core/services/media-service';
import type { Media } from '../../../shared/models/media';
import { openPdf, renderPage } from './pdf-preview';
import { previewIcons, previewKind, previewMimeType, PreviewFile, PreviewSelection } from './preview-file';

interface Size {
  width: number;
  height: number;
}

@Component({
  selector: 'app-file-preview',
  imports: [DecimalPipe, NgIcon],
  providers: [
    provideIcons({
      heroArrowDownTray,
      heroArrowPath,
      heroArrowsPointingOut,
      heroChevronDown,
      heroChevronLeft,
      heroChevronRight,
      heroChevronUp,
      heroExclamationTriangle,
      heroFilm,
      heroMinus,
      heroMusicalNote,
      heroPhoto,
      heroPlus,
      heroXMark,
    }),
  ],
  templateUrl: './file-preview.html',
  styleUrl: './file-preview.css',
})
export class FilePreview<T extends PreviewFile = Media> {
  readonly selection = input.required<PreviewSelection<T>>();
  readonly closed = output<void>();
  readonly fileChanged = output<T>();
  protected readonly index = linkedSignal(() => this.selection().index);
  protected readonly file = computed(() => this.selection().files[this.index()]);
  protected readonly kind = computed(() => previewKind(this.file())!);
  protected readonly icons = previewIcons;
  protected readonly playable = computed(() => this.kind() === 'video' || this.kind() === 'audio');

  private readonly media = inject(MediaService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly player = viewChild<ElementRef<HTMLMediaElement>>('player');
  protected readonly retry = signal(0);
  protected readonly url = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly ready = signal(false);
  protected readonly pdf = signal<PDFDocumentProxy | null>(null);
  protected readonly pageNumber = signal(1);
  private readonly page = signal<PDFPageProxy | null>(null);
  private readonly imageSize = signal<Size | null>(null);
  private readonly bounds = signal<Size>({ width: 0, height: 0 });
  private readonly size = computed(
    () => this.page()?.getViewport({ scale: 1 }) ?? this.imageSize(),
  );
  protected readonly zoom = signal<number | null>(null);
  protected readonly scale = computed(() => {
    const size = this.size();
    const { width, height } = this.bounds();
    if (!size || !width || !height) return 1;
    const fit = Math.min(width / size.width, height / size.height);
    return this.zoom() ?? (this.kind() === 'pdf' ? fit : Math.min(1, fit));
  });
  protected readonly width = computed(() => (this.size()?.width ?? 0) * this.scale());

  constructor() {
    effect((onCleanup) => {
      const dialog = this.dialog().nativeElement;
      const stage = this.stage().nativeElement;
      dialog.showModal();
      const observer = new ResizeObserver(([entry]) => this.bounds.set(entry.contentRect));
      observer.observe(stage);
      onCleanup(() => {
        observer.disconnect();
        dialog.close();
      });
    });

    effect((onCleanup) => {
      const file = this.file();
      this.retry();
      this.error.set(null);
      this.ready.set(false);
      this.url.set(null);
      this.imageSize.set(null);
      this.zoom.set(null);
      this.pageNumber.set(1);
      this.pdf.set(null);

      let url: string | undefined;
      const download = this.selection().download;
      const request = (download ? download(file.id) : this.media.download(file.id))
        .pipe(
          switchMap((blob) => {
            const mime = previewMimeType(file);
            url = URL.createObjectURL(blob.slice(0, blob.size, mime));
            this.url.set(url);
            return mime === 'application/pdf' ? openPdf(blob) : EMPTY;
          }),
        )
        .subscribe({
          next: (pdf) => this.pdf.set(pdf),
          error: (error) => {
            if (error?.name === 'PasswordException') {
              this.error.set('Download this password-protected PDF to open it.');
            } else {
              this.error.set(url ? 'Could not display this PDF.' : 'Could not load this file.');
            }
          },
        });
      onCleanup(() => {
        request.unsubscribe();
        if (url) URL.revokeObjectURL(url);
      });
    });

    effect((onCleanup) => {
      const player = this.player()?.nativeElement;
      if (!player) return;
      onCleanup(() => {
        // Removing a media element alone can leave its audio playing.
        player.pause();
        player.removeAttribute('src');
        player.load();
      });
    });

    effect((onCleanup) => {
      const pdf = this.pdf();
      this.page.set(null);
      if (!pdf) return;
      this.ready.set(false);
      const request = from(pdf.getPage(this.pageNumber())).subscribe({
        next: (page) => this.page.set(page),
        error: () => this.error.set('Could not load this page.'),
      });
      onCleanup(() => request.unsubscribe());
    });

    effect((onCleanup) => {
      const page = this.page();
      const canvas = this.canvas()?.nativeElement;
      if (!page || !canvas) return;
      const task = renderPage(page, canvas, this.scale());
      let cancelled = false;
      task.promise.then(
        () => {
          if (!cancelled) this.ready.set(true);
        },
        () => {
          if (!cancelled) this.error.set('Could not display this page.');
        },
      );
      onCleanup(() => {
        cancelled = true;
        task.cancel();
      });
    });

    afterRenderEffect(() => {
      const stage = this.stage().nativeElement;
      const width = this.width();
      stage.scrollLeft = (width - stage.clientWidth) / 2;
      stage.scrollTop = this.kind() === 'image' ? (stage.scrollHeight - stage.clientHeight) / 2 : 0;
    });
  }

  protected imageLoaded(image: HTMLImageElement): void {
    this.imageSize.set({ width: image.naturalWidth, height: image.naturalHeight });
    this.ready.set(true);
  }

  protected closeOnBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.dialog().nativeElement.close();
  }

  protected changeFile(delta: number): void {
    const next = this.index() + delta;
    const file = this.selection().files[next];
    if (!file) return;
    this.index.set(next);
    this.fileChanged.emit(file);
  }

  protected changePage(delta: number): void {
    const next = this.pageNumber() + delta;
    if (next > 0 && next <= (this.pdf()?.numPages ?? 0)) {
      this.error.set(null);
      this.pageNumber.set(next);
    }
  }

  protected changeZoom(direction: number): void {
    if (!this.ready()) return;
    const scale = this.scale();
    if (direction > 0 && scale < 8) this.zoom.set(Math.min(8, scale * 1.25));
    if (direction < 0 && scale > 0.05) this.zoom.set(Math.max(0.05, scale / 1.25));
  }

  protected onKey(event: KeyboardEvent): void {
    // Focus may leave a control that becomes disabled when a page or file changes.
    if (!this.dialog().nativeElement.open || event.ctrlKey || event.altKey || event.metaKey) return;
    // Let native player controls handle seeking, volume and fullscreen shortcuts.
    if (event.defaultPrevented || event.target instanceof HTMLMediaElement) return;
    if (this.playable() && event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    switch (event.key) {
      case 'ArrowLeft':
        this.changeFile(-1);
        break;
      case 'ArrowRight':
        this.changeFile(1);
        break;
      case 'PageUp':
        this.changePage(-1);
        break;
      case 'PageDown':
        this.changePage(1);
        break;
      case '+':
      case '=':
        this.changeZoom(1);
        break;
      case '-':
        this.changeZoom(-1);
        break;
      case '0':
        this.zoom.set(null);
        break;
      default:
        return;
    }
    event.preventDefault();
  }
}
