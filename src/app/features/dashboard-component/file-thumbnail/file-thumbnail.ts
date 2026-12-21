import { Component, ElementRef, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { heroPlay } from '@ng-icons/heroicons/outline';
import { Media } from '../../../shared/models/media';
import { Thumbnail, ThumbnailService } from './thumbnail-service';

@Component({
  selector: 'app-file-thumbnail',
  imports: [NgIcon],
  providers: [provideIcons({ heroPlay })],
  host: { class: 'relative block size-full' },
  template: `
    @if (thumbnail(); as frame) {
      <img
        [src]="frame.src"
        alt=""
        class="size-full"
        [class]="kind() === 'pdf' ? 'object-cover object-top' : 'object-contain'"
        (error)="thumbnail.set(null)"
      />
      @if (kind() === 'video') {
        <span class="absolute inset-0 grid place-items-center text-white">
          <span
            class="grid size-9 place-items-center rounded-full bg-black/55 ring-1 ring-white/30 sm:size-11"
          >
            <ng-icon name="heroPlay" size="20" />
          </span>
        </span>
        @if (frame.duration) {
          <span
            class="absolute right-1.5 bottom-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums"
          >
            {{ frame.duration }}
          </span>
        }
      }
    } @else if (thumbnail() === null) {
      <span class="flex size-full items-center justify-center"><ng-content /></span>
    } @else {
      <span
        class="block size-full bg-slate-200/70 motion-safe:animate-pulse dark:bg-slate-700/70"
      ></span>
    }
  `,
})
export class FileThumbnail {
  readonly file = input.required<Media>();
  readonly kind = input.required<'image' | 'pdf' | 'video'>();
  private readonly thumbnails = inject(ThumbnailService);
  private readonly visible = signal(false);
  // Keep completed frames when the grid goes out of view. Reset only for a new file.
  protected readonly thumbnail = linkedSignal<Media, Thumbnail | null | undefined>({
    source: this.file,
    computation: () => undefined,
  });

  constructor() {
    const host = inject(ElementRef<HTMLElement>).nativeElement;
    effect((onCleanup) => {
      if (typeof IntersectionObserver === 'undefined') {
        this.visible.set(true);
        return;
      }
      const observer = new IntersectionObserver(
        (entries) => this.visible.set(entries[entries.length - 1].isIntersecting),
        { rootMargin: '160px' },
      );
      observer.observe(host);
      onCleanup(() => observer.disconnect());
    });

    effect((onCleanup) => {
      const file = this.file();
      if (!this.visible() || this.thumbnail() !== undefined) return;
      const subscription = this.thumbnails
        .load(file)
        .subscribe((frame) => this.thumbnail.set(frame));
      onCleanup(() => subscription.unsubscribe());
    });
  }
}
