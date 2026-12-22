import { AppInstall } from '../../../core/services/app-install';
import { Component, inject } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { heroArrowDownTray } from '@ng-icons/heroicons/outline';
import { phosphorGithubLogoBold, phosphorLinkedinLogoBold } from '@ng-icons/phosphor-icons/bold';

@Component({
  imports: [NgIcon],
  providers: [
    provideIcons({ heroArrowDownTray, phosphorGithubLogoBold, phosphorLinkedinLogoBold }),
  ],
  selector: 'app-footer-component',
  templateUrl: './footer-component.html',
})
export class FooterComponent {
  protected readonly pwa = inject(AppInstall);
  currentYear = new Date().getFullYear();

  developerName = 'Argha Mallick';
  githubUrl = 'https://github.com/iamarghamallick';
  linkedinUrl = 'https://www.linkedin.com/in/iamarghamallick';
}
