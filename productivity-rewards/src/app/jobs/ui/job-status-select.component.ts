import { Component, input, output } from '@angular/core';
import {
  JobStatus,
  JOB_STATUSES,
  JOB_STATUS_LABELS,
} from '../models/job-posting.model';

/** Tailwind classes per status — keeps the pipeline colour-coded at a glance. */
const STATUS_CLASSES: Record<JobStatus, string> = {
  SAVED: 'bg-gray-100 text-gray-700 ring-gray-300',
  APPLIED: 'bg-blue-100 text-blue-700 ring-blue-300',
  INTERVIEWING: 'bg-amber-100 text-amber-700 ring-amber-300',
  OFFER: 'bg-emerald-100 text-emerald-700 ring-emerald-300',
  REJECTED: 'bg-rose-100 text-rose-700 ring-rose-300',
};

/** The per-row status control: a colour-coded badge plus a picker. */
@Component({
  selector: 'app-job-status-select',
  standalone: true,
  template: `
    <div class="flex items-center gap-2">
      <span
        class="rounded-full px-2 py-0.5 text-xs font-semibold ring-1"
        [class]="statusClass()"
      >
        {{ label(status()) }}
      </span>

      <select
        class="rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs
               text-gray-700 focus:border-indigo-500 focus:outline-none"
        [value]="status()"
        [attr.aria-label]="ariaLabel()"
        (change)="onChange($event)"
      >
        @for (option of statuses; track option) {
          <option [value]="option">{{ label(option) }}</option>
        }
      </select>
    </div>
  `,
})
export class JobStatusSelectComponent {
  readonly status = input.required<JobStatus>();
  readonly ariaLabel = input<string>('Change status');

  readonly statusChange = output<JobStatus>();

  protected readonly statuses = JOB_STATUSES;

  protected label(status: JobStatus): string {
    return JOB_STATUS_LABELS[status];
  }

  protected statusClass(): string {
    return STATUS_CLASSES[this.status()];
  }

  protected onChange(event: Event): void {
    this.statusChange.emit(
      (event.target as HTMLSelectElement).value as JobStatus,
    );
  }
}
