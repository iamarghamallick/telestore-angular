import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const snoozeKey = 'telestore.installAfter';

function snoozed() {
  try {
    return Number(localStorage.getItem(snoozeKey)) > Date.now();
  } catch {
    return false;
  }
}

@Injectable({ providedIn: 'root' })
export class AppInstall {
  private readonly promptEvent = signal<InstallEvent | null>(null);
  private readonly dismissed = signal(snoozed());
  private readonly standalone = window.matchMedia?.('(display-mode: standalone)');
  readonly installed = signal(
    !!this.standalone?.matches || !!(navigator as Navigator & { standalone?: boolean }).standalone,
  );
  readonly busy = signal(false);
  readonly help = signal(false);
  readonly ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  readonly suggest = computed(
    () => !this.installed() && !this.dismissed() && (!!this.promptEvent() || this.ios),
  );

  constructor() {
    const ready = (event: Event) => {
      event.preventDefault();
      this.promptEvent.set(event as InstallEvent);
    };
    const done = () => {
      this.installed.set(true);
      this.promptEvent.set(null);
      this.help.set(false);
    };
    window.addEventListener('beforeinstallprompt', ready);
    window.addEventListener('appinstalled', done);
    const modeChanged = () => {
      if (this.standalone?.matches) done();
    };
    this.standalone?.addEventListener?.('change', modeChanged);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('beforeinstallprompt', ready);
      window.removeEventListener('appinstalled', done);
      this.standalone?.removeEventListener?.('change', modeChanged);
    });
  }

  dismiss() {
    this.dismissed.set(true);
    try {
      localStorage.setItem(snoozeKey, String(Date.now() + 14 * 86400000));
    } catch {
      /* Dismiss for this session. */
    }
  }

  async install() {
    if (this.installed() || this.busy()) return;
    const event = this.promptEvent();
    this.dismiss();
    if (!event) {
      this.help.set(true);
      return;
    }
    this.promptEvent.set(null);
    this.busy.set(true);
    try {
      await event.prompt();
      if ((await event.userChoice).outcome === 'accepted') this.installed.set(true);
    } catch {
      if (!this.installed()) this.help.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}
