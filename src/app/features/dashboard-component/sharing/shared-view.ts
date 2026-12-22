import { DatePipe } from '@angular/common';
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
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  heroArrowDownTray,
  heroArrowLeft,
  heroArrowPath,
  heroArrowUpTray,
  heroDocument,
  heroFolder,
  heroFolderPlus,
  heroPencilSquare,
  heroStar,
  heroUsers,
} from '@ng-icons/heroicons/outline';
import { heroStarSolid } from '@ng-icons/heroicons/solid';
import { Observable } from 'rxjs';
import { AuthService } from '../../../core/services/auth-service';
import { SharingService, SharedItem, SharedListing } from '../../../core/services/sharing-service';
import { rememberShare } from '../../../core/guards/share-return';
import { MediaSortField, MediaType, SortDirection } from '../../../shared/models/media';
import { DriveLibrary, formatBytes } from '../drive-library';
import { FilePreview } from '../file-preview/file-preview';
import { PreviewFile, PreviewSelection, previewKind } from '../file-preview/preview-file';

type Edit = { item: SharedItem; action: 'rename' | 'folder' | 'replace' | 'upload' };

@Component({
  selector: 'app-shared-view',
  imports: [DatePipe, FilePreview, NgIcon, RouterLink],
  providers: [
    provideIcons({
      heroArrowDownTray,
      heroArrowLeft,
      heroArrowPath,
      heroArrowUpTray,
      heroDocument,
      heroFolder,
      heroFolderPlus,
      heroPencilSquare,
      heroStar,
      heroStarSolid,
      heroUsers,
    }),
  ],
  templateUrl: './shared-view.html',
})
export class SharedView {
  readonly query = input('');
  readonly token = input<string | null>(null);
  readonly collection = input<'starred' | 'recent' | null>(null);
  readonly typeFilter = input<MediaType | ''>('');
  readonly sortBy = input<MediaSortField>('createdAt');
  readonly sortDir = input<SortDirection>('desc');
  readonly grid = input(false);
  readonly navigated = output<boolean>();
  protected readonly library = inject(DriveLibrary);
  private readonly api = inject(SharingService);
  private readonly auth = inject(AuthService);
  private readonly destroy = inject(DestroyRef);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly listing = signal<SharedListing | null>(null);
  protected readonly current = computed(() => this.listing()?.current);
  protected readonly stack = signal<string[]>([]);
  protected readonly embedded = computed(() => !!this.collection() && !this.stack().length);
  private refreshPending = false;
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly status = signal('');
  protected readonly edit = signal<Edit | null>(null);
  protected readonly name = signal('');
  protected readonly source = signal<File | null>(null);
  protected readonly editError = signal('');
  protected readonly preview = signal<PreviewSelection<PreviewFile> | null>(null);
  protected readonly formatBytes = formatBytes;
  protected readonly items = computed(() => {
    const q = this.query().trim().toLowerCase();
    const type = this.embedded() && this.typeFilter();
    const matches = (this.listing()?.items ?? []).filter(
      (item) =>
        (!type || item.mediaType === type) &&
        (item.name.toLowerCase().includes(q) || item.owner.toLowerCase().includes(q)),
    );
    if (this.embedded() && this.collection() === 'starred') {
      const direction = this.sortDir() === 'asc' ? 1 : -1;
      matches.sort((a, b) => {
        const field = this.sortBy();
        const order =
          field === 'size'
            ? (a.size ?? 0) - (b.size ?? 0)
            : field === 'filename'
              ? a.name.localeCompare(b.name)
              : (a.updatedAt ?? '').localeCompare(b.updatedAt ?? '');
        return direction * order;
      });
    }
    return matches;
  });
  // Keep the empty state hidden until both the shared and owned requests have settled.
  readonly showSection = computed(
    () =>
      !this.embedded() ||
      !this.listing() ||
      !!this.items().length ||
      !!this.error() ||
      !!this.status(),
  );
  protected get signedIn() {
    return this.auth.isAuthenticated === true;
  }

  ngOnInit() {
    if (this.token() === null) {
      this.library.changed.pipe(takeUntilDestroyed(this.destroy)).subscribe((change) => {
        if (change.action === 'import' || !change.shared) return;
        if (change.action === 'open' && !(this.embedded() && this.collection() === 'recent'))
          return;
        if (this.busy()) {
          this.refreshPending = true;
          return;
        }
        if (change.action === 'open') {
          this.reload('', false, true);
          return;
        }
        const matches = (item: SharedItem) => item.kind === change.kind && item.id === change.id;
        const update = (item: SharedItem) =>
          matches(item) ? { ...item, starred: change.starred } : item;
        const starred = this.embedded() && this.collection() === 'starred';
        if (starred && change.starred && !this.listing()?.items.some(matches)) {
          this.reload('', false, true);
          return;
        }
        this.listing.update(
          (listing) =>
            listing && {
              current: listing.current ? update(listing.current) : null,
              items: listing.items.map(update).filter((item) => !starred || item.starred),
            },
        );
      });
    }
    this.reload();
  }

  refresh() {
    if (!this.busy() && !this.edit() && !this.preview()) this.reload('', false, true);
  }

  protected reload(message = '', recordFolder = false, background = false) {
    if (this.busy()) return;
    this.refreshPending = false;
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    if (!background) this.listing.set(null);
    this.api
      .list(this.token(), this.stack().at(-1), this.collection())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (listing) => {
          this.busy.set(false);
          this.listing.set(listing);
          this.status.set(message);
          if (recordFolder && listing.current?.kind === 'folder' && this.token() === null) {
            this.library.record(listing.current);
          }
          if (this.refreshPending) this.reload('', false, true);
        },
        error: (err) => {
          this.busy.set(false);
          this.listing.set(null);
          this.error.set(
            err.status === 404 || err.status === 403
              ? 'This item is unavailable. The owner may have removed access or moved it to Trash.'
              : 'Could not load shared items. Try refreshing.',
          );
        },
      });
  }

  protected back() {
    if (this.busy()) return;
    this.stack.update((path) => path.slice(0, -1));
    this.navigated.emit(this.stack().length > 0);
    this.reload('', true);
  }

  protected canEdit(item: SharedItem) {
    return this.signedIn && item.role === 'EDITOR';
  }
  protected saveReturn() {
    rememberShare('/share#' + this.token());
  }

  private asFile(item: SharedItem): PreviewFile {
    return {
      id: item.id,
      filename: item.name,
      size: item.size ?? 0,
      mimeType: item.mimeType ?? '',
      extension: item.extension ?? '',
      mediaType: item.mediaType ?? MediaType.OTHER,
    };
  }
  protected canPreview(item: SharedItem) {
    return item.kind === 'file' && !!previewKind(this.asFile(item));
  }

  protected recordFile(id: string) {
    if (this.token() === null) this.library.record({ kind: 'file', id });
  }

  protected open(item: SharedItem) {
    if (this.busy()) return;
    if (item.kind === 'folder') {
      this.stack.update((path) => [...path, item.id]);
      this.navigated.emit(true);
      this.reload('', true);
    } else if (this.canPreview(item)) {
      const files = this.items()
        .filter((f) => this.canPreview(f))
        .map((f) => this.asFile(f));
      const token = this.token();
      this.preview.set({
        files,
        index: files.findIndex((f) => f.id === item.id),
        download: (id) => this.api.download(id, token),
      });
    } else this.download(item);
  }

  protected download(item: SharedItem) {
    if (this.busy()) return;
    this.error.set('');
    this.status.set('Downloading ' + item.name + '…');
    this.busy.set(true);
    this.api
      .download(item.id, this.token())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (blob) => {
          const anchor = document.createElement('a');
          const url = URL.createObjectURL(blob);
          anchor.href = url;
          anchor.download = item.name;
          anchor.click();
          setTimeout(() => URL.revokeObjectURL(url), 30000);
          this.busy.set(false);
          this.status.set('');
          this.recordFile(item.id);
          if (this.refreshPending) this.reload('', false, true);
        },
        error: () => {
          this.busy.set(false);
          this.status.set('');
          this.error.set('Download failed. Refresh to check your access.');
        },
      });
  }

  protected start(item: SharedItem, action: Edit['action']) {
    if (!this.canEdit(item) || this.busy()) return;
    this.source.set(null);
    this.name.set(action === 'rename' ? item.name : '');
    this.editError.set('');
    this.edit.set({ item, action });
    this.dialog().nativeElement.showModal();
  }
  protected cancel() {
    if (this.busy()) return;
    this.dialog().nativeElement.close();
    this.edit.set(null);
  }
  protected save() {
    const edit = this.edit();
    if (this.busy() || !edit || !this.canEdit(edit.item)) return;
    const { item, action } = edit;
    const name = this.name().trim();
    const file = this.source();
    const token = this.token();
    let request: Observable<void>;
    if (action === 'rename' || action === 'folder') {
      if (!name) return;
      request =
        action === 'folder'
          ? this.api.create(item, name, token)
          : this.api.rename(item, name, token);
    } else {
      if (!file) return;
      request = this.api.upload(item, file, token);
    }
    this.busy.set(true);
    this.editError.set('');
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.busy.set(false);
        this.cancel();
        this.navigated.emit(this.stack().length > 0);
        this.reload(
          {
            rename: 'Item renamed.',
            folder: 'Folder created.',
            upload: 'File uploaded.',
            replace: 'File replaced.',
          }[action],
        );
      },
      error: (err) => {
        this.busy.set(false);
        this.editError.set(
          [400, 409].includes(err.status) && err.error?.message
            ? err.error.message
            : 'Could not save changes. Refresh and check your permission.',
        );
      },
    });
  }
}
