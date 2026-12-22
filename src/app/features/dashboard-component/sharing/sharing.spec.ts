import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jwtInterceptor } from '../../../core/interceptors/http-interceptor';
import { AuthService } from '../../../core/services/auth-service';
import { afterSignIn, rememberShare } from '../../../core/guards/share-return';
import { DashboardComponent } from '../dashboard-component';
import { SharedView } from './shared-view';

const token = 'k'.repeat(43);
const folder = { kind: 'folder', id: 'f', name: 'Photos', owner: 'Alex', role: 'VIEWER' };
const file = {
  kind: 'file',
  id: 'n',
  name: 'Notes.txt',
  owner: 'Alex',
  role: 'VIEWER',
  size: 8,
  extension: 'txt',
  mimeType: 'text/plain',
};
const person = { userId: 'u2', email: 'friend@example.test', role: 'VIEWER' };
const auth = { isAuthenticated: true, isAuthenticated$: of(true), getToken: () => 'test-session' };
describe('Sharing', () => {
  let http: HttpTestingController;
  const get = (suffix: string, method = 'GET') =>
    http.expectOne((r) => r.url.endsWith('/api/' + suffix) && r.method === method);
  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => 'list', setItem: vi.fn() });
    auth.isAuthenticated = true;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([jwtInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
    vi.unstubAllGlobals();
    http.verify();
  });

  for (const target of [folder, file]) {
    it(
      'opens owner controls for a ' + target.kind + ' and manages access by email and link',
      () => {
        const fixture = TestBed.createComponent(DashboardComponent);
        const root: HTMLElement = fixture.nativeElement;
        fixture.detectChanges();
        get('folder').flush([{ id: 'f', name: 'Photos', parentFolderId: null, userId: 'owner' }]);
        get('media').flush({
          content: [{ ...file, filename: file.name, userId: 'owner', mediaType: 'DOCUMENT' }],
          number: 0,
          totalElements: 1,
          totalPages: 1,
        });
        fixture.detectChanges();
        const click = (label: string) => {
          const button =
            root.querySelector<HTMLButtonElement>('[aria-label="' + label + '"]') ??
            Array.from(root.querySelectorAll('button')).find(
              (b) => b.textContent?.trim() === label,
            );
          expect(button).toBeTruthy();
          button!.click();
          fixture.detectChanges();
        };
        const change = (label: string, value: string) => {
          const select = root.querySelector<HTMLSelectElement>('[aria-label="' + label + '"]')!;
          select.value = value;
          select.dispatchEvent(new Event('change'));
          fixture.detectChanges();
        };
        click('More actions for ' + target.name);
        click('Share');
        const path = 'shares/' + target.kind + '/' + target.id;
        get(path).flush({ people: [], link: null });
        fixture.detectChanges();
        expect(root.querySelector('app-share-dialog dialog[open]')).toBeTruthy();
        const email = root.querySelector<HTMLInputElement>('#share-email')!;
        email.value = person.email;
        email.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        click('Share');
        const grant = get(path + '/people', 'PUT');
        expect(grant.request.body).toEqual({
          email: person.email,
          role: 'VIEWER',
          notifyPeople: true,
        });
        grant.flush({ sharing: { people: [person], link: null }, notificationFailed: true });
        fixture.detectChanges();
        expect(root.textContent).toContain('email could not be sent');
        change('Permission for ' + person.email, 'EDITOR');
        const promote = get(path + '/people', 'PUT');
        expect(promote.request.body).toEqual({
          email: person.email,
          role: 'EDITOR',
          notifyPeople: false,
        });
        promote.flush({ sharing: { people: [{ ...person, role: 'EDITOR' }], link: null } });
        fixture.detectChanges();
        change('Permission for ' + person.email, 'remove');
        get(path + '/people/u2', 'DELETE').flush({ people: [], link: null });
        fixture.detectChanges();
        change('General access', 'anyone');
        const enable = get(path + '/link', 'PUT');
        expect(enable.request.body.role).toBe('VIEWER');
        enable.flush({ people: [], link: { token, role: 'VIEWER' } });
        fixture.detectChanges();
        expect(root.textContent).toContain('Copy link');
        change('Link role', 'EDITOR');
        const edit = get(path + '/link', 'PUT');
        expect(edit.request.body.role).toBe('EDITOR');
        edit.flush({ people: [], link: { token, role: 'EDITOR' } });
        fixture.detectChanges();
        change('General access', 'restricted');
        get(path + '/link', 'DELETE').flush({ people: [], link: null });
        fixture.detectChanges();
        expect(root.textContent).not.toContain('Copy link');
        click('Done');
        expect(root.querySelector('app-share-dialog')).toBeNull();
        fixture.destroy();
      },
      30000,
    );
  }

  it('uses the link header without session credentials and hides anonymous editing controls', () => {
    auth.isAuthenticated = false;
    const fixture = TestBed.createComponent(SharedView);
    fixture.componentRef.setInput('token', token);
    fixture.detectChanges();
    const req = get('shared/public');
    expect(req.request.headers.get('X-Share-Link')).toBe(token);
    expect(req.request.headers.has('Authorization')).toBe(false);
    expect(req.request.urlWithParams).not.toContain(token);
    const editor = { ...file, role: 'EDITOR' };
    req.flush({ current: editor, items: [editor] });
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).toContain('Sign in to edit');
    expect(root.querySelector('[aria-label="Star Notes.txt"]')).toBeNull();
    expect(root.querySelector('[aria-label="Replace Notes.txt"]')).toBeNull();
    root.querySelector<HTMLButtonElement>('[aria-label="Download original Notes.txt"]')!.click();
    const download = get('shared/public/n/download');
    expect(download.request.headers.get('X-Share-Link')).toBe(token);
    expect(download.request.headers.has('Authorization')).toBe(false);
    download.flush(new Blob(), { status: 404, statusText: 'Gone' });
    fixture.detectChanges();
    expect(root.textContent).toContain('Download failed');
    fixture.destroy();
  }, 30000);

  it('searches shares locally, navigates folders, and keeps viewer actions read-only', () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.componentRef.setInput('section', 'shared');
    fixture.detectChanges();
    const listing = get('shared');
    expect(listing.request.headers.get('Authorization')).toBe('Bearer test-session');
    listing.flush({ current: null, items: [folder, file] });
    fixture.componentInstance.onSearchChange('photos');
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).not.toContain('Notes.txt');
    root.querySelector<HTMLButtonElement>('[aria-label="Open Photos"]')!.click();
    get('shared/folders/f').flush({ current: folder, items: [file] });
    get('library/shared/folder/f/open', 'POST').flush(null);
    fixture.detectChanges();
    expect(root.textContent).toContain('Notes.txt');
    expect(root.querySelector('[aria-label="Rename Notes.txt"]')).toBeNull();
    expect(root.querySelector('[aria-label="Replace Notes.txt"]')).toBeNull();
    expect(root.textContent).not.toContain('Upload file');
    expect(root.querySelector('[aria-label="Download original Notes.txt"]')).toBeTruthy();
    fixture.destroy();
  }, 30000);

  it('lets a viewer change private stars in a shared folder and refresh without recording extra opens', () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.componentRef.setInput('section', 'shared');
    fixture.detectChanges();
    get('shared').flush({ current: null, items: [folder] });
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const click = (name: string) =>
      root.querySelector<HTMLButtonElement>('[aria-label="' + name + '"]')!.click();
    click('Star Photos');
    const star = get('library/shared/folder/f/star', 'PUT');
    expect(star.request.headers.get('Authorization')).toBe('Bearer test-session');
    expect(star.request.headers.has('X-Share-Link')).toBe(false);
    expect(star.request.body).toEqual({ starred: true });
    star.flush(null);
    fixture.detectChanges();
    expect(root.querySelector('[aria-label="Unstar Photos"]')).toBeTruthy();
    click('Open Photos');
    http.expectNone((req) => req.url.endsWith('/open'));
    get('shared/folders/f').flush({ current: { ...folder, starred: true }, items: [file] });
    get('library/shared/folder/f/open', 'POST').flush(null);
    fixture.detectChanges();
    click('Unstar Photos');
    const unstar = get('library/shared/folder/f/star', 'PUT');
    expect(unstar.request.body).toEqual({ starred: false });
    unstar.flush(null);
    click('Star Notes.txt');
    get('library/shared/file/n/star', 'PUT').flush(null, { status: 404, statusText: 'Gone' });
    fixture.detectChanges();
    expect(root.textContent).toContain('Couldn’t save this star');
    expect(root.querySelector('[aria-label="Star Notes.txt"]')).toBeTruthy();
    click('Refresh shared items');
    get('shared/folders/f').flush({ current: folder, items: [{ ...file, starred: true }] });
    fixture.detectChanges();
    expect(root.querySelector('[aria-label="Unstar Notes.txt"]')).toBeTruthy();
    fixture.destroy();
  }, 30000);

  it('loads shared stars alongside owned items and keeps shared folder navigation separate', () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.componentRef.setInput('section', 'starred');
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const click = (name: string) => {
      root.querySelector<HTMLButtonElement>('[aria-label="' + name + '"]')!.click();
      fixture.detectChanges();
    };
    const owned = () => {
      get('library/starred/folders').flush([]);
      get('media').flush({ content: [], totalPages: 0, totalElements: 0 });
    };
    owned();
    fixture.detectChanges();
    expect(root.textContent).not.toContain('No starred files yet');
    get('library/starred/shared').flush({
      current: null,
      items: [
        { ...folder, starred: true },
        { ...file, starred: true },
      ],
    });
    fixture.detectChanges();
    expect(root.textContent).toContain('Shared with me');
    expect(root.textContent).not.toContain('No starred files yet');
    expect(root.querySelector('[aria-label="Select file Notes.txt"]')).toBeNull();
    click('Grid view');
    click('Unstar Notes.txt');
    get('library/shared/file/n/star', 'PUT').flush(null);
    fixture.detectChanges();
    expect(root.textContent).not.toContain('Notes.txt');
    click('Open Photos');
    get('shared/folders/f').flush({ current: folder, items: [file] });
    get('library/shared/folder/f/open', 'POST').flush(null);
    fixture.detectChanges();
    expect(root.textContent).toContain('Notes.txt');
    expect(root.querySelector('[aria-label="Sort files"]')).toBeNull();
    click('Back to previous folder');
    owned();
    get('library/starred/shared').flush({ current: null, items: [] });
    fixture.detectChanges();
    expect(root.textContent).toContain('No starred files yet');
    fixture.destroy();
  }, 30000);

  it('records shared previews only after loading and refreshes recent activity', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL() {
          return 'blob:preview';
        }
        static override revokeObjectURL() {}
      },
    );
    const image = {
      ...file,
      name: 'Photo.png',
      extension: 'png',
      mimeType: 'image/png',
      mediaType: 'IMAGE',
    };
    const fixture = TestBed.createComponent(SharedView);
    fixture.componentRef.setInput('collection', 'recent');
    fixture.detectChanges();
    const listing = { current: null, items: [image] };
    get('library/recent/shared').flush(listing);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    root.querySelector<HTMLButtonElement>('[aria-label="Preview Photo.png"]')!.click();
    fixture.detectChanges();
    http.expectNone((req) => req.url.endsWith('/open'));
    get('shared/files/n/download').flush(new Blob(['image']));
    get('library/shared/file/n/open', 'POST').flush(null);
    get('library/recent/shared').flush(listing);
    fixture.detectChanges();
    expect(root.querySelector('app-file-preview')).toBeTruthy();
    fixture.destroy();
  }, 30000);

  it('records individual downloads only for account shares, even when signed in on a public link', () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL() {
          return 'blob:download';
        }
        static override revokeObjectURL() {}
      },
    );
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    for (const publicLink of [false, true]) {
      const fixture = TestBed.createComponent(SharedView);
      if (publicLink) fixture.componentRef.setInput('token', token);
      fixture.detectChanges();
      get(publicLink ? 'shared/public' : 'shared').flush({
        current: publicLink ? file : null,
        items: [file],
      });
      fixture.detectChanges();
      const root: HTMLElement = fixture.nativeElement;
      root.querySelector<HTMLButtonElement>('[aria-label="Download original Notes.txt"]')!.click();
      http.expectNone((req) => req.url.endsWith('/open'));
      get(publicLink ? 'shared/public/n/download' : 'shared/files/n/download').flush(
        new Blob(['notes']),
      );
      if (!publicLink) get('library/shared/file/n/open', 'POST').flush(null);
      http.expectNone((req) => req.url.endsWith('/open'));
      fixture.destroy();
    }
    expect(download).toHaveBeenCalledTimes(2);
  }, 30000);

  it('refreshes a shared listing on focus and drops removed grants', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.componentRef.setInput('section', 'shared');
    fixture.detectChanges();
    get('shared').flush({ current: null, items: [{ ...file, starred: true }] });
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('[aria-label="Unstar Notes.txt"]')).toBeTruthy();
    window.dispatchEvent(new Event('focus'));
    vi.advanceTimersByTime(200);
    get('shared').flush({ current: null, items: [] });
    fixture.detectChanges();
    expect(root.textContent).not.toContain('Notes.txt');
    fixture.destroy();
  }, 30000);

  it('validates the editor session and link together for writes and refreshes the listing', () => {
    const fixture = TestBed.createComponent(SharedView);
    fixture.componentRef.setInput('token', token);
    fixture.detectChanges();
    const editor = { ...file, role: 'EDITOR' };
    get('shared/public').flush({ current: editor, items: [editor] });
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('[aria-label="Star Notes.txt"]')).toBeNull();
    root.querySelector<HTMLButtonElement>('[aria-label="Rename Notes.txt"]')!.click();
    fixture.detectChanges();
    const input = root.querySelector<HTMLInputElement>('dialog input')!;
    input.value = 'Agenda.txt';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('dialog button[type="submit"]')!.click();
    const patch = get('shared/file/n', 'PATCH');
    expect(patch.request.headers.get('X-Share-Link')).toBe(token);
    expect(patch.request.headers.get('Authorization')).toBe('Bearer test-session');
    expect(patch.request.body).toEqual({ name: 'Agenda.txt' });
    patch.flush(null);
    const renamed = { ...editor, name: 'Agenda.txt' };
    get('shared/public').flush({ current: renamed, items: [renamed] });
    fixture.detectChanges();
    expect(root.textContent).toContain('Agenda.txt');
    fixture.destroy();
  }, 30000);

  it('only restores a valid internal destination after sign-in', () => {
    const values = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => values.get(k),
      setItem: (k: string, v: string) => values.set(k, v),
      removeItem: (k: string) => values.delete(k),
    });
    rememberShare('/share#' + token);
    expect(afterSignIn()).toBe('/share#' + token);
    expect(afterSignIn()).toBe('/drive/my-drive');
    rememberShare('https://example.test');
    expect(afterSignIn()).toBe('/drive/my-drive');
  });
});
