import { effect, Service, signal } from '@angular/core';

@Service()
export class ThemeService {
  // The early script in index.html resolves the stored choice or system preference.
  readonly darkModeSignal = signal(document.documentElement.classList.contains('dark'));

  constructor() {
    effect(() => {
      const dark = this.darkModeSignal();
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    });
  }

  toggleTheme() {
    this.darkModeSignal.update((value) => !value);
    try {
      localStorage.setItem('theme', this.darkModeSignal() ? 'dark' : 'light');
    } catch {
      // Keep the chosen appearance for this session.
    }
  }
}
