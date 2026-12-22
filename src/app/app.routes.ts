import { Routes } from '@angular/router';
import { authGuard, loginGuard } from './core/guards/auth-guard';
import { HomeComponent } from './features/home-component/home-component';
import { driveSections } from './features/dashboard-component/drive-sections';

export const routes: Routes = [
  {
    path: 'share',
    loadComponent: () =>
      import('./features/dashboard-component/sharing/shared-link').then((m) => m.SharedLink),
  },
  {
    path: '',
    pathMatch: 'full',
    component: HomeComponent,
  },
  {
    path: 'register',
    pathMatch: 'full',
    loadComponent: () =>
      import('./features/register-component/register-component').then((m) => m.RegisterComponent),
    canActivate: [loginGuard],
  },
  {
    path: 'login',
    pathMatch: 'full',
    loadComponent: () =>
      import('./features/login-component/login-component').then((m) => m.LoginComponent),
    canActivate: [loginGuard],
  },
  {
    path: 'login/oauth2/oauth-success',
    pathMatch: 'full',
    loadComponent: () =>
      import('./features/oauth-success-component/oauth-success-component').then(
        (m) => m.OauthSuccessComponent,
      ),
    canActivate: [loginGuard],
  },
  {
    path: 'drive/:section',
    pathMatch: 'full',
    canMatch: [(_, segments) => driveSections.some(({ id }) => id === segments[1]?.path)],
    loadComponent: () =>
      import('./features/dashboard-component/drive-shell/drive-shell').then(
        (component) => component.DriveShell,
      ),
    canActivate: [authGuard],
  },
  {
    path: 'drive',
    pathMatch: 'full',
    redirectTo: 'drive/my-drive',
  },
  {
    path: 'profile',
    pathMatch: 'full',
    loadComponent: () =>
      import('./features/profile-component/profile-component').then((m) => m.ProfileComponent),
    canActivate: [authGuard],
  },
  {
    path: 'forgot-password',
    pathMatch: 'full',
    loadComponent: () =>
      import('./features/forgot-password-component/forgot-password-component').then(
        (m) => m.ForgotPasswordComponent,
      ),
  },
  {
    path: 'reset-password',
    pathMatch: 'full',
    loadComponent: () =>
      import('./features/reset-password-component/reset-password-component').then(
        (m) => m.ResetPasswordComponent,
      ),
  },
  {
    path: 'resend-verification',
    pathMatch: 'full',
    loadComponent: () =>
      import('./features/resend-verification-component/resend-verification-component').then(
        (m) => m.ResendVerificationComponent,
      ),
  },
  {
    path: 'verify-email',
    pathMatch: 'full',
    loadComponent: () =>
      import('./features/verify-email-component/verify-email-component').then(
        (m) => m.VerifyEmailComponent,
      ),
  },
  {
    path: '**',
    loadComponent: () =>
      import('./features/not-found-component/not-found-component').then((m) => m.NotFoundComponent),
  },
];
