import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TrashEntry } from '../../../core/services/trash-service';
import { DashboardComponent } from '../dashboard-component';

function entry(id: string, name: string, kind: TrashEntry['kind']): TrashEntry {
  return {
    id,
    name,
    kind,
    size: kind === 'folder' ? null : 2048,
    parentId: 'old',
    deletedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
  };
}

describe('Trash', () => {
  let http: HttpTestingController;
  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => 'list', setItem: vi.fn() });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.unstubAllGlobals();
  });

  function mount() {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.componentRef.setInput('section', 'trash');
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const main = root.querySelector('app-trash-view')!;
    const dialog = main.querySelector('dialog')!;
    dialog.showModal = () => (dialog.open = true);
    dialog.close = () => (dialog.open = false);
    const first = entry('t1', 'Photos', 'folder');
    const second = entry('t2', 'Notes.txt', 'file');
    http
      .expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/trash'))
      .flush([first, second]);
    fixture.detectChanges();
    function click(label: string, event: MouseEventInit = {}) {
      const button =
        main.querySelector<HTMLElement>('[aria-label="' + label + '"]') ??
        Array.from(main.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
      expect(button).toBeTruthy();
      button!.dispatchEvent(new MouseEvent('click', { bubbles: true, ...event }));
      fixture.detectChanges();
    }
    return { fixture, main, dialog, click };
  }

  it('keeps search inside Trash and restores to My Drive when the parent is missing', () => {
    const { fixture, main, click } = mount();
    expect(main.textContent).toContain('Photos');
    fixture.componentInstance.onSearchChange('NOTES');
    fixture.detectChanges();
    expect(main.textContent).not.toContain('Photos');
    expect(main.textContent).not.toContain('Empty Trash');
    click('Restore Notes.txt');
    http
      .expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/trash/t2/restore'))
      .flush({ name: 'Notes.txt', parentId: null });
    fixture.detectChanges();
    expect(main.textContent).toContain('to My Drive');
    expect(main.textContent).toContain('No matches');
    fixture.componentInstance.onSearchChange('');
    fixture.detectChanges();
    expect(main.textContent).toContain('Photos');
    expect(main.querySelector('[aria-label="Restore Notes.txt"]')).toBeNull();
    fixture.destroy();
  }, 30000);

  it('requires confirmation, respects cancel and never uses live file IDs to empty Trash', () => {
    const { fixture, main, click, dialog } = mount();
    click('Delete Photos forever');
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('cannot be undone');
    click('Cancel');
    expect(dialog.open).toBe(false);
    http.expectNone((r) => r.method === 'DELETE');
    click('Empty Trash');
    expect(dialog.textContent).toContain('2 items');
    click('Delete forever');
    for (const id of ['t1', 't2'])
      http
        .expectOne((r) => r.method === 'DELETE' && r.url.endsWith('/api/trash/' + id))
        .flush(null);
    fixture.detectChanges();
    expect(main.textContent).toContain('Trash is empty');
    expect(main.textContent).toContain('2 items permanently deleted');
    fixture.destroy();
  }, 30000);

  it('supports range selection, bulk restore and retry after a partial error', () => {
    const { fixture, main, click } = mount();
    click('Select Photos');
    click('Select Notes.txt', { shiftKey: true });
    expect(main.textContent).toContain('2 selected');
    click('Restore selected');
    http
      .expectOne((r) => r.url.endsWith('/api/trash/t1/restore'))
      .flush({ name: 'Photos (restored)', parentId: null });
    http
      .expectOne((r) => r.url.endsWith('/api/trash/t2/restore'))
      .flush({}, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    expect(main.textContent).toContain('1 selected');
    expect(main.querySelector('[role="alert"]')).toBeTruthy();
    expect(main.querySelector('[aria-label="Restore Photos"]')).toBeNull();
    click('Restore selected');
    http
      .expectOne((r) => r.url.endsWith('/api/trash/t2/restore'))
      .flush({ name: 'Notes.txt', parentId: 'old' });
    fixture.detectChanges();
    expect(main.textContent).toContain('original folder');
    expect(main.textContent).toContain('Trash is empty');
    fixture.destroy();
  }, 30000);

  it('sends single removals only to the dedicated soft-delete endpoint and leaves failed items visible', () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    http.expectOne((r) => r.url.endsWith('/api/folder')).flush([]);
    http
      .expectOne((r) => r.url.endsWith('/api/media'))
      .flush({
        content: [{ id: 'live', filename: 'Diary.txt', size: 12, mediaType: 'DOCUMENT' }],
        totalElements: 1,
        totalPages: 1,
        number: 0,
        size: 20,
      });
    fixture.detectChanges();
    const board = fixture.componentInstance;
    board.openDeleteMedia(board.media()[0]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('30 days');
    board.confirmDelete();
    http
      .expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/media/live/trash'))
      .flush({}, { status: 404, statusText: 'Not found' });
    expect(board.media()).toHaveLength(1);
    expect(board.deleteError()).toBeTruthy();
    http.expectNone((r) => r.method === 'DELETE');
    fixture.destroy();
  }, 30000);
});
