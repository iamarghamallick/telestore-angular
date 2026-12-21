import { Component, DestroyRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, auditTime, filter } from 'rxjs';
import { DatePipe } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  heroArrowDownTray,
  heroUsers,
  heroFolder,
  heroStar,
  heroEllipsisVertical,
  heroPencilSquare,
  heroTrash,
  heroMagnifyingGlass,
  heroChevronRight,
  heroXMark,
  heroArrowPath,
  heroDocument,
  heroEye,
  heroPlayCircle,
  heroPhoto,
  heroFilm,
  heroMusicalNote,
  heroHome,
  heroArrowsRightLeft,
  heroClock,
  heroListBullet,
  heroSquares2x2,
  heroCheck,
} from '@ng-icons/heroicons/outline';

import { FolderService } from '../../core/services/folder-service';
import { MediaService } from '../../core/services/media-service';
import { UploadQueue } from '../../core/services/upload-queue';
import { FileUpload } from './file-upload/file-upload';
import { Folder } from '../../shared/models/folder';
import { Media, MediaSortField, MediaType, SortDirection } from '../../shared/models/media';
import { FilePreview } from './file-preview/file-preview';
import { previewIcons, previewKind, PreviewSelection } from './file-preview/preview-file';
import { FileThumbnail } from './file-thumbnail/file-thumbnail';
import { ThumbnailService } from './file-thumbnail/thumbnail-service';
import { DashboardItem, DriveSelection } from './selection/drive-selection';
import { SelectionToolbar } from './selection/selection-toolbar';
import { DriveSection, driveSections } from './drive-sections';
import { DriveLibrary, Usage, folderPath, formatBytes } from './drive-library';

type DriveView = 'list' | 'grid';
const viewKey = 'telestore.driveView';

function savedView(): DriveView {
  try {
    return localStorage.getItem(viewKey) === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
}

@Component({
  selector: 'app-dashboard-component',
  imports: [DatePipe, NgIcon, FilePreview, FileThumbnail, FileUpload, SelectionToolbar],
  host: { '(document:keydown)': 'onSelectionKey($event)' },
  providers: [
    ThumbnailService,
    provideIcons({
      heroArrowDownTray,
      heroUsers,
      heroFolder,
      heroStar,
      heroEllipsisVertical,
      heroPencilSquare,
      heroTrash,
      heroMagnifyingGlass,
      heroChevronRight,
      heroXMark,
      heroArrowPath,
      heroDocument,
      heroEye,
      heroPlayCircle,
      heroPhoto,
      heroFilm,
      heroMusicalNote,
      heroHome,
      heroArrowsRightLeft,
      heroClock,
      heroListBullet,
      heroSquares2x2,
      heroCheck,
    }),
  ],
  templateUrl: './dashboard-component.html',
})
export class DashboardComponent {
  readonly section = input<DriveSection>('my-drive');
  readonly folderId = input<string | null>();
  readonly navigationOpen = input(false);
  readonly folderRequested = output<string | null>();
  readonly title = computed(() => driveSections.find(({id}) => id === this.section())!.name);
  readonly unavailable = computed(() => this.section() === 'shared' || this.section() === 'trash');
  readonly personal = computed(() => this.section() === 'starred' || this.section() === 'recent');
  readonly library = inject(DriveLibrary);
  readonly fileSize = formatBytes;
  readonly usage = signal<Usage | null>(null);
  readonly usageError = signal(false);
  private readonly uploader = viewChild.required(FileUpload);
  private usageRequest?: Subscription;
  private savedFiles: Media[] | null = null;
  private folderService = inject(FolderService);
  private mediaService = inject(MediaService);
  private readonly uploads = inject(UploadQueue);
  private readonly destroyRef = inject(DestroyRef);
  private mediaRequest?: Subscription;
  private folderRequest?: Subscription;

  readonly MediaType = MediaType;
  readonly view = signal<DriveView>(savedView());
  readonly viewOptions = [
    { value: 'list', label: 'List view', icon: 'heroListBullet' },
    { value: 'grid', label: 'Grid view', icon: 'heroSquares2x2' },
  ] as const;
  readonly mediaTypeOptions = Object.values(MediaType);
  readonly sortOptions: { value: MediaSortField; label: string }[] = [
    { value: 'createdAt', label: 'Date' },
    { value: 'filename', label: 'Name' },
    { value: 'size', label: 'Size' },
  ];

  // ----- Navigation -----
  /** Path from root to the currently open folder. Empty array = at root. */
  trail = signal<Folder[]>([]);
  currentFolder = computed<Folder | null>(() => {
    const t = this.trail();
    return t.length ? t[t.length - 1] : null;
  });

  // ----- Folder + file listing for the current directory -----
  folders = signal<Folder[]>([]);
  loadingFolders = signal(false);
  folderError = signal<string | null>(null);

  media = signal<Media[]>([]);
  readonly selection = new DriveSelection(this.folders, this.media);
  loadingMedia = signal(false);
  mediaError = signal<string | null>(null);

  // ----- Search / filter / sort (search + type filter apply to files only) -----
  searchQuery = signal('');
  typeFilter = signal<MediaType | ''>('');
  sortBy = signal<MediaSortField>('createdAt');
  sortDir = signal<SortDirection>('desc');
  hasActiveFilters = computed(() => !!this.searchQuery() || !!this.typeFilter());

  // ----- Pagination (files only — folders aren't paginated by the backend) -----
  currentPage = signal(0);
  pageSize = signal(20);
  totalPages = signal(0);
  totalElements = signal(0);

  // ----- Flat list of every folder, used by the "move to" picker -----
  allFolders = signal<Folder[]>([]);

  // ----- Create folder modal -----
  showCreateFolder = signal(false);
  newFolderName = signal('');
  creatingFolder = signal(false);
  createFolderError = signal<string | null>(null);

  // ----- Per-item "..." menu -----
  openMenuId = signal<string | null>(null);

  readonly previewKind = previewKind;
  readonly previewIcons = previewIcons;
  readonly preview = signal<PreviewSelection | null>(null);

  // ----- Rename modal (folder or file) -----
  renameTarget = signal<DashboardItem | null>(null);
  renameValue = signal('');
  renaming = signal(false);
  renameError = signal<string | null>(null);

  // ----- Move modal (files only) -----
  moveTarget = signal<Media | null>(null);
  moveDestination = signal<string | null>(null); // null = root
  moving = signal(false);
  moveError = signal<string | null>(null);

  // ----- Move Folder -----
  moveFolderTarget = signal<Folder | null>(null);
  moveFolderDestination = signal<string | null>(null);

  // ----- Delete confirmation modal -----
  deleteTarget = signal<DashboardItem | null>(null);
  deleting = signal(false);
  deleteError = signal<string | null>(null);

  // ----- Download -----
  downloadingFileId = signal<string | null>(null);

  readonly modalOpen = computed(() => !!(this.preview() || this.showCreateFolder() ||
    this.renameTarget() || this.moveTarget() || this.moveFolderTarget() || this.deleteTarget()));

  protected onSelectionKey(event: KeyboardEvent): void {
    if (event.defaultPrevented || this.modalOpen() || this.unavailable() || document.querySelector('dialog[open]')) return;
    if (event.target instanceof Element &&
        event.target.closest('input:not([type=checkbox]), textarea, select, [contenteditable="true"]')) return;
    if (event.key === 'Escape') {
      this.closeAllMenus();
      this.selection.clear();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a' &&
        !event.altKey && !this.loadingFolders() && !this.loadingMedia() && this.selection.items().length) {
      event.preventDefault();
      this.closeAllMenus();
      this.selection.selectAll();
    }
  }

  protected activate(event: MouseEvent, key: string, item: Folder | Media): void {
    if (event.ctrlKey || event.metaKey || event.shiftKey || this.selection.count()) {
      this.selection.toggle(key, event);
    } else if ('filename' in item) {
      if (previewKind(item)) this.openPreview(item);
      else this.selection.toggle(key, event);
    } else {
      this.openFolder(item);
    }
  }

  protected checkItem(event: MouseEvent, key: string): void {
    event.stopPropagation();
    this.closeAllMenus();
    this.selection.toggle(key, event);
  }

  protected refreshAfterBulk(): void {
    this.savedFiles = null;
    this.loadUsage();
    if (this.currentFolder() || this.section() === 'storage') this.loadAllFolders();
    this.loadFolders(true);
    this.loadMedia(true);
  }

  ngOnInit(): void {
    if (this.unavailable()) return;
    if (this.section() === 'home') this.pageSize.set(8);
    if (this.section() === 'storage') this.sortBy.set('size');
    // Coalesce completions and refresh in place without unmounting the current grid.
    this.uploads.uploaded.pipe(
      filter((folderId) => !this.currentFolder() || this.currentFolder()?.id === folderId),
      auditTime(350),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(() => {
      if (!this.personal()) this.loadMedia(true);
      this.loadUsage();
    });
    const id = this.folderId();
    if (id) {
      this.loadingFolders.set(true);
      this.loadingMedia.set(true);
      this.folderService.getAllFolders().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (folders) => {
          const path = folderPath(folders, id);
          if (!path.length) return this.folderRequested.emit(null);
          this.allFolders.set(folders);
          this.trail.set(path);
          this.loadCurrentFolder();
        },
        error: () => this.folderRequested.emit(null),
      });
      return;
    }
    if (this.section() === 'storage') this.loadAllFolders();
    this.loadCurrentFolder();
  }

  setView(view: DriveView): void {
    this.closeAllMenus();
    this.view.set(view);
    try {
      localStorage.setItem(viewKey, view);
    } catch {
      // The current view still works when storage is unavailable.
    }
  }

  // ===================== Loading =====================

  private loadAllFolders(): void {
    this.folderService.getAllFolders().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (folders) => this.allFolders.set(folders),
      error: () => {
        // Only backs the "move to" picker — fails silently, picker just
        // shows "Root" if this doesn't come back.
      },
    });
  }

  loadCurrentFolder(): void {
    this.savedFiles = null;
    this.loadUsage();
    this.loadFolders();
    this.loadMedia();
  }

  private loadUsage(): void {
    if (this.section() !== 'storage') return;
    this.usageRequest?.unsubscribe();
    this.usageError.set(false);
    this.usageRequest = this.library.scan('storage').pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({usage}) => this.usage.set(usage),
      error: () => this.usageError.set(true),
    });
  }

  private loadFolders(background = false): void {
    if (this.section() === 'storage') return;
    this.folderRequest?.unsubscribe();
    if (!background) {
      this.folders.set([]);
      this.loadingFolders.set(true);
    }
    this.folderError.set(null);

    const folder = this.currentFolder();
    const request$ = folder
      ? this.folderService.getChildFolders(folder.id)
      : this.folderService.getAllFolders();

    this.folderRequest = request$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (folders) => {
        if (folder) {
          this.folders.set(folders);
        } else {
          this.allFolders.set(folders);
          this.showFolders();
        }
        this.loadingFolders.set(false);
      },
      error: (error: any) => {
        console.error('Failed to load folders:', error);
        this.folders.set([]);
        this.loadingFolders.set(false);
        this.folderError.set('Unable to load folders.');
      },
    });
  }

  private showFolders(): void {
    const all = this.allFolders();
    switch (this.section()) {
      case 'recent':
        this.folders.set(all.filter((f) => this.library.recentIndex(f) >= 0)
          .sort((a,b) => this.library.recentIndex(a) - this.library.recentIndex(b)));
        break;
      case 'starred':
        this.folders.set(all.filter((f) => this.library.starred(f)));
        break;
      case 'home':
        this.folders.set([...all].sort((a,b) =>
          Number(this.library.starred(b)) - Number(this.library.starred(a)) ||
          b.updatedAt?.localeCompare(a.updatedAt)).slice(0,4));
        break;
      default:
        this.folders.set(all.filter((f) => !f.parentFolderId));
    }
  }

  private showSavedFiles(): void {
    const query = this.searchQuery().trim().toLowerCase();
    const matches = (this.savedFiles ?? []).filter((file) =>
      (!this.typeFilter() || file.mediaType === this.typeFilter()) &&
      file.filename.toLowerCase().includes(query) &&
      (this.section() !== 'starred' || this.library.starred(file)));
    const field = this.sortBy();
    matches.sort((a,b) => {
      if (this.section() === 'recent') return this.library.recentIndex(a) - this.library.recentIndex(b);
      const compare = field === 'size' ? a.size - b.size : String(a[field]).localeCompare(String(b[field]));
      return this.sortDir() === 'asc' ? compare : -compare;
    });
    const pages = Math.ceil(matches.length / this.pageSize());
    this.currentPage.update((value) => Math.min(value, Math.max(0, pages - 1)));
    const start = this.currentPage() * this.pageSize();
    this.media.set(matches.slice(start, start + this.pageSize()));
    this.totalPages.set(pages);
    this.totalElements.set(matches.length);
    this.loadingMedia.set(false);
  }

  loadMedia(background = false): void {
    this.mediaRequest?.unsubscribe();
    if (!background) {
      this.selection.clear();
      this.media.set([]);
      this.loadingMedia.set(true);
    }
    this.mediaError.set(null);

    const section = this.section();
    if (section === 'recent' || section === 'starred') {
      if (this.savedFiles) return this.showSavedFiles();
      this.mediaRequest = this.library.scan(section).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: ({files}) => {
          this.savedFiles = files;
          this.showSavedFiles();
        },
        error: () => {
          this.loadingMedia.set(false);
          this.mediaError.set('Unable to load files.');
        },
      });
      return;
    }

    const folder = this.currentFolder();

    this.mediaRequest = this.mediaService
      .search({
        q: this.searchQuery() || undefined,
        type: this.typeFilter() || undefined,
        // NOTE: /api/media only supports filtering BY a given folderId —
        // there's no way to ask for "files with no folder". So at root
        // this lists every file across all folders rather than just
        // root-level ones. A real fix needs a backend change (e.g. a
        // reserved folderId value meaning "root only").
        folderId: folder ? folder.id : null,
        page: this.currentPage(),
        size: this.pageSize(),
        sortBy: this.sortBy(),
        sortDir: this.sortDir(),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          const last = Math.max(0, response.totalPages - 1);
          if (this.currentPage() > last && !response.content.length) {
            this.currentPage.set(last);
            this.loadMedia(true);
            return;
          }
          this.media.set(response.content);
          this.totalPages.set(response.totalPages);
          this.totalElements.set(response.totalElements);
          this.loadingMedia.set(false);
        },
        error: (error) => {
          console.error('Failed to load files:', error);
          this.media.set([]);
          this.loadingMedia.set(false);
          this.mediaError.set('Unable to load files.');
        },
      });
  }

  // ===================== Navigation =====================

  openFolder(folder: Folder): void {
    this.library.record(folder);
    if (this.folderId() !== undefined) return this.folderRequested.emit(folder.id);
    this.trail.update((t) => [...t, folder]);
    this.resetAndReload();
  }

  goToRoot(): void {
    if (this.folderId() !== undefined) return this.folderRequested.emit(null);
    this.trail.set([]);
    this.resetAndReload();
  }

  goToBreadcrumb(index: number): void {
    if (this.folderId() !== undefined) return this.folderRequested.emit(this.trail()[index].id);
    this.trail.update((t) => t.slice(0, index + 1));
    this.resetAndReload();
  }

  private resetAndReload(): void {
    this.currentPage.set(0);
    this.closeAllMenus();
    this.loadCurrentFolder();
  }

  // ===================== Search / filter / sort =====================

  onSearchChange(value: string): void {
    this.searchQuery.set(value);
    this.currentPage.set(0);
    this.loadMedia();
  }

  onTypeFilterChange(value: string): void {
    this.typeFilter.set(value as MediaType | '');
    this.currentPage.set(0);
    this.loadMedia();
  }

  onSortByChange(value: string): void {
    this.sortBy.set(value as MediaSortField);
    this.loadMedia();
  }

  toggleSortDir(): void {
    this.sortDir.update((d) => (d === 'asc' ? 'desc' : 'asc'));
    this.loadMedia();
  }

  clearFilters(): void {
    this.searchQuery.set('');
    this.typeFilter.set('');
    this.currentPage.set(0);
    this.loadMedia();
  }

  // ===================== Pagination =====================

  previousPage(): void {
    if (this.currentPage() === 0) return;
    this.currentPage.update((p) => p - 1);
    this.loadMedia();
  }

  nextPage(): void {
    if (this.currentPage() >= this.totalPages() - 1) return;
    this.currentPage.update((p) => p + 1);
    this.loadMedia();
  }

  browseFiles(): void {
    this.uploader().browse();
  }

  toggleStar(item: Media | Folder): void {
    this.closeAllMenus();
    this.library.toggleStar(item);
    if (this.section() === 'starred') {
      if ('filename' in item) this.showSavedFiles();
      else this.showFolders();
    }
  }

  // ===================== Create folder =====================

  openCreateFolder(): void {
    if (this.folderId() && !this.currentFolder()) return;
    this.newFolderName.set('');
    this.createFolderError.set(null);
    this.showCreateFolder.set(true);
  }

  closeCreateFolder(): void {
    if (this.creatingFolder()) return;
    this.showCreateFolder.set(false);
  }

  submitCreateFolder(): void {
    const name = this.newFolderName().trim();
    if (!name) {
      this.createFolderError.set('Please enter a folder name.');
      return;
    }

    this.creatingFolder.set(true);
    this.createFolderError.set(null);

    const parentFolderId = this.currentFolder()?.id ?? null;

    this.folderService.createFolder(name, parentFolderId).subscribe({
      next: (folder) => {
        this.creatingFolder.set(false);
        this.showCreateFolder.set(false);
        if (this.section() !== 'my-drive') return this.folderRequested.emit(folder.id);
        this.folders.update((list) => [...list, folder]);
        this.allFolders.update((list) => [...list, folder]);
      },
      error: (error) => {
        console.error('Failed to create folder:', error);
        this.creatingFolder.set(false);
        this.createFolderError.set(error?.error?.message ?? 'Unable to create folder.');
      },
    });
  }

  // ===================== Per-item menu =====================

  toggleItemMenu(id: string, event: Event): void {
    event.stopPropagation();
    this.openMenuId.update((current) => (current === id ? null : id));
  }

  closeAllMenus(): void {
    this.openMenuId.set(null);
  }

  openPreview(file: Media): void {
    this.closeAllMenus();
    // Keep the current page and sort order stable while the viewer is open.
    const files = this.media().filter(previewKind);
    const index = files.findIndex((item) => item.id === file.id);
    if (index >= 0) {
      this.library.record(file);
      this.preview.set({ files, index });
    }
  }

  // ===================== Download =====================

  downloadFile(file: Media): void {
    if (this.downloadingFileId()) return;
    this.downloadingFileId.set(file.id);

    this.mediaService.download(file.id).subscribe({
      next: (blob) => {
        this.library.record(file);
        const url = window.URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = file.filename;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        window.URL.revokeObjectURL(url);
        this.downloadingFileId.set(null);
      },
      error: (error) => {
        console.error('Download failed:', error);
        this.downloadingFileId.set(null);
        this.mediaError.set(`Unable to download "${file.filename}".`);
      },
    });
  }

  // ===================== Rename (folder or file) =====================

  openRenameFolder(folder: Folder): void {
    this.closeAllMenus();
    this.renameTarget.set({ kind: 'folder', data: folder });
    this.renameValue.set(folder.name);
    this.renameError.set(null);
  }

  openRenameMedia(file: Media): void {
    this.closeAllMenus();
    this.renameTarget.set({ kind: 'media', data: file });
    this.renameValue.set(file.filename);
    this.renameError.set(null);
  }

  closeRename(): void {
    if (this.renaming()) return;
    this.renameTarget.set(null);
  }

  submitRename(): void {
    const target = this.renameTarget();
    const value = this.renameValue().trim();
    if (!target || !value) {
      this.renameError.set('Please enter a name.');
      return;
    }

    this.renaming.set(true);
    this.renameError.set(null);

    if (target.kind === 'folder') {
      this.folderService.updateFolder(target.data.id, value).subscribe({
        next: (updated) => {
          this.renaming.set(false);
          this.renameTarget.set(null);
          this.folders.update((list) => list.map((f) => (f.id === updated.id ? updated : f)));
          this.allFolders.update((list) => list.map((f) => (f.id === updated.id ? updated : f)));
        },
        error: (error) => {
          this.renaming.set(false);
          this.renameError.set(error?.error?.message ?? 'Unable to rename folder.');
        },
      });
    } else {
      this.mediaService.update(target.data.id, { filename: value }).subscribe({
        next: (updated) => {
          this.renaming.set(false);
          this.renameTarget.set(null);
          this.media.update((list) => list.map((m) => (m.id === updated.id ? updated : m)));
          this.savedFiles = this.savedFiles?.map((m) => m.id === updated.id ? updated : m) ?? null;
        },
        error: (error) => {
          this.renaming.set(false);
          this.renameError.set(error?.error?.message ?? 'Unable to rename file.');
        },
      });
    }
  }

  // ===================== Move (files only) =====================

  openMove(file: Media): void {
    this.closeAllMenus();
    this.moveTarget.set(file);
    this.moveDestination.set(file.folderId ?? null);
    this.moveError.set(null);
  }

  closeMove(): void {
    if (this.moving()) return;
    this.moveTarget.set(null);
  }

  setMoveDestination(id: string | null): void {
    this.moveDestination.set(id);
  }

  submitMove(): void {
    const target = this.moveTarget();
    if (!target) return;

    this.moving.set(true);
    this.moveError.set(null);

    this.mediaService.update(target.id, { folderId: this.moveDestination() }).subscribe({
      next: () => {
        this.moving.set(false);
        this.moveTarget.set(null);
        // The file may have moved out of the folder that's currently open.
        this.savedFiles = null;
        this.loadMedia();
      },
      error: (error) => {
        this.moving.set(false);
        this.moveError.set(error?.error?.message ?? 'Unable to move file.');
      },
    });
  }

  // ===================== Mode Folder =====================
  openMoveFolder(folder: Folder): void {
    this.closeAllMenus();

    this.moveFolderTarget.set(folder);
    this.moveFolderDestination.set(folder.parentFolderId ?? null);
    this.moveError.set(null);
  }

  setMoveFolderDestination(id: string | null): void {
    this.moveFolderDestination.set(id);
  }

  closeMoveFolder(): void {
    if (this.moving()) return;

    this.moveFolderTarget.set(null);
  }

  submitMoveFolder(): void {
    const folder = this.moveFolderTarget();

    if (!folder) {
      return;
    }

    this.moving.set(true);
    this.moveError.set(null);

    this.folderService.updateFolder(
      folder.id,
      folder.name,
      this.moveFolderDestination()
    ).subscribe({
      next: (updated) => {
        this.moving.set(false);
        this.moveFolderTarget.set(null);

        this.loadFolders();
        this.loadAllFolders();
      },

      error: (error) => {
        console.error('Move folder failed:', error);

        this.moving.set(false);

        this.moveError.set(
          error?.error?.message ?? 'Unable to move folder.'
        );
      }
    });
  }

  // ===================== Delete (folder or file) =====================

  openDeleteFolder(folder: Folder): void {
    this.closeAllMenus();
    this.deleteTarget.set({ kind: 'folder', data: folder });
    this.deleteError.set(null);
  }

  openDeleteMedia(file: Media): void {
    this.closeAllMenus();
    this.deleteTarget.set({ kind: 'media', data: file });
    this.deleteError.set(null);
  }

  closeDelete(): void {
    if (this.deleting()) return;
    this.deleteTarget.set(null);
  }

  confirmDelete(): void {
    const target = this.deleteTarget();
    if (!target) return;

    this.deleting.set(true);
    this.deleteError.set(null);

    if (target.kind === 'folder') {
      this.folderService.deleteFolder(target.data.id).subscribe({
        next: () => {
          this.deleting.set(false);
          this.deleteTarget.set(null);
          this.folders.update((list) => list.filter((f) => f.id !== target.data.id));
          this.allFolders.update((list) => list.filter((f) => f.id !== target.data.id));
          this.savedFiles = null;
          this.loadFolders(true);
          this.loadMedia(true);
        },
        error: (error) => {
          this.deleting.set(false);
          this.deleteError.set(error?.error?.message ?? 'Unable to delete folder.');
        },
      });
    } else {
      this.mediaService.delete(target.data.id).subscribe({
        next: () => {
          this.deleting.set(false);
          this.deleteTarget.set(null);
          this.media.update((list) => list.filter((m) => m.id !== target.data.id));
          this.totalElements.update((n) => Math.max(0, n - 1));
          this.savedFiles = this.savedFiles?.filter((m) => m.id !== target.data.id) ?? null;
          this.loadUsage();
          if (this.personal()) this.showSavedFiles();
          else if (!this.media().length && this.currentPage()) this.loadMedia(true);
        },
        error: (error) => {
          this.deleting.set(false);
          this.deleteError.set(error?.error?.message ?? 'Unable to delete file.');
        },
      });
    }
  }

  // ===================== Template helpers =====================

  iconFor(type: MediaType): string {
    switch (type) {
      case MediaType.IMAGE:
        return 'heroPhoto';
      case MediaType.VIDEO:
        return 'heroFilm';
      case MediaType.AUDIO:
        return 'heroMusicalNote';
      case MediaType.DOCUMENT:
        return 'heroDocument';
      default:
        return 'heroDocument';
    }
  }
}
