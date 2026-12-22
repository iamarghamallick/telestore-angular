import { AppInstall } from './core/services/app-install';
import { AfterViewInit, Component, ElementRef, effect, viewChild, computed, inject } from '@angular/core';
import { UploadQueue } from './core/services/upload-queue';
import { UploadManager } from './shared/components/upload-manager/upload-manager';
import { Router, RouterOutlet } from '@angular/router';
import { NavbarComponent } from './shared/components/navbar-component/navbar-component';
import { FooterComponent } from './shared/components/footer-component/footer-component';

@Component({
  imports: [RouterOutlet, NavbarComponent, FooterComponent, UploadManager],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App implements AfterViewInit {
  protected readonly uploads = inject(UploadQueue);
  private readonly router = inject(Router);
  protected readonly inDrive = computed(() =>
    this.router.lastSuccessfulNavigation()?.finalUrl?.toString().startsWith('/drive/'),
  );

  protected readonly pwa = inject(AppInstall);
  private help = viewChild<ElementRef<HTMLDialogElement>>('installHelp');

  constructor() {
    effect(() => {
      const dialog = this.help()?.nativeElement;
      if (dialog && this.pwa.help() && !dialog.open) dialog.showModal();
      else if (dialog?.open && !this.pwa.help()) dialog.close();
    });
  }

  ngAfterViewInit(): void {
    const loader: HTMLElement | null = document.getElementById('app-loader');

    if (loader) {
      loader.classList.add('loader-hidden');
      loader.addEventListener(
        'transitionend',
        function () {
          loader.remove();
        },
        { once: true },
      );
    }
  }
}
