import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { firstValueFrom, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../../app.routes';
import { AuthService } from '../../../core/services/auth-service';
import { FolderService } from '../../../core/services/folder-service';
import { MediaService } from '../../../core/services/media-service';
import { TrashService } from '../../../core/services/trash-service';
import { SharingService } from '../../../core/services/sharing-service';
import { UserService } from '../../../core/services/user-service';
import { Folder } from '../../../shared/models/folder';
import { Media, MediaType } from '../../../shared/models/media';
import { DriveLibrary, folderPath, formatBytes } from '../drive-library';
import { driveSections } from '../drive-sections';

const folder = { id: 'a', userId: 'test', name: 'Projects', parentFolderId: null } as Folder;
const nested = { ...folder, id: 'b', name: 'Meetings', parentFolderId: 'a' };
const file = {
  id: 'a',
  userId: 'test',
  filename: 'Brief.txt',
  size: 1024,
  mediaType: MediaType.DOCUMENT,
} as Media;
const image = { ...file, id: 'b', filename: 'Pic.png', size: 2048, mediaType: MediaType.IMAGE };

describe('Drive navigation', () => {
  let http: HttpTestingController;
  const request = (path: string, method = 'GET') =>
    http.expectOne((req) => req.url.endsWith('/api/library/' + path) && req.method === method);
  const getMedia = vi.fn((index: number) =>
    of({
      content: index ? [image] : [file],
      number: index,
      totalPages: 2,
      totalElements: 2,
      size: 1,
    }),
  );
  const search = vi.fn((_options: unknown) =>
    of({ content: [file, image], number: 0, totalPages: 1, totalElements: 2, size: 20 }),
  );

  beforeEach(() => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    });
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isAuthenticated: true, isAuthenticated$: of(true) } },
        {
          provide: UserService,
          useValue: { profile: signal({ id: 'test', name: 'Sample User' }) },
        },
        { provide: MediaService, useValue: { search, getMedia } },
        { provide: TrashService, useValue: { list: () => of([]) } },
        { provide: SharingService, useValue: { list: () => of({ current: null, items: [] }) } },
        {
          provide: FolderService,
          useValue: { getAllFolders: () => of([folder, nested]), getChildFolders: () => of([]) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    http.verify();
  });

  it('retains the desktop sidebar on all seven protected routes and provides equivalent drawer links', async () => {
    const harness = await RouterTestingHarness.create('/drive');
    const sidebar = harness.routeNativeElement!.querySelector('aside')!;
    expect(sidebar.querySelector('[aria-current]')?.textContent?.trim()).toBe('My Drive');
    for (const { id, name } of driveSections) {
      await harness.navigateByUrl('/drive/' + id);
      if (id === 'starred' || id === 'recent') request(id + '/folders').flush([]);
      const root = harness.routeNativeElement!;
      expect(root.querySelector('aside')).toBe(sidebar);
      expect(root.querySelector('h1')?.textContent?.trim()).toBe(name);
      if (id === 'home') {
        expect(root.textContent).toContain('Welcome back, Sample User');
        expect(root.querySelector('[driveHome] a[href="/drive/starred"]')).toBeTruthy();
      }
      expect(sidebar.querySelector('[aria-current]')?.textContent?.trim()).toBe(name);
      expect(root.querySelector('#drive-drawer [aria-current]')?.textContent?.trim()).toBe(name);
      if (id === 'storage') {
        expect(root.textContent).toContain('3 KB used');
        expect(root.querySelector<HTMLSelectElement>('[aria-label="Sort files"]')?.value).toBe(
          'size',
        );
        expect(search).toHaveBeenLastCalledWith(
          expect.objectContaining({ sortBy: 'size', sortDir: 'desc' }),
        );
      }
      if (id === 'trash') {
        expect(root.textContent).toContain('Trash is empty');
        expect(root.textContent).toContain('30 days');
        expect(root.querySelector('[aria-label="Search Trash"]')).toBeTruthy();
        expect(root.querySelector('[aria-label="Drive layout"]')).toBeNull();
      }
    }
    expect(sidebar.querySelectorAll('nav a')).toHaveLength(7);
  }, 60000);

  it('opens and dismisses the mobile drawer and restores a folder path from the address', async () => {
    const harness = await RouterTestingHarness.create('/drive/my-drive?folder=b');
    request('folder/b/open', 'POST').flush(null);
    const root = harness.routeNativeElement!;
    expect(root.querySelector('nav[aria-label="Folder path"]')?.textContent).toContain('Projects');
    expect(root.querySelector('h1')?.textContent).toContain('Meetings');
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ folderId: 'b' }));
    const drawer = root.querySelector<HTMLDialogElement>('#drive-drawer')!;
    drawer.showModal = () => (drawer.open = true);
    drawer.close = () => (drawer.open = false);
    root.querySelector<HTMLButtonElement>('[aria-label="Open navigation"]')!.click();
    harness.detectChanges();
    expect(drawer.open).toBe(true);
    await harness.navigateByUrl('/drive/storage');
    expect(drawer.open).toBe(false);
    expect(folderPath([{ ...folder, parentFolderId: 'b' }, nested], 'a')).toEqual([]);
  }, 30000);

  it('shows starred files and folders from their menus and removes them when unstarred', async () => {
    const harness = await RouterTestingHarness.create('/drive/my-drive');
    const clickStar = (name: string, label: string) => {
      const root = harness.routeNativeElement!;
      root
        .querySelector<HTMLButtonElement>('[aria-label="More actions for ' + name + '"]')!
        .click();
      harness.detectChanges();
      Array.from(root.querySelectorAll('button'))
        .find((button) => button.textContent?.trim() === label)!
        .click();
      harness.detectChanges();
    };
    clickStar('Projects', 'Star');
    const folderStar = request('folder/a/star', 'PUT');
    expect(folderStar.request.body).toEqual({ starred: true });
    folderStar.flush(null);
    clickStar('Pic.png', 'Star');
    const fileStar = request('file/b/star', 'PUT');
    expect(fileStar.request.body).toEqual({ starred: true });
    fileStar.flush(null);
    search.mockReturnValueOnce(
      of({
        content: [{ ...image, starred: true }],
        number: 0,
        totalPages: 1,
        totalElements: 1,
        size: 20,
      }),
    );
    await harness.navigateByUrl('/drive/starred');
    request('starred/folders').flush([{ ...folder, starred: true }]);
    harness.detectChanges();
    expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ library: 'starred' }));
    expect(harness.routeNativeElement!.textContent).toContain('Projects');
    expect(harness.routeNativeElement!.textContent).toContain('Pic.png');
    expect(harness.routeNativeElement!.textContent).not.toContain('Brief.txt');
    clickStar('Projects', 'Unstar');
    request('folder/a/star', 'PUT').flush(null);
    request('starred/folders').flush([]);
    harness.detectChanges();
    expect(harness.routeNativeElement!.textContent).not.toContain('Projects');
    search.mockReturnValueOnce(
      of({ content: [], number: 0, totalPages: 0, totalElements: 0, size: 20 }),
    );
    clickStar('Pic.png', 'Unstar');
    const unstar = request('file/b/star', 'PUT');
    expect(unstar.request.body).toEqual({ starred: false });
    unstar.flush(null);
    harness.detectChanges();
    expect(localStorage.getItem('telestore.library.test')).toBeNull();
    expect(harness.routeNativeElement!.textContent).toContain('No starred files yet');
  }, 30000);

  it('loads a new device from the API and picks up recent items from another tab on focus', async () => {
    const harness = await RouterTestingHarness.create('/drive/recent');
    request('recent/folders').flush([]);
    expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ library: 'recent' }));
    expect(getMedia).not.toHaveBeenCalled();
    vi.useFakeTimers();
    window.dispatchEvent(new Event('focus'));
    vi.advanceTimersByTime(200);
    request('recent/folders').flush([nested]);
    harness.detectChanges();
    expect(harness.routeNativeElement!.textContent).toContain('Meetings');
    expect(search).toHaveBeenCalledTimes(2);
    expect(getMedia).not.toHaveBeenCalled();
  }, 30000);

  it('imports only the signed-in account and leaves data intact on failure', async () => {
    const key = 'telestore.library.test';
    const saved = JSON.stringify({
      stars: ['file:a', 'folder:b', 'file:a'],
      recent: ['folder:a', 'file:b'],
    });
    localStorage.setItem(key, saved);
    localStorage.setItem('telestore.library.other', saved);
    const harness = await RouterTestingHarness.create('/drive/my-drive');
    const first = request('import', 'POST');
    expect(first.request.body).toEqual({
      userId: 'test',
      stars: ['file:a', 'folder:b'],
      recent: ['folder:a', 'file:b'],
    });
    first.flush(null, { status: 503, statusText: 'Unavailable' });
    harness.detectChanges();
    expect(harness.routeNativeElement!.textContent).toContain('Reload to retry');
    expect(localStorage.getItem(key)).toBe(saved);
    TestBed.inject(DriveLibrary).importLegacy('test');
    request('import', 'POST').flush(null);
    expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem('telestore.library.other')).toBe(saved);
  }, 30000);

  it('does not mark a failed star as saved or send duplicate writes', () => {
    const library = TestBed.inject(DriveLibrary);
    library.toggleStar(file);
    library.toggleStar(file);
    expect(library.saving(file)).toBe(true);
    request('file/a/star', 'PUT').flush(null, { status: 404, statusText: 'Not found' });
    expect(library.saving(file)).toBe(false);
    expect(library.error()).toContain('try again');
    expect(file.starred).toBeFalsy();
  });

  it('sends search, type, paging and library filters together', () => {
    const media = TestBed.runInInjectionContext(() => new MediaService());
    media
      .search({ library: 'recent', page: 2, size: 10, type: MediaType.IMAGE, q: 'Pic' })
      .subscribe();
    const page = http.expectOne((req) => req.url.endsWith('/api/media'));
    const params = page.request.params;
    expect(params.get('page')).toBe('2');
    expect(params.get('size')).toBe('10');
    expect(params.get('library')).toBe('recent');
    expect(params.get('q')).toBe('Pic');
    expect(params.get('type')).toBe('IMAGE');
    page.flush({ content: [] });
  });

  it('still totals every metadata page for Storage', async () => {
    const usage = await firstValueFrom(TestBed.inject(DriveLibrary).usage());
    expect(usage.bytes).toBe(3072);
    expect(usage.count).toBe(2);
    expect(usage.categories.find((group) => group.type === MediaType.IMAGE)?.bytes).toBe(2048);
    expect(formatBytes(1024 ** 3)).toBe('1 GB');
  });
});
