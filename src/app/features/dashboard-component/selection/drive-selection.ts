import { Signal, computed, linkedSignal } from '@angular/core';
import { Folder } from '../../../shared/models/folder';
import { Media } from '../../../shared/models/media';

export type DashboardItem = { kind: 'folder'; data: Folder } | { kind: 'media'; data: Media };

export function itemKey(item: DashboardItem): string {
  return item.kind + '-' + item.data.id;
}

export function itemName(item: DashboardItem): string {
  return item.kind === 'folder' ? item.data.name : item.data.filename;
}

// Selection follows the displayed order, including the boundary between folders and files.
export class DriveSelection {
  private anchor?: string;
  readonly items = computed<DashboardItem[]>(() => [
    ...this.folders().map((data) => ({ kind: 'folder' as const, data })),
    ...this.files().map((data) => ({ kind: 'media' as const, data })),
  ]);
  private readonly order = computed(() => this.items().map(itemKey));
  private readonly keys = linkedSignal<string[], Set<string>>({
    source: this.order,
    computation: (order, previous) => new Set(order.filter((key) => previous?.value.has(key))),
  });
  readonly selected = computed(() => this.items().filter((item) => this.keys().has(itemKey(item))));
  readonly count = computed(() => this.selected().length);

  constructor(
    private folders: Signal<Folder[]>,
    private files: Signal<Media[]>,
  ) {}

  has(key: string): boolean {
    return this.keys().has(key);
  }

  clear(): void {
    this.anchor = undefined;
    this.keys.set(new Set());
  }

  selectAll(): void {
    this.anchor = this.order()[0];
    this.keys.set(new Set(this.order()));
  }

  keep(items: DashboardItem[]): void {
    this.anchor = undefined;
    this.keys.set(new Set(items.map(itemKey)));
  }

  toggle(key: string, event: MouseEvent): void {
    const order = this.order();
    const start = this.anchor ? order.indexOf(this.anchor) : -1;
    const end = order.indexOf(key);
    if (end < 0) return;
    const next = new Set(this.keys());
    if (event.shiftKey && start >= 0) {
      if (!event.ctrlKey && !event.metaKey) next.clear();
      for (const entry of order.slice(Math.min(start, end), Math.max(start, end) + 1)) {
        next.add(entry);
      }
    } else {
      this.anchor = key;
      if (next.has(key)) next.delete(key);
      else next.add(key);
    }
    this.keys.set(next);
    // A Shift-click can include an already checked box in the new range.
    if (event.target instanceof HTMLInputElement) event.target.checked = next.has(key);
  }
}
