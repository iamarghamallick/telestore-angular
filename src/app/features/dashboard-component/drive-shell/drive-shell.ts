import { AppInstall } from '../../../core/services/app-install';
import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  heroArrowRightOnRectangle,
  heroArrowDownTray,
  heroArrowUpTray,
  heroBars3,
  heroChevronDown,
  heroClock,
  heroCloud,
  heroFolder,
  heroFolderPlus,
  heroHome,
  heroMoon,
  heroPlus,
  heroStar,
  heroSun,
  heroTrash,
  heroUserCircle,
  heroUsers,
  heroXMark,
} from '@ng-icons/heroicons/outline';
import { filter, finalize, map } from 'rxjs';
import { AuthService } from '../../../core/services/auth-service';
import { ThemeService } from '../../../core/services/theme-service';
import { UserService } from '../../../core/services/user-service';
import { DashboardComponent } from '../dashboard-component';
import { driveSections } from '../drive-sections';
import { DriveLibrary } from '../drive-library';

@Component({
  selector: 'app-drive-shell',
  imports: [DashboardComponent, RouterLink, NgTemplateOutlet, NgIcon],
  providers: [
    DriveLibrary,
    provideIcons({
      heroArrowRightOnRectangle,
      heroArrowDownTray,
      heroArrowUpTray,
      heroBars3,
      heroChevronDown,
      heroClock,
      heroCloud,
      heroFolder,
      heroFolderPlus,
      heroHome,
      heroMoon,
      heroPlus,
      heroStar,
      heroSun,
      heroTrash,
      heroUserCircle,
      heroUsers,
      heroXMark,
    }),
  ],
  host: {
    '(document:click)': 'menu.set(null)',
    '(document:keydown.escape)': 'menu.set(null)',
    '(window:resize)': 'closeDesktopDrawer()',
  },
  templateUrl: './drive-shell.html',
})
export class DriveShell {
  protected readonly pwa = inject(AppInstall);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly user = inject(UserService);
  private readonly library = inject(DriveLibrary);
  private readonly auth = inject(AuthService);
  private readonly board = viewChild.required(DashboardComponent);
  private readonly drawer = viewChild.required<ElementRef<HTMLDialogElement>>('drawer');
  protected readonly sections = driveSections;
  protected readonly theme = inject(ThemeService);
  protected readonly profile = this.user.profile;
  protected readonly menu = signal<'new' | 'account' | null>(null);
  protected readonly signingOut = signal(false);
  protected readonly drawerOpen = signal(false);
  private readonly snapshot = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.route.snapshot),
    ),
    { initialValue: this.route.snapshot },
  );
  protected readonly section = computed(
    () =>
      driveSections.find(({ id }) => id === this.snapshot().paramMap.get('section')) ??
      driveSections[1],
  );
  protected readonly folderId = computed(() =>
    this.section().id === 'my-drive' ? this.snapshot().queryParamMap.get('folder') : null,
  );

  constructor() {
    effect(() => {
      const id = this.profile()?.id;
      if (id) this.library.importLegacy(id);
    });
    if (!this.profile())
      this.user
        .fetchProfie()
        .pipe(takeUntilDestroyed())
        .subscribe({ error: () => {} });
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.closeNavigation());
  }

  protected openNavigation(): void {
    this.menu.set(null);
    this.board().closeAllMenus();
    this.drawer().nativeElement.showModal();
    this.drawerOpen.set(true);
  }

  protected closeNavigation(): void {
    this.menu.set(null);
    if (this.drawerOpen()) this.drawer().nativeElement.close();
    this.drawerOpen.set(false);
  }

  protected closeDesktopDrawer(): void {
    if (this.drawerOpen() && window.matchMedia('(min-width: 64rem)').matches)
      this.closeNavigation();
  }

  protected toggleMenu(menu: 'account' | 'new', event: MouseEvent): void {
    event.stopPropagation();
    this.board().closeAllMenus();
    this.menu.update((value) => (value === menu ? null : menu));
  }

  protected create(folder: boolean): void {
    this.closeNavigation();
    if (folder) this.board().openCreateFolder();
    else this.board().browseFiles();
  }

  protected openFolder(id: string | null): void {
    this.router.navigate(['/drive/my-drive'], { queryParams: id ? { folder: id } : {} });
  }

  protected logout(): void {
    if (this.signingOut()) return;
    this.signingOut.set(true);
    this.auth
      .logout()
      .pipe(
        finalize(() => {
          this.user.clearProfile();
          this.signingOut.set(false);
        }),
      )
      .subscribe({ error: () => {} });
  }
}
