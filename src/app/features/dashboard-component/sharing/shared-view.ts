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
  heroUsers,
} from '@ng-icons/heroicons/outline';
import { Observable } from 'rxjs';
import { AuthService } from '../../../core/services/auth-service';
import { SharingService, SharedItem, SharedListing } from '../../../core/services/sharing-service';
import { rememberShare } from '../../../core/guards/share-return';
import { MediaType } from '../../../shared/models/media';
import { formatBytes } from '../drive-library';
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
      heroUsers,
    }),
  ],
  templateUrl: './shared-view.html',
})
export class SharedView {
  readonly query = input('');
  readonly token = input<string | null>(null);
  readonly navigated = output<void>();
  private readonly api = inject(SharingService);
  private readonly auth = inject(AuthService);
  private readonly destroy = inject(DestroyRef);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly listing = signal<SharedListing | null>(null);
  protected readonly current = computed(() => this.listing()?.current);
  protected readonly stack = signal<string[]>([]);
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
    return (this.listing()?.items ?? []).filter(
      (item) => item.name.toLowerCase().includes(q) || item.owner.toLowerCase().includes(q),
    );
  });
  protected get signedIn() {
    return this.auth.isAuthenticated === true;
  }

  ngOnInit() {
    this.reload();
  }

  protected reload(message = '') {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    this.listing.set(null);
    this.api
      .list(this.token(), this.stack().at(-1))
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (listing) => {
          this.busy.set(false);
          this.listing.set(listing);
          this.status.set(message);
        },
        error: (err) => {
          this.busy.set(false);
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
    this.navigated.emit();
    this.reload();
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

  protected open(item: SharedItem) {
    if (this.busy()) return;
    if (item.kind === 'folder') {
      this.stack.update((path) => [...path, item.id]);
      this.navigated.emit();
      this.reload();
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
        this.navigated.emit();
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
