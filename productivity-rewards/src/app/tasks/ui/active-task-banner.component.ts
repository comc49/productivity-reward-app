import { Component, computed, input, output } from '@angular/core';
import { TaskSession } from '../models/task-session.model';

/** Countdown for the task being worked on, shown above the task lists. */
@Component({
  selector: 'app-active-task-banner',
  standalone: true,
  template: `
    <section
      class="rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm"
      aria-labelledby="active-task-heading"
    >
      <div class="flex items-start justify-between gap-4">
        <div class="min-w-0">
          <p
            id="active-task-heading"
            class="text-xs font-semibold uppercase tracking-wide text-indigo-600"
          >
            {{ isDone() ? 'Time is up' : 'Working on' }}
          </p>
          <p class="mt-1 truncate text-base font-semibold text-gray-900">
            {{ session().title }}
          </p>
          <p class="mt-0.5 text-xs text-gray-500">
            🪙 {{ session().coins }} coins after {{ session().coins }}
            {{ session().coins === 1 ? 'minute' : 'minutes' }} of work
          </p>
        </div>
        <p
          class="shrink-0 font-mono text-3xl font-bold tabular-nums text-indigo-700"
          role="timer"
          aria-live="off"
          [attr.aria-label]="remainingLabel() + ' left'"
        >
          {{ remainingLabel() }}
        </p>
      </div>

      <div
        class="mt-4 h-2 overflow-hidden rounded-full bg-indigo-100"
        role="progressbar"
        aria-label="Task progress"
        aria-valuemin="0"
        aria-valuemax="100"
        [attr.aria-valuenow]="percent()"
      >
        <div
          class="h-full rounded-full bg-indigo-600 transition-[width] duration-1000 ease-linear"
          [style.width.%]="percent()"
        ></div>
      </div>

      <div class="mt-4 flex items-center justify-between gap-3">
        <p class="text-xs text-gray-500" role="status" aria-live="polite">
          @if (error()) {
            <span class="text-red-600">{{ error() }}</span>
          } @else if (isDone()) {
            Collecting your coins…
          } @else {
            Rewards are locked until the timer finishes.
          }
        </p>
        @if (!isDone()) {
          <button
            type="button"
            class="shrink-0 rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-700
                   transition hover:bg-gray-200 disabled:opacity-50
                   focus:outline-none focus:ring-2 focus:ring-gray-400 focus:ring-offset-2"
            [disabled]="isBusy()"
            (click)="giveUp.emit()"
          >
            Give up (no coins)
          </button>
        }
      </div>
    </section>
  `,
})
export class ActiveTaskBannerComponent {
  readonly session = input.required<TaskSession>();
  readonly remainingLabel = input.required<string>();
  /** 0 to 1. */
  readonly progress = input.required<number>();
  readonly isDone = input(false);
  readonly isBusy = input(false);
  readonly error = input<string | null>(null);
  readonly giveUp = output<void>();

  protected readonly percent = computed(() =>
    Math.round(this.progress() * 100),
  );
}
