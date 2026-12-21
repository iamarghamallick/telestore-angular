import { Routes } from '@angular/router';
import { authGuard, loginGuard } from './core/guards/auth-guard';
import { LoginComponent } from './features/login-component/login-component';
import { HomeComponent } from './features/home-component/home-component';
import { RegisterComponent } from './features/register-component/register-component';
import { OauthSuccessComponent } from './features/oauth-success-component/oauth-success-component';
import { ProfileComponent } from './features/profile-component/profile-component';
import { NotFoundComponent } from './features/not-found-component/not-found-component';
import { ForgotPasswordComponent } from './features/forgot-password-component/forgot-password-component';
import { ResetPasswordComponent } from './features/reset-password-component/reset-password-component';
import { ResendVerificationComponent } from './features/resend-verification-component/resend-verification-component';
import { VerifyEmailComponent } from './features/verify-email-component/verify-email-component';
import { driveSections } from './features/dashboard-component/drive-sections';

export const routes: Routes = [
    {
        path: 'share',
        loadComponent: () => import('./features/dashboard-component/sharing/shared-link').then(m => m.SharedLink),
    },
    {
        path: '',
        pathMatch: 'full',
        component: HomeComponent,
    },
    {
        path: 'register',
        pathMatch: 'full',
        component: RegisterComponent,
        canActivate: [loginGuard],
    },
    {
        path: 'login',
        pathMatch: 'full',
        component: LoginComponent,
        canActivate: [loginGuard],
    },
    {
        path: 'login/oauth2/oauth-success',
        pathMatch: 'full',
        component: OauthSuccessComponent,
        canActivate: [loginGuard],
    },
    {
        path: 'drive/:section',
        pathMatch: 'full',
        canMatch: [(_, segments) => driveSections.some(({ id }) => id === segments[1]?.path)],
        loadComponent: () => import('./features/dashboard-component/drive-shell/drive-shell')
            .then((component) => component.DriveShell),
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
        component: ProfileComponent,
        canActivate: [authGuard],
    },
    {
        path: 'forgot-password',
        pathMatch: 'full',
        component: ForgotPasswordComponent,
    },
    {
        path: 'reset-password',
        pathMatch: 'full',
        component: ResetPasswordComponent,
    },
    {
        path: 'resend-verification',
        pathMatch: 'full',
        component: ResendVerificationComponent,
    },
    {
        path: 'verify-email',
        pathMatch: 'full',
        component: VerifyEmailComponent,
    },
    {
        path: '**',
        component: NotFoundComponent,
    },
];
