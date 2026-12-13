import { Component, computed, inject, OnInit } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { JobsStore } from '../data-access/jobs.store';
import { WalletStore } from '../../wallet/data-access/wallet.store';
import { AuthService } from '../../auth/auth.service';
import { JobStatusSelectComponent } from '../ui/job-status-select.component';
import {
  JobSortKey,
  JobStatus,
  JOB_STATUSES,
  JOB_STATUS_LABELS,
} from '../models/job-posting.model';

@Component({
  selector: 'app-job-list-page',
  standalone: true,
  imports: [RouterLink, JobStatusSelectComponent],
  template: `
    <div class="min-h-screen bg-gray-50">
      <!-- ── Site Header ───────────────────────────────────────────── -->
      <header
        class="sticky top-0 z-10 border-b border-indigo-800 bg-indigo-700 shadow-md"
        role="banner"
      >
        <div class="mx-auto max-w-5xl px-4 py-3">
          <div class="flex items-center justify-between">
            <h1 class="text-xl font-bold tracking-tight text-white">
              Job Tracker
            </h1>

            <div class="flex items-center gap-3">
              <!-- Coin balance — same live region as the tasks page -->
              <div
                class="flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-1.5
                       ring-1 ring-indigo-400"
                role="status"
                aria-live="polite"
                aria-atomic="true"
                [attr.aria-label]="
                  'Coin balance: ' + walletStore.balance() + ' coins'
                "
              >
                <span aria-hidden="true" class="text-lg leading-none">🪙</span>
                <span class="text-sm font-bold text-white">
                  {{ walletStore.balance() }}
                </span>
              </div>

              @if (authService.user(); as user) {
                <div class="flex items-center gap-2">
                  @if (user.photoURL) {
                    <img
                      [src]="user.photoURL"
                      [alt]="user.displayName ?? 'User'"
                      class="h-8 w-8 rounded-full ring-2 ring-indigo-400"
                    />
                  }
                  <button
                    (click)="signOut()"
                    class="rounded-lg bg-indigo-800 px-3 py-1.5 text-xs font-medium
                           text-indigo-200 transition hover:bg-indigo-900"
                  >
                    Sign out
                  </button>
                </div>
              }
            </div>
          </div>

          <!-- Row 2: nav links -->
          <div class="mt-2 flex items-center gap-2">
            <a
              routerLink="/tasks"
              class="rounded-lg bg-indigo-800 px-3 py-1.5 text-xs font-medium
                     text-indigo-200 transition hover:bg-indigo-900 hover:text-white"
            >
              ✅ Tasks
            </a>
            <a
              routerLink="/rewards"
              class="rounded-lg bg-indigo-800 px-3 py-1.5 text-xs font-medium
                     text-indigo-200 transition hover:bg-indigo-900 hover:text-white"
            >
              🏆 Rewards
            </a>
            <a
              routerLink="/news"
              class="rounded-lg bg-indigo-800 px-3 py-1.5 text-xs font-medium
                     text-indigo-200 transition hover:bg-indigo-900 hover:text-white"
            >
              📰 News
            </a>
          </div>
        </div>
      </header>

      <!-- ── Main Content ──────────────────────────────────────────── -->
      <main class="mx-auto max-w-5xl space-y-6 px-4 py-8" id="main-content">
        <!-- "+N coins" confirmation. Only rendered when the server actually paid
             out on this transition — never on a re-apply. -->
        @if (jobsStore.lastAward(); as award) {
          <div
            class="flex items-center justify-between rounded-xl border border-emerald-200
                   bg-emerald-50 px-4 py-3 text-emerald-800"
            role="status"
            aria-live="polite"
          >
            <span class="text-sm font-semibold">
              🪙 +{{ award.coins }} coins earned for applying!
            </span>
            <button
              type="button"
              class="rounded-lg px-2 py-1 text-xs text-emerald-700 hover:bg-emerald-100"
              aria-label="Dismiss"
              (click)="jobsStore.dismissAward()"
            >
              ✕
            </button>
          </div>
        }

        <!-- ── Stat tiles ─────────────────────────────────────────── -->
        <section
          aria-label="Job statistics"
          class="grid grid-cols-1 gap-4 sm:grid-cols-3"
        >
          <div class="rounded-xl border border-gray-200 bg-white p-4">
            <p
              class="text-xs font-medium uppercase tracking-wide text-gray-400"
            >
              Coins earned
            </p>
            <p class="mt-1 text-2xl font-bold text-gray-800">
              🪙 {{ jobsStore.coinsEarned() }}
            </p>
          </div>

          <div class="rounded-xl border border-gray-200 bg-white p-4">
            <p
              class="text-xs font-medium uppercase tracking-wide text-gray-400"
            >
              Applied this week
            </p>
            <p class="mt-1 text-2xl font-bold text-gray-800">
              {{ jobsStore.appliedThisWeek() }}
            </p>
          </div>

          <div class="rounded-xl border border-gray-200 bg-white p-4">
            <p
              class="text-xs font-medium uppercase tracking-wide text-gray-400"
            >
              Offer rate
            </p>
            <p class="mt-1 text-2xl font-bold text-gray-800">
              {{ offerRateLabel() }}
            </p>
          </div>
        </section>

        <!-- ── Status filter (segmented control) ──────────────────── -->
        <section aria-label="Filter by status">
          <div
            class="inline-flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1"
            role="group"
          >
            <button
              type="button"
              class="rounded-lg px-3 py-1.5 text-xs font-medium transition"
              [class]="segmentClass(null)"
              [attr.aria-pressed]="jobsStore.statusFilter() === null"
              (click)="jobsStore.setStatusFilter(null)"
            >
              All ({{ jobsStore.jobs().length }})
            </button>
            @for (status of statuses; track status) {
              <button
                type="button"
                class="rounded-lg px-3 py-1.5 text-xs font-medium transition"
                [class]="segmentClass(status)"
                [attr.aria-pressed]="jobsStore.statusFilter() === status"
                (click)="jobsStore.setStatusFilter(status)"
              >
                {{ label(status) }} ({{ jobsStore.countsByStatus()[status] }})
              </button>
            }
          </div>
        </section>

        <!-- ── Jobs table ─────────────────────────────────────────── -->
        <section aria-labelledby="jobs-table-heading">
          <h2 id="jobs-table-heading" class="sr-only">Job postings</h2>

          @if (jobsStore.isLoading()) {
            <div
              class="flex items-center justify-center gap-3 rounded-xl border border-gray-200
                     bg-white py-12 text-gray-400"
              role="status"
              aria-live="polite"
            >
              <svg
                class="h-5 w-5 animate-spin"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <circle
                  class="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  stroke-width="4"
                />
                <path
                  class="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                />
              </svg>
              <span class="text-sm">Loading…</span>
            </div>
          } @else if (jobsStore.error()) {
            <div
              class="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
              role="alert"
              aria-live="assertive"
            >
              <p class="font-semibold">Something went wrong</p>
              <p>{{ jobsStore.error() }}</p>
            </div>
          } @else if (jobsStore.visibleJobs().length === 0) {
            <div
              class="rounded-xl border border-dashed border-gray-300 bg-white py-12
                     text-center text-sm text-gray-400"
              role="status"
            >
              @if (jobsStore.jobs().length === 0) {
                <p>No job postings yet. Save one with the browser extension!</p>
              } @else {
                <p>No postings match this filter.</p>
              }
            </div>
          } @else {
            <div
              class="overflow-x-auto rounded-xl border border-gray-200 bg-white"
            >
              <table class="w-full text-left text-sm">
                <thead class="border-b border-gray-200 bg-gray-50">
                  <tr>
                    @for (col of columns; track col.key) {
                      <th
                        scope="col"
                        class="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500"
                        [class.text-right]="col.align === 'right'"
                        [attr.aria-sort]="ariaSort(col.key)"
                      >
                        <button
                          type="button"
                          class="inline-flex items-center gap-1 transition hover:text-gray-800"
                          (click)="jobsStore.sortBy(col.key)"
                        >
                          {{ col.label }}
                          <span aria-hidden="true" class="text-[10px]">
                            {{ sortIndicator(col.key) }}
                          </span>
                        </button>
                      </th>
                    }
                    <th scope="col" class="px-4 py-3">
                      <span class="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  @for (job of jobsStore.visibleJobs(); track job.id) {
                    <tr
                      class="border-b border-gray-100 transition hover:bg-gray-50"
                    >
                      <td class="px-4 py-3 align-middle">
                        <a
                          [href]="job.url"
                          target="_blank"
                          rel="noopener noreferrer"
                          class="font-medium text-indigo-700 hover:underline"
                        >
                          {{ job.title }}
                        </a>
                        @if (job.location) {
                          <p class="text-xs text-gray-400">
                            {{ job.location }}
                          </p>
                        }
                      </td>

                      <td class="px-4 py-3 align-middle text-gray-600">
                        {{ job.company || '—' }}
                      </td>

                      <td class="px-4 py-3 align-middle">
                        <app-job-status-select
                          [status]="job.status"
                          [ariaLabel]="'Change status for ' + job.title"
                          (statusChange)="onStatusChange(job.id, $event)"
                        />
                      </td>

                      <td
                        class="px-4 py-3 align-middle text-right whitespace-nowrap"
                      >
                        <span class="text-sm font-semibold text-gray-700">
                          🪙 {{ job.coinReward }}
                        </span>
                        @if (job.coinsAwarded) {
                          <!-- Reassures the user why re-applying won't pay again -->
                          <span
                            class="ml-1 text-xs text-emerald-600"
                            title="Coins already awarded"
                          >
                            ✓
                          </span>
                        }
                      </td>

                      <td class="px-4 py-3 align-middle text-right">
                        <button
                          type="button"
                          class="rounded-lg px-2 py-1 text-xs text-gray-400 transition
                                 hover:bg-rose-50 hover:text-rose-600"
                          [attr.aria-label]="'Delete ' + job.title"
                          (click)="onDelete(job.id)"
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>
      </main>
    </div>
  `,
})
export class JobListPageComponent implements OnInit {
  protected readonly jobsStore = inject(JobsStore);
  protected readonly walletStore = inject(WalletStore);
  protected readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly statuses = JOB_STATUSES;

  protected readonly columns: ReadonlyArray<{
    key: JobSortKey;
    label: string;
    align?: 'right';
  }> = [
    { key: 'title', label: 'Role' },
    { key: 'company', label: 'Company' },
    { key: 'status', label: 'Status' },
    { key: 'coinReward', label: 'Reward', align: 'right' },
  ];

  /** `offerRate` is null when nothing has been applied to — show a dash, not 0%. */
  protected readonly offerRateLabel = computed(() => {
    const rate = this.jobsStore.offerRate();
    return rate === null ? '—' : `${rate}%`;
  });

  ngOnInit(): void {
    this.jobsStore.loadJobs();
  }

  protected label(status: JobStatus): string {
    return JOB_STATUS_LABELS[status];
  }

  protected segmentClass(status: JobStatus | null): string {
    return this.jobsStore.statusFilter() === status
      ? 'bg-indigo-600 text-white'
      : 'text-gray-600 hover:bg-gray-100';
  }

  protected sortIndicator(key: JobSortKey): string {
    if (this.jobsStore.sortKey() !== key) return '';
    return this.jobsStore.sortDirection() === 'asc' ? '▲' : '▼';
  }

  protected ariaSort(key: JobSortKey): 'ascending' | 'descending' | 'none' {
    if (this.jobsStore.sortKey() !== key) return 'none';
    return this.jobsStore.sortDirection() === 'asc'
      ? 'ascending'
      : 'descending';
  }

  onStatusChange(id: string, status: JobStatus): void {
    this.jobsStore.updateStatus(id, status);
  }

  onDelete(id: string): void {
    this.jobsStore.deleteJob(id);
  }

  signOut(): void {
    this.authService.signOut().then(() => this.router.navigate(['/']));
  }
}
