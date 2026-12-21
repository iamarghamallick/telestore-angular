import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  firstValueFrom,
  from,
  fromEvent,
  map,
  mergeMap,
  of,
  takeUntil,
} from 'rxjs';
import { FolderService } from '../../../core/services/folder-service';
import { MediaService } from '../../../core/services/media-service';
import { Folder } from '../../../shared/models/folder';
import { DashboardItem, itemName } from './drive-selection';

export type BulkAction = 'move' | 'delete' | 'download';
export interface Destination {
  id: string | null;
  path: string;
}

export function parentId(item: DashboardItem): string | null {
  return item.kind === 'folder' ? item.data.parentFolderId : item.data.folderId;
}

export class FolderTree {
  private readonly byId = new Map<string, Folder>();
  readonly children = new Map<string, Folder[]>();

  constructor(folders: Folder[]) {
    for (const folder of folders) {
      this.byId.set(folder.id, folder);
      if (!folder.parentFolderId) continue;
      const siblings = this.children.get(folder.parentFolderId) ?? [];
      siblings.push(folder);
      this.children.set(folder.parentFolderId, siblings);
    }
  }

  private path(id: string | null): Folder[] {
    const parts: Folder[] = [];
    const seen = new Set<string>();
    while (id) {
      const folder = this.byId.get(id);
      if (!folder || seen.has(id)) throw new Error('Folder list changed. Refresh and try again.');
      seen.add(id);
      parts.push(folder);
      id = folder.parentFolderId;
    }
    return parts.reverse();
  }

  // My Drive may display files from inside a selected folder. Process their parent only.
  roots(items: DashboardItem[]): DashboardItem[] {
    const selected = new Set(items.filter((i) => i.kind === 'folder').map((i) => i.data.id));
    if (!selected.size) return items;
    return items.filter((item) => {
      if (item.kind === 'folder') {
        const current = this.byId.get(item.data.id);
        if (
          !current ||
          current.parentFolderId !== item.data.parentFolderId ||
          current.name !== item.data.name
        ) {
          throw new Error('Folder list changed. Refresh and try again.');
        }
      }
      return !this.path(parentId(item)).some((folder) => selected.has(folder.id));
    });
  }

  destinations(items: DashboardItem[]): Destination[] {
    const selected = new Set(items.filter((i) => i.kind === 'folder').map((i) => i.data.id));
    const options: Destination[] = [];
    for (const id of [null, ...this.byId.keys()]) {
      const path = this.path(id);
      if (path.some((folder) => selected.has(folder.id))) continue;
      if (items.every((item) => parentId(item) === id)) continue;
      options.push({ id, path: ['My Drive', ...path.map((folder) => folder.name)].join(' / ') });
    }
    return options.sort((a, b) => a.path.localeCompare(b.path));
  }
}

@Injectable()
export class BulkOperations {
  private readonly media = inject(MediaService);
  private readonly folders = inject(FolderService);

  tree(action: BulkAction, items: DashboardItem[]): Observable<FolderTree> {
    return action === 'move' || items.some((item) => item.kind === 'folder')
      ? this.folders.getAllFolders().pipe(map((folders) => new FolderTree(folders)))
      : of(new FolderTree([]));
  }

  change(items: DashboardItem[], action: 'move' | 'delete', destination: string | null) {
    return from(items).pipe(
      mergeMap((item) => {
        let request: Observable<unknown>;
        if (action === 'delete') {
          request =
            item.kind === 'folder'
              ? this.folders.moveToTrash(item.data.id)
              : this.media.moveToTrash(item.data.id);
        } else {
          request =
            item.kind === 'folder'
              ? this.folders.updateFolder(item.data.id, item.data.name, destination)
              : this.media.update(item.data.id, { folderId: destination });
        }
        return request.pipe(
          map(() => ({ item, failed: false })),
          catchError(() => of({ item, failed: true })),
        );
      }, 3),
    );
  }

  async download(
    items: DashboardItem[],
    tree: FolderTree,
    signal: AbortSignal,
    report: (name: string) => void,
  ): Promise<void> {
    const single = items.length === 1 ? items[0] : undefined;
    let blob: Blob;
    let filename: string;
    if (single?.kind === 'media') {
      filename = single.data.filename;
      report(filename);
      blob = await read(this.media.download(single.data.id), signal);
    } else {
      const { downloadZip } = await import('client-zip');
      filename = (single ? safeName(itemName(single)) : 'TeleStore') + '.zip';
      blob = await downloadZip(this.entries(items, tree, signal, report)).blob();
    }
    signal.throwIfAborted();
    const anchor = document.createElement('a');
    anchor.download = filename;
    anchor.href = URL.createObjectURL(blob);
    anchor.hidden = true;
    document.body.append(anchor);
    try {
      anchor.click();
    } finally {
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(anchor.href), 30_000);
    }
  }

  // Read one original at a time. The archive includes empty directories and every file page.
  async *entries(
    items: DashboardItem[],
    tree: FolderTree,
    signal: AbortSignal,
    report: (name: string) => void,
    prefix = '',
    used = new Set<string>(),
  ): AsyncGenerator<{ name: string; input: Blob } | { name: string }> {
    for (const item of items) {
      signal.throwIfAborted();
      const name = prefix + uniqueName(itemName(item), used);
      report(name);
      if (item.kind === 'media') {
        yield { name, input: await read(this.media.download(item.data.id), signal) };
        continue;
      }

      const path = name + '/';
      yield { name: path };
      const names = new Set<string>();
      const children = tree.children.get(item.data.id) ?? [];
      yield* this.entries(
        children.map((data) => ({ kind: 'folder', data })),
        tree,
        signal,
        report,
        path,
        names,
      );
      for (let page = 0; ; page++) {
        const result = await read(this.media.getMedia(page, 100, item.data.id), signal);
        yield* this.entries(
          result.content.map((data) => ({ kind: 'media', data })),
          tree,
          signal,
          report,
          path,
          names,
        );
        if (page + 1 >= result.totalPages || !result.content.length) break;
      }
    }
  }
}

function read<T>(request: Observable<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return firstValueFrom(request.pipe(takeUntil(fromEvent(signal, 'abort'))));
}

function safeName(name: string): string {
  return (
    name
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
      .trim()
      .replace(/[. ]+$/, '') || 'Untitled'
  );
}

function uniqueName(name: string, used: Set<string>): string {
  const clean = safeName(name);
  const dot = clean.lastIndexOf('.');
  const base = dot > 0 ? clean.slice(0, dot) : clean;
  let result = clean;
  for (let n = 2; used.has(result.toLowerCase()); n++) {
    result = base + ' (' + n + ')' + clean.slice(base.length);
  }
  used.add(result.toLowerCase());
  return result;
}
