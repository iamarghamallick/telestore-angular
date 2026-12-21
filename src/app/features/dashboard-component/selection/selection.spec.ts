import { HttpRequest, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FolderService } from '../../../core/services/folder-service';
import { MediaService } from '../../../core/services/media-service';
import { Folder } from '../../../shared/models/folder';
import { Media } from '../../../shared/models/media';
import { DashboardComponent } from '../dashboard-component';
import { BulkOperations, FolderTree } from './bulk-operations';
import { DashboardItem, itemKey } from './drive-selection';

const photos = { id: 'same', name: 'Photos', parentFolderId: null } as Folder;
const projects = { ...photos, id: 'projects', name: 'Projects' };
const child = { ...photos, id: 'child', name: 'Trip', parentFolderId: photos.id };
const sub = { ...child, id: 'sub', name: 'Summer', parentFolderId: child.id };
const folders = [photos, projects, child, sub];
const note = {
  id: 'same',
  filename: 'note.txt',
  folderId: null,
  size: 6,
  mimeType: 'text/plain',
} as Media;
const picture = {
  ...note,
  id: 'photo',
  filename: 'lake.png',
  folderId: sub.id,
  mimeType: 'image/png',
};
const listing = (request: HttpRequest<unknown>) => request.url.endsWith('/api/media');
const page = (content: Media[]) => ({
  content,
  number: 0,
  totalElements: content.length,
  size: 20,
  totalPages: 1,
});

describe('Drive selection', () => {
  let http: HttpTestingController;
  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => 'list', setItem: vi.fn() });
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), BulkOperations],
    });
    vi.spyOn(TestBed.inject(FolderService), 'getAllFolders').mockReturnValue(of(folders));
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    http.verify();
  });

  function mount() {
    const fixture = TestBed.createComponent(DashboardComponent);
    const dashboard = fixture.componentInstance;
    const root: HTMLElement = fixture.nativeElement;
    fixture.detectChanges();
    http.expectOne(listing).flush(page([note, picture]));
    fixture.detectChanges();
    const dialog = root.querySelector('app-selection-toolbar dialog') as HTMLDialogElement;
    dialog.showModal = () => (dialog.open = true);
    dialog.close = () => (dialog.open = false);
    const click = (label: string, modifiers: MouseEventInit = {}) => {
      const button = root.querySelector<HTMLElement>('[aria-label="' + label + '"]')!;
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, ...modifiers }));
      fixture.detectChanges();
    };
    const confirm = () => {
      dialog.querySelectorAll('button')[1].click();
      fixture.detectChanges();
    };
    return {
      fixture,
      dashboard,
      root,
      dialog,
      click,
      confirm,
      keys: () => dashboard.selection.selected().map(itemKey),
    };
  }

  it('selects across sections, supports modifiers, and keeps selection across layouts', () => {
    const { fixture, dashboard, click, keys, root } = mount();
    click('Select folder Photos');
    click('Preview lake.png', { shiftKey: true });
    expect(dashboard.preview()).toBeNull();
    expect(keys()).toEqual(['folder-same', 'folder-projects', 'media-same', 'media-photo']);
    click('Select file note.txt', { ctrlKey: true });
    click('Grid view');
    expect(keys()).toEqual(['folder-same', 'folder-projects', 'media-photo']);
    expect(root.querySelectorAll('[data-selected=true]')).toHaveLength(3);
    click('Preview lake.png', { metaKey: true });
    expect(keys()).toEqual(['folder-same', 'folder-projects']);
    click('More actions for Photos');
    expect(keys()).toHaveLength(2);
    click('Select all items on this page');
    expect(keys()).toHaveLength(4);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(keys()).toEqual([]);
    root
      .querySelector('input[type=text]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }));
    expect(keys()).toHaveLength(0);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true }));
    expect(keys()).toHaveLength(4);
    dashboard.onSearchChange('new results');
    expect(keys()).toHaveLength(0);
    http.expectOne(listing).flush(page([]));
    fixture.destroy();
  }, 30000);

  it('confirms deletion, skips descendants, and retains only failed selections', () => {
    const { fixture, click, dialog, keys, confirm } = mount();
    click('Select file note.txt');
    click('Select folder Photos');
    click('Select file lake.png');
    click('Move selected to Trash');
    expect(dialog.textContent).toContain('Move 2 items to Trash');
    expect(dialog.textContent).toContain('30 days');
    dialog.querySelector('button')!.click();
    fixture.detectChanges();
    expect(keys()).toHaveLength(3);
    http.expectNone((r) => r.method === 'DELETE');
    click('Move selected to Trash');
    confirm();
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/folder/same/trash')).flush(null);
    http
      .expectOne((r) => r.method === 'POST' && r.url.endsWith('/media/same/trash'))
      .flush({}, { status: 409, statusText: 'Conflict' });
    http.expectOne(listing).flush(page([note]));
    fixture.detectChanges();
    expect(keys()).toEqual(['media-same']);
    expect(dialog.textContent).toContain('note.txt');
    expect(dialog.textContent).toContain('remain selected');
    fixture.destroy();
  }, 30000);

  it('moves files and folders with distinct APIs and excludes invalid destinations', () => {
    const { fixture, click, dialog, keys, confirm } = mount();
    click('Select folder Photos');
    click('Select file note.txt');
    click('Move selected');
    const options = dialog.querySelectorAll<HTMLInputElement>('input[type=radio]');
    expect(options).toHaveLength(1);
    expect(options[0].parentElement!.textContent).toContain('My Drive / Projects');
    options[0].click();
    fixture.detectChanges();
    confirm();
    const folder = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/folder/same'));
    expect(folder.request.body).toEqual({ name: 'Photos', parentFolderId: projects.id });
    folder.flush(photos);
    const file = http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/media/same'));
    expect(file.request.body).toEqual({ folderId: projects.id });
    file.flush(note);
    http.expectOne(listing).flush(page([]));
    expect(dialog.open).toBe(false);
    expect(keys()).toEqual([]);
    fixture.destroy();
  }, 30000);

  it('preserves empty folders, paginates and sanitizes duplicate archive names', async () => {
    const service = TestBed.inject(MediaService);
    const operations = TestBed.inject(BulkOperations);
    const tree = new FolderTree(folders);
    const selected: DashboardItem[] = [
      { kind: 'folder', data: photos },
      { kind: 'folder', data: projects },
      { kind: 'media', data: picture },
      { kind: 'media', data: note },
    ];
    vi.spyOn(service, 'getMedia').mockImplementation((index, size, id) => {
      if (id !== sub.id) return of(page([]));
      const data = index ? { ...picture, id: 'other' } : picture;
      return of({ ...page([{ ...data, filename: '../lake.png' }]), totalPages: 2, number: index! });
    });
    const download = vi.spyOn(service, 'download').mockReturnValue(of(new Blob(['file'])));
    const names: string[] = [];
    for await (const item of operations.entries(
      tree.roots(selected),
      tree,
      new AbortController().signal,
      vi.fn(),
    )) {
      names.push(item.name);
    }
    expect(names).toEqual([
      'Photos/',
      'Photos/Trip/',
      'Photos/Trip/Summer/',
      'Photos/Trip/Summer/.._lake.png',
      'Photos/Trip/Summer/.._lake (2).png',
      'Projects/',
      'note.txt',
    ]);
    expect(download).toHaveBeenCalledTimes(3);
  });

  it('produces a ZIP with a real file payload and directory records and requests a single save', async () => {
    const operations = TestBed.inject(BulkOperations);
    const media = TestBed.inject(MediaService);
    // jsdom's Blob lacks the browser stream() method that client-zip reads.
    const payload = 'sample contents';
    const data = new Blob([payload]);
    Object.defineProperty(data, 'stream', { value: () => new Response(payload).body });
    vi.spyOn(media, 'getMedia').mockReturnValue(of(page([picture])));
    vi.spyOn(media, 'download').mockReturnValue(of(data));
    const archive = vi.fn((_blob: Blob) => 'blob:archive');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = archive;
        static override revokeObjectURL = vi.fn();
      },
    );
    const save = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.download).toBe('TeleStore.zip');
      expect(this.href).toBe('blob:archive');
    });
    await operations.download(
      [
        { kind: 'folder', data: sub },
        { kind: 'media', data: note },
      ],
      new FolderTree(folders),
      new AbortController().signal,
      vi.fn(),
    );
    expect(save).toHaveBeenCalledOnce();
    const blob = archive.mock.calls[0][0];
    const bytes =
      typeof blob.arrayBuffer === 'function'
        ? await blob.arrayBuffer()
        : await new Promise<ArrayBuffer>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as ArrayBuffer);
            reader.onerror = () => reject(reader.error);
            reader.readAsArrayBuffer(blob);
          });
    const zip = new DataView(bytes);
    expect(zip.getUint32(0, true)).toBe(0x04034b50);
    const end = bytes.byteLength - 22;
    expect(zip.getUint32(end, true)).toBe(0x06054b50);
    expect(zip.getUint16(end + 10, true)).toBe(3);
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('Summer/lake.png');
    expect(text).toContain('note.txt');
    expect(text).toContain('sample contents');
    vi.advanceTimersByTime(30_000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:archive');
  }, 30000);

  it('cancels an in-flight download and never fetches the next file', async () => {
    const operations = TestBed.inject(BulkOperations);
    const controller = new AbortController();
    const stream = operations.entries(
      [
        { kind: 'media', data: note },
        { kind: 'media', data: picture },
      ],
      new FolderTree([]),
      controller.signal,
      vi.fn(),
    );
    const entry = stream.next();
    const request = http.expectOne((r) => r.url.endsWith('/same/download'));
    controller.abort();
    await expect(entry).rejects.toThrow();
    expect(request.cancelled).toBe(true);
  });
});
