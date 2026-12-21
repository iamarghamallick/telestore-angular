import {
  Component,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  heroXMark,
  heroLink,
  heroLockClosed,
  heroGlobeAlt,
  heroUserPlus,
} from '@ng-icons/heroicons/outline';
import { Observable, map } from 'rxjs';
import {
  Person,
  ShareRole,
  ShareTarget,
  Sharing,
  SharingService,
} from '../../../core/services/sharing-service';

@Component({
  selector: 'app-share-dialog',
  imports: [NgIcon],
  providers: [provideIcons({ heroXMark, heroLink, heroLockClosed, heroGlobeAlt, heroUserPlus })],
  templateUrl: './share-dialog.html',
})
export class ShareDialog {
  readonly target = input.required<ShareTarget>();
  readonly closed = output<void>();
  private readonly api = inject(SharingService);
  private readonly destroy = inject(DestroyRef);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly access = signal<Sharing | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly notice = signal('');
  protected readonly email = signal('');
  protected readonly role = signal<ShareRole>('VIEWER');
  protected readonly notifyPeople = signal(true);
  protected readonly manual = signal('');

  ngOnInit() {
    this.load();
  }
  ngAfterViewInit() {
    this.dialog().nativeElement.showModal();
  }
  protected load() {
    this.run(this.api.settings(this.target()));
  }
  protected close() {
    if (this.busy() && this.access()) return;
    this.dialog().nativeElement.close();
    this.closed.emit();
  }
  protected invite() {
    const address = this.email().trim();
    if (!address || this.busy()) return;
    this.run(
      this.api.grant(this.target(), address, this.role(), this.notifyPeople()).pipe(
        map((reply) => {
          this.email.set('');
          this.role.set('VIEWER');
          this.notice.set(
            reply.notificationFailed
              ? 'Access granted. The email could not be sent.'
              : 'Access granted to ' + address + '.',
          );
          return reply.sharing;
        }),
      ),
    );
  }
  protected changePerson(person: Person, role: ShareRole | 'remove') {
    if (role === 'remove') {
      this.run(this.api.revoke(this.target(), person), 'Direct access removed.');
    } else {
      this.run(
        this.api.grant(this.target(), person.email, role, false).pipe(map((r) => r.sharing)),
        'Permission updated.',
      );
    }
  }
  protected changeLink(value: ShareRole | 'restricted') {
    const role = value === 'restricted' ? null : value;
    this.run(
      this.api.link(this.target(), role),
      role ? 'Link access updated.' : 'Previous link disabled.',
    );
  }
  private run(request: Observable<Sharing>, message = '') {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    this.manual.set('');
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (data) => {
        this.access.set(data);
        if (message) this.notice.set(message);
        this.busy.set(false);
      },
      error: (err) => {
        this.busy.set(false);
        this.error.set(
          err.status === 400 && err.error?.message
            ? err.error.message
            : 'Could not update sharing. Check your access and try again.',
        );
      },
    });
  }
  protected async copy() {
    const token = this.access()?.link?.token;
    if (!token) return;
    // A fragment keeps the capability out of the initial page request and referrer.
    const url = new URL('share', document.baseURI);
    url.hash = token;
    this.notice.set('');
    this.manual.set('');
    try {
      await navigator.clipboard.writeText(url.href);
      this.notice.set('Link copied.');
    } catch {
      this.manual.set(url.href);
    }
  }
}
