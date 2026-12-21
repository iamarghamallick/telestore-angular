import { Component, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { heroCloudArrowUp, heroXMark } from '@ng-icons/heroicons/outline';
import { UploadQueue } from '../../../core/services/upload-queue';
import { Folder } from '../../../shared/models/folder';

@Component({
  selector: 'app-file-upload',
  imports: [NgIcon],
  providers: [provideIcons({ heroCloudArrowUp, heroXMark })],
  host: {
    '(document:dragenter)': 'enter($event)',
    '(document:dragover)': 'over($event)',
    '(document:dragleave)': 'leave()',
    '(document:drop)': 'drop($event)',
    '(document:dragend)': 'reset()',
    '(window:blur)': 'reset()',
    '(document:keydown.escape)': 'reset()',
  },
  template: `
    <input
      #picker
      type="file"
      multiple
      hidden
      aria-label="Upload files"
      (change)="select(picker)"
    />
    @if (dragging() && !disabled()) {
      <div
        class="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-indigo-100/70 p-4 backdrop-blur-xs dark:bg-slate-950/75"
      >
        <div class="absolute inset-3 rounded-3xl border-2 border-dashed border-indigo-500"></div>
        <div
          class="grid w-full max-w-xs justify-items-center gap-2 rounded-2xl bg-white p-6 text-center shadow-xl dark:bg-slate-900"
        >
          <ng-icon name="heroCloudArrowUp" size="42" class="text-indigo-600 dark:text-indigo-400" />
          <p class="font-semibold text-slate-900 dark:text-white">Drop files to upload</p>
          <p class="w-full truncate text-sm text-slate-600 dark:text-slate-300">
            To {{ folder()?.name || 'My Drive' }}
          </p>
        </div>
      </div>
    }
    @if (skipped()) {
      <div
        role="alert"
        class="fixed top-4 left-1/2 z-40 flex w-max max-w-[95vw] -translate-x-1/2 items-center gap-2 rounded-xl bg-slate-900 py-2 pr-2 pl-4 text-sm text-white shadow-lg"
      >
        Folders were skipped. Drop individual files to upload them.
        <button
          type="button"
          aria-label="Dismiss notice"
          (click)="skipped.set(false)"
          class="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-slate-700"
        >
          <ng-icon name="heroXMark" size="18" />
        </button>
      </div>
    }
  `,
})
export class FileUpload {
  readonly folder = input.required<Folder | null>();
  readonly disabled = input(false);
  private readonly queue = inject(UploadQueue);
  private readonly picker = viewChild.required<ElementRef<HTMLInputElement>>('picker');
  private depth = 0;
  protected readonly dragging = signal(false);
  protected readonly skipped = signal(false);

  browse(): void {
    if (!this.disabled()) this.picker().nativeElement.click();
  }

  protected select(input: HTMLInputElement): void {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length || this.disabled()) return;
    this.skipped.set(false);
    this.queue.enqueue(files, this.folder());
  }

  protected enter(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    this.depth++;
    this.dragging.set(true);
  }

  protected over(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = this.disabled() ? 'none' : 'copy';
  }

  protected leave(): void {
    // Nested cards fire enter/leave pairs while dragging across the grid.
    if (this.depth > 0 && --this.depth === 0) this.reset();
  }

  protected reset(): void {
    this.depth = 0;
    this.dragging.set(false);
  }

  protected drop(event: DragEvent): void {
    this.reset();
    const data = event.dataTransfer;
    if (!data || (!data.files.length && !data.types.includes('Files'))) return;
    event.preventDefault();
    if (this.disabled()) return;

    const items = Array.from(data.items ?? []).filter((item) => item.kind === 'file');
    const files = items.length
      ? items.flatMap((item) => {
          if (item.webkitGetAsEntry?.()?.isDirectory) return [];
          const file = item.getAsFile();
          return file ? [file] : [];
        })
      : Array.from(data.files);
    this.skipped.set(files.length < items.length);
    this.queue.enqueue(files, this.folder());
  }
}
