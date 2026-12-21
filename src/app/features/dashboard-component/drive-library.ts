import { Injectable, WritableSignal, inject, signal } from '@angular/core';
import { EMPTY, defer, expand, reduce } from 'rxjs';
import { MediaService } from '../../core/services/media-service';
import { Folder } from '../../shared/models/folder';
import { Media, MediaType } from '../../shared/models/media';

type Entry = Folder | Media;
interface Preferences {
  stars: string[];
  recent: string[];
}

function key(item: Entry): string {
  return ('filename' in item ? 'file:' : 'folder:') + item.id;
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

// The API has no favorites or activity endpoints. Persist only account-scoped item IDs.
@Injectable({ providedIn: 'root' })
export class DriveLibrary {
  private readonly media = inject(MediaService);
  private readonly accounts = new Map<string, WritableSignal<Preferences>>();

  private preferences(userId: string) {
    let state = this.accounts.get(userId);
    if (!state) {
      const initial: Preferences = { stars: [], recent: [] };
      try {
        const saved =
          userId && JSON.parse(localStorage.getItem('telestore.library.' + userId) ?? 'null');
        if (Array.isArray(saved?.stars)) initial.stars = saved.stars;
        if (Array.isArray(saved?.recent)) initial.recent = saved.recent;
      } catch {
        /* Browser storage can be unavailable. */
      }
      state = signal(initial);
      this.accounts.set(userId, state);
    }
    return state;
  }

  private save(item: Entry, update: (current: Preferences) => Preferences): void {
    const state = this.preferences(item.userId);
    state.update(update);
    if (!item.userId) return;
    try {
      localStorage.setItem('telestore.library.' + item.userId, JSON.stringify(state()));
    } catch {
      /* Keep changes in memory for the open drive. */
    }
  }

  starred(item: Entry): boolean {
    return this.preferences(item.userId)().stars.includes(key(item));
  }

  toggleStar(item: Entry): void {
    const id = key(item);
    this.save(item, ({ stars, recent }) => ({
      stars: stars.includes(id) ? stars.filter((value) => value !== id) : [id, ...stars],
      recent,
    }));
  }

  record(item: Entry): void {
    const id = key(item);
    this.save(item, ({ stars, recent }) => ({
      stars,
      recent: [id, ...recent.filter((value) => value !== id)].slice(0, 60),
    }));
  }

  recentIndex(item: Entry): number {
    return this.preferences(item.userId)().recent.indexOf(key(item));
  }

  // Stop reading metadata as soon as all saved files have been found.
  // Storage must visit every page, but only retains counters.
  scan(section: 'starred' | 'recent' | 'storage') {
    const page = (index: number) => this.media.getMedia(index, 100);
    return defer(() => {
      let missing: Set<string> | undefined;
      return page(0).pipe(
        expand((result, index) => {
          if (!result.content.length || index + 1 >= result.totalPages) return EMPTY;
          if (section !== 'storage') {
            if (!missing) {
              const prefs = this.preferences(result.content[0].userId)();
              const ids = section === 'starred' ? prefs.stars : prefs.recent;
              missing = new Set(
                ids.filter((id) => typeof id === 'string' && id.startsWith('file:')),
              );
            }
            for (const file of result.content) missing.delete(key(file));
            if (!missing.size) return EMPTY;
          }
          return page(index + 1);
        }),
        reduce(
          (output, result) => {
            for (const file of result.content) {
              if (section === 'storage') output.usage.add(file);
              else if (section === 'starred' ? this.starred(file) : this.recentIndex(file) >= 0)
                output.files.push(file);
            }
            return output;
          },
          { files: [] as Media[], usage: new Usage() },
        ),
      );
    });
  }
}
