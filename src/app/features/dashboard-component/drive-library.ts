import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, concatMap, expand, finalize, from, last, reduce } from 'rxjs';
import { environment } from '../../../environments/environment';
import { MediaService } from '../../core/services/media-service';
import type { SharedItem } from '../../core/services/sharing-service';
import { Folder } from '../../shared/models/folder';
import { Media, MediaType } from '../../shared/models/media';

type Entry = Folder | Media | Pick<SharedItem, 'kind' | 'id' | 'starred'>;
type LibraryChange =
  | { action: 'import' }
  | { action: 'open'; kind: 'file' | 'folder'; shared: boolean }
  | { action: 'star'; kind: 'file' | 'folder'; id: string; starred: boolean; shared: boolean };

function kind(item: Entry) {
  if ('kind' in item) return item.kind;
  return 'filename' in item ? 'file' : 'folder';
}

function legacyKeys(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value.filter(
        (key): key is string =>
          typeof key === 'string' && /^(file|folder):[a-zA-Z0-9_-]{1,128}$/.test(key),
      ),
    ),
  ];
}

export function folderPath(folders: Folder[], id: string): Folder[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const path: Folder[] = [];
  let current = byId.get(id);
  while (current) {
    path.unshift(current);
    if (!current.parentFolderId) return path;
    byId.delete(current.id);
    current = byId.get(current.parentFolderId);
  }
  return [];
}

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let index = 0;
  while (bytes >= 1024 && index < units.length - 1) {
    bytes /= 1024;
    index++;
  }
  return Number(bytes.toFixed(1)) + ' ' + units[index];
}

export class Usage {
  bytes = 0;
  count = 0;
  readonly categories = [
    { type: MediaType.IMAGE, name: 'Images', color: 'bg-indigo-500', bytes: 0 },
    { type: MediaType.VIDEO, name: 'Videos', color: 'bg-violet-500', bytes: 0 },
    { type: MediaType.AUDIO, name: 'Audio', color: 'bg-amber-500', bytes: 0 },
    { type: MediaType.DOCUMENT, name: 'Documents', color: 'bg-teal-500', bytes: 0 },
    { type: MediaType.OTHER, name: 'Other', color: 'bg-slate-400', bytes: 0 },
  ];

  add(file: Media): void {
    this.bytes += file.size;
    this.count++;
    const category =
      this.categories.find((c) => c.type === file.mediaType) ?? this.categories.at(-1)!;
    category.bytes += file.size;
  }
}

// Scoped to the drive shell so writes can finish while navigating between views.
@Injectable({ providedIn: 'root' })
export class DriveLibrary {
  private readonly http = inject(HttpClient);
  private readonly media = inject(MediaService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly url = environment.apiBaseUrl + '/api/library';
  private readonly pending = signal(new Set<string>());
  private readonly changes = new Subject<LibraryChange>();
  readonly changed = this.changes.asObservable();
  readonly error = signal('');

  folders(section: 'starred' | 'recent') {
    return this.http.get<Folder[]>(this.url + '/' + section + '/folders');
  }

  saving(item: Entry): boolean {
    return this.pending().has(this.itemUrl(item));
  }

  toggleStar(item: Entry): void {
    if (this.saving(item)) return;
    const key = this.itemUrl(item);
    const starred = !item.starred;
    this.error.set('');
    this.pending.update((keys) => new Set(keys).add(key));
    this.http
      .put<void>(key + '/star', { starred })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() =>
          this.pending.update((keys) => {
            const next = new Set(keys);
            next.delete(key);
            return next;
          }),
        ),
      )
      .subscribe({
        next: () =>
          this.changes.next({
            action: 'star',
            kind: kind(item),
            id: item.id,
            starred,
            shared: 'kind' in item,
          }),
        error: () => this.error.set('Couldn’t save this star. Please try again.'),
      });
  }

  record(item: Entry): void {
    this.http
      .post<void>(this.itemUrl(item) + '/open', null)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.changes.next({ action: 'open', kind: kind(item), shared: 'kind' in item }),
        error: () => this.error.set('Couldn’t update Recent. Open the item again to retry.'),
      });
  }

  private itemUrl(item: Entry) {
    return (
      this.url +
      ('kind' in item ? '/shared/' : '/') +
      kind(item) +
      '/' +
      encodeURIComponent(item.id)
    );
  }

  importLegacy(userId: string): void {
    const key = 'telestore.library.' + userId;
    let raw: string | null;
    let saved: unknown;
    try {
      raw = localStorage.getItem(key);
      if (!raw) return;
      saved = JSON.parse(raw);
    } catch {
      return;
    }
    if (!saved || typeof saved !== 'object') return;
    const stars = legacyKeys('stars' in saved ? saved.stars : []);
    const recent = legacyKeys('recent' in saved ? saved.recent : []).slice(0, 60);
    if (!stars.length && !recent.length) return;

    const batches = [];
    for (let i = 0; i < Math.max(1, stars.length); i += 500) {
      batches.push({ userId, stars: stars.slice(i, i + 500), recent: i === 0 ? recent : [] });
    }
    from(batches)
      .pipe(
        concatMap((batch) => this.http.post<void>(this.url + '/import', batch)),
        last(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          try {
            if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
          } catch {
            // The server can safely replay an import if storage becomes unavailable.
          }
          this.changes.next({ action: 'import' });
        },
        error: () =>
          this.error.set('Couldn’t import your saved stars and history. Reload to retry.'),
      });
  }

  usage() {
    const page = (index: number) => this.media.getMedia(index, 100);
    return page(0).pipe(
      expand((result, index) =>
        result.content.length && index + 1 < result.totalPages ? page(index + 1) : EMPTY,
      ),
      reduce((usage, result) => {
        for (const file of result.content) usage.add(file);
        return usage;
      }, new Usage()),
    );
  }
}
