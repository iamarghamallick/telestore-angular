import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppInstall } from './app-install';

describe('App installation', () => {
  beforeEach(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
  });

  function offer(outcome: 'accepted' | 'dismissed') {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: vi.fn(async () => {}),
      userChoice: Promise.resolve({ outcome }),
    });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    return event;
  }

  it('waits for a click and consumes each install event only once', async () => {
    const app = TestBed.inject(AppInstall);
    const event = offer('accepted');
    expect(app.suggest()).toBe(true);
    expect(event.prompt).not.toHaveBeenCalled();
    await Promise.all([app.install(), app.install()]);
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(app.installed()).toBe(true);
    expect(app.suggest()).toBe(false);
  });

  it('snoozes the suggestion without disabling manual installation', async () => {
    const app = TestBed.inject(AppInstall);
    const event = offer('dismissed');
    app.dismiss();
    expect(app.suggest()).toBe(false);
    expect(Number(localStorage.getItem('telestore.installAfter'))).toBeGreaterThan(Date.now());
    await app.install();
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(app.installed()).toBe(false);
    await app.install();
    expect(app.help()).toBe(true);
    window.dispatchEvent(new Event('appinstalled'));
    expect(app.help()).toBe(false);
    expect(app.installed()).toBe(true);
  });

  it('hides install actions in standalone mode', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const app = TestBed.inject(AppInstall);
    expect(app.installed()).toBe(true);
    await app.install();
    expect(app.help()).toBe(false);
  });
});
