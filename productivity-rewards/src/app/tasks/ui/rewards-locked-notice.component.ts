import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Shown on the reward pages while a task timer is running. */
@Component({
  selector: 'app-rewards-locked-notice',
  standalone: true,
  imports: [RouterLink],
  template: `
    <div
      class="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50
             p-4 text-sm text-amber-800"
      role="status"
    >
      <span aria-hidden="true" class="text-xl">🔒</span>
      <p class="min-w-0 flex-1">
        Rewards are locked while you work on
        <strong>{{ taskTitle() }}</strong> ({{ remainingLabel() }} left).
      </p>
      <a
        routerLink="/tasks"
        class="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white
               transition hover:bg-amber-700"
      >
        Back to task
      </a>
    </div>
  `,
})
export class RewardsLockedNoticeComponent {
  readonly taskTitle = input.required<string>();
  readonly remainingLabel = input.required<string>();
}
