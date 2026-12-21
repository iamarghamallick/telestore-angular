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
    });
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: AuthService, useValue: { isAuthenticated: true, isAuthenticated$: of(true) } },
        { provide: UserService, useValue: { profile: signal({ name: 'Sample User' }) } },
        { provide: MediaService, useValue: { search, getMedia } },
        { provide: TrashService, useValue: { list: () => of([]) } },
        { provide: SharingService, useValue: { list: () => of({current:null,items:[]}) } },
        {
          provide: FolderService,
          useValue: { getAllFolders: () => of([folder, nested]), getChildFolders: () => of([]) },
        },
      ],
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('retains the desktop sidebar on all seven protected routes and provides equivalent drawer links', async () => {
    const harness = await RouterTestingHarness.create('/drive');
    const sidebar = harness.routeNativeElement!.querySelector('aside')!;
    expect(sidebar.querySelector('[aria-current]')?.textContent?.trim()).toBe('My Drive');
    for (const { id, name } of driveSections) {
      await harness.navigateByUrl('/drive/' + id);
      const root = harness.routeNativeElement!;
      expect(root.querySelector('aside')).toBe(sidebar);
      expect(root.querySelector('h1')?.textContent?.trim()).toBe(name);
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
    clickStar('Pic.png', 'Star');
    await harness.navigateByUrl('/drive/starred');
    expect(harness.routeNativeElement!.textContent).toContain('Projects');
    expect(harness.routeNativeElement!.textContent).toContain('Pic.png');
    expect(harness.routeNativeElement!.textContent).not.toContain('Brief.txt');
    clickStar('Pic.png', 'Unstar');
    expect(harness.routeNativeElement!.textContent).toContain('No starred files yet');
  }, 30000);

  it('stops reading pages once all recent files have been found', async () => {
    const library = TestBed.inject(DriveLibrary);
    library.record(file);
    library.record(nested);
    const { files } = await firstValueFrom(library.scan('recent'));
    expect(files).toEqual([file]);
    expect(getMedia).toHaveBeenCalledTimes(1);
  });

  it('limits history to the owner and type, persists only IDs, and totals every metadata page', async () => {
    const library = TestBed.inject(DriveLibrary);
    library.record(file);
    library.record(image);
    library.record(file);
    expect(library.recentIndex(file)).toBe(0);
    expect(library.recentIndex(image)).toBe(1);
    expect(library.recentIndex(folder)).toBe(-1);
    expect(library.recentIndex({ ...file, userId: 'other' })).toBe(-1);
    expect(localStorage.getItem('telestore.library.test')).not.toContain('Brief.txt');
    const fresh = TestBed.runInInjectionContext(() => new DriveLibrary());
    expect(fresh.recentIndex(file)).toBe(0);
    const { usage } = await firstValueFrom(fresh.scan('storage'));
    expect(usage.bytes).toBe(3072);
    expect(usage.count).toBe(2);
    expect(usage.categories.find((group) => group.type === MediaType.IMAGE)?.bytes).toBe(2048);
    expect(formatBytes(1024 ** 3)).toBe('1 GB');
  });
});
