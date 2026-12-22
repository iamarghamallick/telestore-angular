import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../core/services/auth-service';
import { UserService } from '../core/services/user-service';
import { HomeComponent } from './home-component/home-component';
import { ProfileComponent } from './profile-component/profile-component';

describe('Public and account pages', () => {
  it('changes the landing page actions with the current session', () => {
    const session = new BehaviorSubject(false);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { isAuthenticated$: session } },
      ],
    });
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('a[href="/register"]')).toBeTruthy();
    session.next(true);
    fixture.detectChanges();
    expect(root.querySelector('a[href="/drive/my-drive"]')).toBeTruthy();
    expect(root.querySelector('a[href="/register"]')).toBeNull();
  });

  it('keeps profile editing, validation, and cancel available', async () => {
    const profile = signal({ name: 'Alex', email: 'alex@example.test', id: 'one' });
    const updateProfile = vi.fn(({ name }: { name: string }) => {
      profile.update((user) => ({ ...user, name }));
      return of(profile());
    });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: UserService, useValue: { profile, updateProfile } },
      ],
    });
    const fixture = TestBed.createComponent(ProfileComponent);
    const root: HTMLElement = fixture.nativeElement;
    fixture.detectChanges();
    const edit = () => {
      root.querySelector<HTMLButtonElement>('[aria-label="Edit profile"]')!.click();
      fixture.detectChanges();
      return root.querySelector<HTMLInputElement>('#name')!;
    };
    edit().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(root.querySelector('#name')).toBeNull();
    const input = edit();
    await fixture.whenStable();
    expect(input.value).toBe('Alex');
    const save = root.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    input.value = '  ';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(save.disabled).toBe(true);
    input.value = '  Avery  ';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    save.click();
    fixture.detectChanges();
    expect(updateProfile).toHaveBeenCalledWith({ name: 'Avery' });
    expect(root.textContent).toContain('Changes saved');
  });
});
