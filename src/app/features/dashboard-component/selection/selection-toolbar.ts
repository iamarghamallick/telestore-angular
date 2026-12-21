import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  heroArrowDownTray,
  heroArrowsRightLeft,
  heroDocument,
  heroFolder,
  heroHome,
  heroTrash,
  heroXMark,
} from '@ng-icons/heroicons/outline';
import { Subscription } from 'rxjs';
import { BulkAction, BulkOperations, Destination, parentId } from './bulk-operations';
import { DashboardItem, DriveSelection, itemName } from './drive-selection';

@Component({
  selector: 'app-selection-toolbar',
  imports: [NgIcon],
  providers: [
    BulkOperations,
    provideIcons({
      heroArrowDownTray,
      heroArrowsRightLeft,
      heroDocument,
      heroFolder,
      heroHome,
      heroTrash,
      heroXMark,
    }),
  ],
  templateUrl: './selection-toolbar.html',
})
export class SelectionToolbar {
  readonly selection = input.required<DriveSelection>();
  readonly changed = output<void>();
  readonly action = signal<BulkAction | null>(null);
  private readonly operations = inject(BulkOperations);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private lookup?: Subscription;
  private controller?: AbortController;
  protected readonly itemName = itemName;
  protected readonly roots = signal<DashboardItem[]>([]);
  protected readonly destinations = signal<Destination[]>([]);
  protected readonly destination = signal<Destination | null>(null);
  protected readonly targets = computed(() => {
    const destination = this.destination();
    return destination
      ? this.roots().filter((item) => parentId(item) !== destination.id)
      : this.roots();
  });
  protected readonly error = signal('');
  protected readonly loading = signal(false);
  protected readonly running = signal(false);
  protected readonly progress = signal('');
  protected readonly failed = signal<DashboardItem[]>([]);

  constructor() {
    this.destroyRef.onDestroy(() => this.controller?.abort());
  }

  protected start(action: BulkAction): void {
    const items = this.selection().selected();
    if (this.action() || !items.length) return;
    this.action.set(action);
    this.error.set('');
    this.failed.set([]);
    this.roots.set([]);
    this.destination.set(null);
    this.destinations.set([]);
    this.progress.set('');
    this.loading.set(true);
    this.dialog().nativeElement.showModal();
    this.lookup = this.operations
      .tree(action, items)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (tree) => {
          this.loading.set(false);
          try {
            const roots = tree.roots(items);
            this.roots.set(roots);
            if (action === 'move') this.destinations.set(tree.destinations(roots));
            if (action === 'download') {
              const controller = new AbortController();
              this.controller = controller;
              this.running.set(true);
              this.operations
                .download(roots, tree, controller.signal, (name) => this.progress.set(name))
                .then(() => {
                  if (!controller.signal.aborted) this.close();
                })
                .catch(() => {
                  if (controller.signal.aborted) return;
                  this.running.set(false);
                  this.error.set('Could not prepare the download. No partial archive was saved.');
                });
            }
          } catch {
            this.error.set('Folder information is out of date. Refresh and try again.');
          }
        },
        error: () => {
          this.loading.set(false);
          this.error.set('Could not load the folder list. Please try again.');
        },
      });
  }

  protected confirm(): void {
    const action = this.action();
    const items = this.targets();
    if (this.loading() || this.running() || this.error() || !items.length) return;
    if (action !== 'move' && action !== 'delete') return;
    if (action === 'move' && !this.destination()) return;
    this.running.set(true);
    const failed: DashboardItem[] = [];
    let processed = 0;
    this.progress.set('0 of ' + items.length);
    this.operations
      .change(items, action, this.destination()?.id ?? null)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (result.failed) failed.push(result.item);
          this.progress.set(++processed + ' of ' + items.length);
        },
        complete: () => {
          if (this.destroyRef.destroyed) return;
          this.running.set(false);
          this.selection().keep(failed);
          if (failed.length !== items.length) this.changed.emit();
          if (failed.length) {
            this.failed.set(failed);
            this.error.set(
              action === 'delete'
                ? 'These items could not be moved to Trash. They remain selected.'
                : 'Could not move the following items. They remain selected.',
            );
          } else {
            this.close();
          }
        },
      });
  }

  protected close(): void {
    if (this.running() && this.action() !== 'download') return;
    this.lookup?.unsubscribe();
    this.controller?.abort();
    this.controller = undefined;
    this.running.set(false);
    this.action.set(null);
    this.dialog().nativeElement.close();
  }
}
