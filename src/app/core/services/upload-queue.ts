import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { DestroyRef, Service, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, Subscription } from 'rxjs';
import { Folder } from '../../shared/models/folder';
import { AuthService } from './auth-service';
import { MediaService } from './media-service';

const concurrency = 3;
type UploadStatus = 'queued' | 'uploading' | 'complete' | 'failed' | 'cancelled';

export interface UploadItem {
  id: number;
  file: File | null;
  name: string;
  type: string;
  folderId: string | null;
  folderName: string;
  status: UploadStatus;
  progress: number;
  error?: string;
}

// Shared across routes, but never across sign-ins. Each attempt uses its original folder.
@Service()
export class UploadQueue {
  private readonly media = inject(MediaService);
  private readonly entries = signal<UploadItem[]>([]);
  private readonly active = new Map<number, Subscription>();
  private readonly completed = new Subject<string | null>();
  private nextId = 0;

  readonly uploaded = this.completed.asObservable();
  readonly items = this.entries.asReadonly();
  readonly minimized = signal(false);
  readonly pending = computed(
    () => this.items().filter((i) => i.status === 'uploading' || i.status === 'queued').length,
  );

  constructor() {
    inject(AuthService)
      .isAuthenticated$.pipe(takeUntilDestroyed())
      .subscribe((signedIn) => {
        if (signedIn === false) this.reset();
      });
    inject(DestroyRef).onDestroy(() => this.reset());
  }

  enqueue(files: File[], folder: Folder | null): void {
    if (!files.length) return;
    const additions = files.map((file): UploadItem => ({
      id: this.nextId++,
      file,
      name: file.name,
      type: file.type,
      folderId: folder?.id ?? null,
      folderName: folder?.name ?? 'My Drive',
      status: 'queued',
      progress: 0,
    }));
    this.entries.update((items) =>
      items.every((item) => item.status === 'complete') ? additions : [...items, ...additions],
    );
    this.minimized.set(false);
    this.startWaiting();
  }

  cancel(id: number): void {
    const item = this.items().find((item) => item.id === id);
    if (!item || (item.status !== 'uploading' && item.status !== 'queued')) return;
    this.update(id, { status: 'cancelled', progress: 0 });
    this.active.get(id)?.unsubscribe();
    this.active.delete(id);
    this.startWaiting();
  }

  retry(id: number): void {
    const item = this.items().find((item) => item.id === id);
    if (!item || (item.status !== 'cancelled' && item.status !== 'failed')) return;
    this.update(id, { status: 'queued', progress: 0, error: undefined });
    this.startWaiting();
  }

  dismiss(): void {
    if (!this.pending()) this.reset();
  }

  private reset(): void {
    this.entries.set([]);
    for (const request of this.active.values()) request.unsubscribe();
    this.active.clear();
    this.minimized.set(false);
  }

  private update(id: number, changes: Partial<UploadItem>): void {
    this.entries.update((items) =>
      items.map((item) => (item.id === id ? { ...item, ...changes } : item)),
    );
  }

  private startWaiting(): void {
    while (this.active.size < concurrency) {
      const item = this.items().find((i) => i.status === 'queued');
      if (!item?.file) return;
      const { id, file, folderId } = item;
      const request = new Subscription();
      this.active.set(id, request);
      this.update(id, { status: 'uploading' });
      request.add(
        this.media.upload(file, folderId).subscribe({
          next: (event) => {
            if (event.type === HttpEventType.UploadProgress && event.total) {
              this.update(id, { progress: Math.floor((event.loaded / event.total) * 100) });
            } else if (event.type === HttpEventType.Response) {
              // Sending the last byte and successfully storing the file are separate events.
              this.update(id, { status: 'complete', progress: 100, file: null });
              this.active.delete(id);
              this.completed.next(folderId);
              this.startWaiting();
            }
          },
          error: (error: HttpErrorResponse) => {
            this.update(id, { status: 'failed', progress: 0, error: uploadError(error) });
            this.active.delete(id);
            this.startWaiting();
          },
        }),
      );
    }
  }
}

function uploadError(error: HttpErrorResponse): string {
  if (error.status === 0) return 'Connection lost. Check your network and retry.';
  if (error.status === 413) return 'File exceeds the upload limit.';
  if (error.status === 429) return 'Too many uploads. Retry in a moment.';
  return typeof error.error?.message === 'string' && error.error.message.trim()
    ? error.error.message
    : 'Upload failed. Please retry.';
}
