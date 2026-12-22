import { HttpEventType, HttpRequest, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../core/services/auth-service';
import { FolderService } from '../../../core/services/folder-service';
import { UploadQueue } from '../../../core/services/upload-queue';
import { UploadManager } from '../../../shared/components/upload-manager/upload-manager';
import { Folder } from '../../../shared/models/folder';
import { DashboardComponent } from '../dashboard-component';
import { FileUpload } from './file-upload';

const work = { id: 'work', name: 'Work' } as Folder;
const file = (name: string) => new File(['sample'], name, { type: 'text/plain' });
const upload = (request: HttpRequest<unknown>) =>
  request.method === 'POST' && request.url.endsWith('/api/media/upload');

describe('File uploads', () => {
  let signedIn: BehaviorSubject<boolean>;
  let queue: UploadQueue;
  let http: HttpTestingController;

  beforeEach(() => {
    signedIn = new BehaviorSubject(true);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isAuthenticated$: signedIn } },
        {
          provide: FolderService,
          useValue: { getAllFolders: () => of([work]), getChildFolders: () => of([]) },
        },
      ],
    });
    queue = TestBed.inject(UploadQueue);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  it('bounds concurrency and cancels both pending and active uploads without affecting siblings', () => {
    queue.enqueue(['a', 'b', 'c', 'd', 'e'].map(file), null);
    const requests = http.match(upload);
    expect(requests).toHaveLength(3);
    expect(requests[0].request.reportUploadProgress).toBe(true);
    expect(requests[0].request.body.has('folderId')).toBe(false);
    const [first, , , fourth] = queue.items();
    queue.cancel(fourth.id);
    queue.cancel(first.id);
    expect(requests[0].cancelled).toBe(true);
    const next = http.expectOne(upload);
    expect(next.request.body.get('file').name).toBe('e');
    requests[1].flush({});
    requests[2].flush({});
    next.flush({});
    expect(queue.pending()).toBe(0);
    expect(queue.items().map((i) => i.status)).toEqual([
      'cancelled',
      'complete',
      'complete',
      'cancelled',
      'complete',
    ]);
    expect(queue.items()[1].file).toBeNull();
  });

  it('tracks independent progress, waits for the server and retries the exact file in its original folder', () => {
    const completed = vi.fn();
    queue.uploaded.subscribe(completed);
    const original = file('same.txt');
    queue.enqueue([original], work);
    queue.enqueue([file('same.txt')], null);
    const [one, two] = http.match(upload);
    one.event({ type: HttpEventType.UploadProgress, loaded: 1, total: 4 });
    two.event({ type: HttpEventType.UploadProgress, loaded: 4, total: 4 });
    expect(queue.items().map((i) => i.progress)).toEqual([25, 100]);
    expect(queue.pending()).toBe(2);
    expect(completed).not.toHaveBeenCalled();
    one.flush({ message: 'Temporarily unavailable' }, { status: 503, statusText: 'Unavailable' });
    two.flush({});
    expect(queue.items()[0].error).toBe('Temporarily unavailable');
    expect(completed).toHaveBeenCalledExactlyOnceWith(null);
    for (const item of queue.items()) queue.retry(item.id);
    const retry = http.expectOne(upload);
    expect(retry.request.body.get('folderId')).toBe(work.id);
    expect(retry.request.body.get('file')).toBe(original);
    expect(queue.items()[0].progress).toBe(0);
    retry.flush({});
    expect(completed).toHaveBeenLastCalledWith(work.id);
  });

  it('keeps requests alive when minimized and supports cancel, retry and dismiss from the panel', () => {
    const fixture = TestBed.createComponent(UploadManager);
    const root: HTMLElement = fixture.nativeElement;
    const click = (label: string) => {
      root.querySelector<HTMLButtonElement>('button[aria-label="' + label + '"]')!.click();
      fixture.detectChanges();
    };
    queue.enqueue([file('notes.txt')], work);
    const initial = http.expectOne(upload);
    initial.event({ type: HttpEventType.UploadProgress, loaded: 2, total: 5 });
    fixture.detectChanges();
    expect(root.textContent).toContain('Work');
    expect(root.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')).toBe('40');
    click('Minimize uploads');
    expect(root.querySelector('ul')).toBeNull();
    expect(initial.cancelled).toBe(false);
    click('Expand uploads');
    click('Cancel upload of notes.txt');
    expect(initial.cancelled).toBe(true);
    click('Retry upload of notes.txt');
    http.expectOne(upload).flush({}, { status: 413, statusText: 'Too large' });
    fixture.detectChanges();
    expect(root.textContent).toContain('File exceeds the upload limit.');
    click('Retry upload of notes.txt');
    http.expectOne(upload).flush({});
    fixture.detectChanges();
    expect(root.textContent).toContain('1 file uploaded');
    click('Close upload manager');
    expect(root.querySelector('aside')).toBeNull();
  }, 30_000);

  it('accepts multiple picker selections including a repeated file and clears sessions on logout', () => {
    const fixture = TestBed.createComponent(FileUpload);
    fixture.componentRef.setInput('folder', null);
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    expect(input.multiple).toBe(true);
    Object.defineProperty(input, 'files', { value: [file('one'), file('two')] });
    input.dispatchEvent(new Event('change'));
    input.dispatchEvent(new Event('change'));
    expect(queue.items()).toHaveLength(4);
    const requests = http.match(upload);
    fixture.destroy();
    expect(requests[0].cancelled).toBe(false);
    signedIn.next(false);
    expect(requests.every((r) => r.cancelled)).toBe(true);
    expect(queue.items()).toHaveLength(0);
  });

  it('handles nested drag events, ignores text and skips folders without losing files', () => {
    const fixture = TestBed.createComponent(FileUpload);
    fixture.componentRef.setInput('folder', work);
    fixture.detectChanges();
    const a = file('a');
    const b = file('b');
    const transfer = {
      types: ['Files'],
      files: [a, b],
      items: [
        { kind: 'file', getAsFile: () => a },
        { kind: 'file', webkitGetAsEntry: () => ({ isDirectory: true }) },
        { kind: 'file', getAsFile: () => b },
      ],
    };
    const drag = (type: string, dataTransfer: unknown = transfer) => {
      const event = Object.assign(new Event(type, { cancelable: true }), { dataTransfer });
      document.dispatchEvent(event);
      fixture.detectChanges();
      return event.defaultPrevented;
    };
    expect(drag('drop', { files: [], types: ['text/plain'] })).toBe(false);
    drag('dragenter');
    drag('dragenter');
    drag('dragleave');
    expect(fixture.nativeElement.textContent).toContain('Drop files to upload');
    expect(drag('dragover')).toBe(true);
    expect(drag('drop')).toBe(true);
    expect(fixture.nativeElement.textContent).not.toContain('Drop files to upload');
    expect(fixture.nativeElement.textContent).toContain('Folders were skipped');
    expect(queue.items().map((item) => item.name)).toEqual(['a', 'b']);
    const requests = http.match(upload);
    expect(requests).toHaveLength(2);
    for (const r of requests) {
      expect(r.request.body.get('folderId')).toBe(work.id);
      r.flush({});
    }
    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();
    expect(drag('drop')).toBe(true);
    http.expectNone(upload);
  });

  it('refreshes the visible folder once per burst and avoids unrelated folder refreshes', () => {
    vi.useFakeTimers();
    const listing = (req: HttpRequest<unknown>) => req.url.endsWith('/api/media');
    const empty = { content: [], totalElements: 0, totalPages: 0 };
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    http.expectOne(listing).flush(empty);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No files here yet');
    expect(fixture.nativeElement.textContent).toContain('choose files');
    queue.enqueue([file('root')], null);
    fixture.componentInstance.openFolder(work);
    http.expectOne(req => req.method === 'POST' && req.url.endsWith('/api/library/folder/work/open')).flush(null);
    http.expectOne(listing).flush(empty);
    http.expectOne(upload).flush({});
    vi.advanceTimersByTime(500);
    http.expectNone(listing);
    queue.enqueue([file('a'), file('b')], work);
    for (const request of http.match(upload)) request.flush({});
    vi.advanceTimersByTime(500);
    const refresh = http.expectOne(listing);
    expect(refresh.request.params.get('folderId')).toBe(work.id);
    refresh.flush(empty);
    fixture.destroy();
  }, 30_000);
});
