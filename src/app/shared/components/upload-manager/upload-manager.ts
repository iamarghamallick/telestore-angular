import { Component, computed, effect, inject } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  heroArrowPath,
  heroCheckCircle,
  heroChevronDown,
  heroChevronUp,
  heroCloudArrowUp,
  heroDocument,
  heroExclamationCircle,
  heroFilm,
  heroMusicalNote,
  heroPhoto,
  heroXMark,
} from '@ng-icons/heroicons/outline';
import { UploadQueue } from '../../../core/services/upload-queue';

@Component({
  selector: 'app-upload-manager',
  imports: [NgIcon],
  providers: [
    provideIcons({
      heroArrowPath,
      heroCheckCircle,
      heroChevronDown,
      heroChevronUp,
      heroCloudArrowUp,
      heroDocument,
      heroExclamationCircle,
      heroFilm,
      heroMusicalNote,
      heroPhoto,
      heroXMark,
    }),
  ],
  templateUrl: './upload-manager.html',
})
export class UploadManager {
  protected readonly queue = inject(UploadQueue);
  protected readonly summary = computed(() => {
    const items = this.queue.items();
    const complete = items.filter((i) => i.status === 'complete').length;
    const failed = items.filter((i) => i.status === 'failed').length;
    const cancelled = items.filter((i) => i.status === 'cancelled').length;
    const title =
      complete === items.length
        ? complete === 1
          ? '1 file uploaded'
          : complete + ' files uploaded'
        : complete + ' of ' + items.length + ' uploaded';
    const details = [
      this.queue.pending() && this.queue.pending() + ' remaining',
      failed && failed + ' failed',
      cancelled && cancelled + ' cancelled',
    ]
      .filter(Boolean)
      .join(' · ');
    return { title, details };
  });

  constructor() {
    // A full page unload ends in-memory transfers. Normal router navigation is safe.
    effect((onCleanup) => {
      if (!this.queue.pending()) return;
      const warn = (event: BeforeUnloadEvent) => event.preventDefault();
      window.addEventListener('beforeunload', warn);
      onCleanup(() => window.removeEventListener('beforeunload', warn));
    });
  }

  protected toggle(): void {
    this.queue.minimized.update((value) => !value);
  }

  protected fileIcon(type: string): string {
    if (type.startsWith('image/')) return 'heroPhoto';
    if (type.startsWith('video/')) return 'heroFilm';
    if (type.startsWith('audio/')) return 'heroMusicalNote';
    return 'heroDocument';
  }
}
