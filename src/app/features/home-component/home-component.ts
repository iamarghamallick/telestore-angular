import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  heroArrowRight,
  heroCloudArrowUp,
  heroUsers,
  heroPhoto,
  heroFolder,
  heroStar,
  heroMagnifyingGlass,
  heroDocumentText,
  heroMusicalNote,
  heroClock,
} from '@ng-icons/heroicons/outline';
import { toSignal } from '@angular/core/rxjs-interop';
import { AuthService } from '../../core/services/auth-service';

@Component({
  selector: 'app-home-component',
  imports: [RouterLink, NgIcon],
  providers: [
    provideIcons({
      heroArrowRight,
      heroCloudArrowUp,
      heroUsers,
      heroPhoto,
      heroFolder,
      heroStar,
      heroMagnifyingGlass,
      heroDocumentText,
      heroMusicalNote,
      heroClock,
    }),
  ],
  templateUrl: './home-component.html',
  styleUrl: './home-component.css',
})
export class HomeComponent {
  protected readonly signedIn = toSignal(inject(AuthService).isAuthenticated$);
  protected readonly features = [
    {
      icon: 'heroCloudArrowUp',
      title: 'Upload together',
      text: 'Drop a batch of files into My Drive. Track, cancel or retry each upload separately.',
      route: 'my-drive',
    },
    {
      icon: 'heroUsers',
      title: 'Share on your terms',
      text: 'Invite people by email or send a link. Choose who can view and who can edit.',
      route: 'shared',
    },
    {
      icon: 'heroClock',
      title: 'Pick up where you left off',
      text: 'Find recently opened files and folders across devices, including items shared with you.',
      route: 'recent',
    },
  ];
}
