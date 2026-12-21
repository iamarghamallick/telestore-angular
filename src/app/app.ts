import { AfterViewInit, Component, inject, signal } from '@angular/core';
import { UploadQueue } from './core/services/upload-queue';
import { UploadManager } from './shared/components/upload-manager/upload-manager';
import { RouterOutlet } from '@angular/router';
import { NavbarComponent } from "./shared/components/navbar-component/navbar-component";
import { FooterComponent } from "./shared/components/footer-component/footer-component";

@Component({
  imports: [RouterOutlet, NavbarComponent, FooterComponent, UploadManager],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App implements AfterViewInit {
  protected readonly uploads = inject(UploadQueue);
  protected readonly title = signal('telestore-angular');

  ngAfterViewInit(): void {

    const loader: HTMLElement | null = document.getElementById('app-loader');

    if (loader) {
      loader.classList.add('loader-hidden');
      loader.addEventListener('transitionend', function () {
        loader.remove();
      }, { once: true });
    }
  }
}
