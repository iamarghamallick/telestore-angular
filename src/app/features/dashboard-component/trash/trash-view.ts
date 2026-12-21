import { DatePipe } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  heroArrowPath,
  heroArrowUturnLeft,
  heroDocument,
  heroFolder,
  heroTrash,
  heroXMark,
} from '@ng-icons/heroicons/outline';
import { Observable, catchError, from, interval, map, mergeMap, of, toArray } from 'rxjs';
import { Restored, TrashEntry, TrashService } from '../../../core/services/trash-service';
import { formatBytes } from '../drive-library';

@Component({
  selector: 'app-trash-view',
  imports: [DatePipe, NgIcon],
  providers: [
    provideIcons({
      heroArrowPath,
      heroArrowUturnLeft,
      heroDocument,
      heroFolder,
      heroTrash,
      heroXMark,
    }),
  ],
  templateUrl: './trash-view.html',
  host: { '(document:keydown)': 'onKey($event)' },
})
export class TrashView {
  readonly query = input('');
  private readonly trash = inject(TrashService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly entries = signal<TrashEntry[]>([]);
  private readonly now = signal(Date.now());
  private anchor?: string;

  readonly confirming = signal<TrashEntry[] | null>(null);
  protected readonly formatBytes = formatBytes;
  protected readonly loading = signal(false);
  protected readonly working = signal(false);
  protected readonly error = signal('');
  protected readonly status = signal('');
  protected readonly filter = computed(() => this.query().trim().toLowerCase());
  protected readonly limit = linkedSignal({ source: this.filter, computation: () => 100 });
  protected readonly matches = computed(() => {
    const query = this.filter();
    const time = this.now();
    return this.entries().filter(
      (item) => Date.parse(item.expiresAt) > time && item.name.toLowerCase().includes(query),
    );
  });
  protected readonly visible = computed(() => this.matches().slice(0, this.limit()));
  protected readonly ids = linkedSignal({
    source: this.filter,
    computation: () => new Set<string>(),
  });
  protected readonly selected = computed(() =>
    this.matches().filter((entry) => this.ids().has(entry.id)),
  );

  constructor() {
    this.reload();
    interval(60000)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.now.set(Date.now()));
  }

  protected reload(): void {
    if (this.working() || this.loading()) return;
    this.loading.set(true);
    this.status.set('');
    this.error.set('');
    this.clear();
    this.trash
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => {
          this.now.set(Date.now());
          this.entries.set(items);
          this.loading.set(false);
        },
        error: () => {
          this.entries.set([]);
          this.loading.set(false);
          this.error.set('Could not load Trash. Refresh to try again.');
        },
      });
  }

  protected daysLeft(entry: TrashEntry): string {
    const days = Math.ceil((Date.parse(entry.expiresAt) - this.now()) / 86400000);
    return days === 1 ? 'Less than a day' : days + ' days';
  }

  protected clear(): void {
    this.anchor = undefined;
    this.ids.set(new Set());
  }

  protected selectAll(): void {
    this.ids.set(new Set(this.matches().map((item) => item.id)));
    this.anchor = this.matches()[0]?.id;
  }

  protected toggle(item: TrashEntry, event: MouseEvent) {
    if (this.working()) return;
    const items = this.matches();
    const start = items.findIndex((i) => i.id === this.anchor);
    const next = new Set(this.ids());
    if (event.shiftKey && start !== -1) {
      const end = items.indexOf(item);
      if (!event.ctrlKey && !event.metaKey) next.clear();
      for (const entry of items.slice(Math.min(start, end), Math.max(start, end) + 1))
        next.add(entry.id);
    } else {
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      this.anchor = item.id;
    }
    this.ids.set(next);
    if (event.target instanceof HTMLInputElement) event.target.checked = next.has(item.id);
  }

  protected onKey(event: KeyboardEvent): void {
    if (
      event.defaultPrevented ||
      this.working() ||
      document.querySelector('dialog[open], [role="dialog"]')
    )
      return;
    if (
      event.target instanceof Element &&
      event.target.closest('input:not([type=checkbox]), textarea, select, [contenteditable=true]')
    )
      return;
    if (event.key === 'Escape') this.clear();
    if (
      (event.ctrlKey || event.metaKey) &&
      event.key.toLowerCase() === 'a' &&
      this.matches().length
    ) {
      event.preventDefault();
      this.selectAll();
    }
  }

  protected ask(entries: TrashEntry[]): void {
    if (!entries.length || this.working() || this.confirming()) return;
    this.confirming.set(entries);
    this.dialog().nativeElement.showModal();
  }

  protected cancel(): void {
    this.dialog().nativeElement.close();
    this.confirming.set(null);
  }

  protected purge(): void {
    const confirmed = this.confirming();
    if (!confirmed) return;
    this.cancel();
    this.apply(confirmed, false);
  }

  protected restore(entries: TrashEntry[]): void {
    this.apply(entries, true);
  }

  private apply(entries: TrashEntry[], restore: boolean): void {
    if (!entries.length || this.working()) return;
    this.working.set(true);
    this.error.set('');
    let completed = 0;
    this.status.set(restore ? 'Restoring…' : 'Deleting permanently…');
    // Snapshot IDs ensure that Empty Trash never includes newly trashed items.
    from(entries)
      .pipe(
        mergeMap((entry) => {
          const request: Observable<Restored | null> = restore
            ? this.trash.restore(entry.id)
            : this.trash.deleteForever(entry.id).pipe(map(() => null));
          return request.pipe(
            map((result) => ({ entry, result, failed: false })),
            catchError(() => of({ entry, result: null, failed: true })),
          );
        }, 3),
        map((result) => {
          this.status.set(++completed + ' of ' + entries.length);
          return result;
        }),
        toArray(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((results) => {
        const removed = new Set(results.filter((r) => !r.failed).map((r) => r.entry.id));
        this.entries.update((items) => items.filter((item) => !removed.has(item.id)));
        this.working.set(false);
        this.clear();
        this.status.set('');
        if (removed.size) {
          const one = results[0];
          if (results.length === 1 && one.result) {
            this.status.set(
              'Restored “' +
                one.result.name +
                '” to ' +
                (one.result.parentId ? 'its original folder.' : 'My Drive.'),
            );
          } else {
            this.status.set(
              removed.size +
                (removed.size === 1 ? ' item ' : ' items ') +
                (restore ? 'restored.' : 'permanently deleted.'),
            );
          }
        }
        if (removed.size < results.length) {
          this.ids.set(new Set(results.filter((r) => r.failed).map((r) => r.entry.id)));
          this.error.set(
            'Some items could not be ' +
              (restore ? 'restored' : 'deleted') +
              '. Refresh Trash and try again.',
          );
        }
      });
  }
}
