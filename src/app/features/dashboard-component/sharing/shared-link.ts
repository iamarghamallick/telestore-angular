import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { SharedView } from './shared-view';

@Component({
  imports: [SharedView],
  template: `
    <div
      class="min-h-[75dvh] bg-slate-50 py-6 text-slate-900 sm:px-6 dark:bg-slate-950 dark:text-white"
    >
      <div class="mx-auto max-w-5xl rounded-3xl bg-white py-2 dark:bg-slate-900">
        @if (token(); as key) {
          @for (id of [key]; track id) {
            <app-shared-view [token]="id" />
          }
        } @else {
          <h1 class="px-6 py-16 text-center text-xl">This sharing link is incomplete.</h1>
        }
      </div>
    </div>
  `,
})
export class SharedLink {
  protected readonly token = toSignal(
    inject(ActivatedRoute).fragment.pipe(
      map((value) => (value && /^[\w-]{43}$/.test(value) ? value : null)),
    ),
  );
}
