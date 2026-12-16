// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { AsyncPipe, DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import {
  takeUntilDestroyed,
  toObservable,
  toSignal,
} from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogClose } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatLabel } from '@angular/material/input';
import { MatOption, MatSelect } from '@angular/material/select';
import {
  CrucibleDialogActionsDirective,
  CrucibleDialogComponent,
  CrucibleDialogContentDirective,
} from '@cmusei/crucible-common';
import { EMPTY, Observable, interval, of } from 'rxjs';
import {
  catchError,
  map,
  switchMap,
  take,
  takeWhile,
  tap,
} from 'rxjs/operators';
import {
  AutomationActionDefinition,
  AutomationRun,
  AutomationRunKind,
  AutomationService,
  AutomationVmPreview,
  PlayerService,
  View,
} from 'src/app/generated/blueprint.api';
import { AutomationActionDataService } from 'src/app/data/automation-action/automation-action-data.service';
import { AutomationRunDataService } from 'src/app/data/automation-run/automation-run-data.service';
import { AutomationRunQuery } from 'src/app/data/automation-run/automation-run.query';
import {
  AutomationTaskDraft,
  chainEnded,
  runChain,
  toFields,
} from 'src/app/utilities/automation-tasks';
import { AutomationStatusChipComponent } from '../automation-status-chip/automation-status-chip.component';

/** What the API said was wrong: a ProblemDetails' detail, or its title. */
function problemText(error: unknown): string | undefined {
  const body = (error as { error?: unknown } | null)?.error;
  if (body && typeof body === 'object') {
    const { detail, title } = body as { detail?: unknown; title?: unknown };
    if (typeof detail === 'string' && detail) return detail;
    if (typeof title === 'string' && title) return title;
  }
  return undefined;
}

export interface AutomationTestDialogData {
  mselId: string;
  scenarioEventId: string;
  /** "Event 4", to title the dialog. */
  eventLabel: string;
  /** The tasks that can be tested; the first is chosen, unless taskId names another. */
  tasks: AutomationTaskDraft[];
  taskId?: string;
  /** Which of the tasks are saved, and so tested with their stored secrets and history. */
  savedTaskIds: string[];
  /** The view to choose first: the MSEL's test view, or its own. */
  playerViewId?: string | null;
  /** The MSEL's own deployed view, which a test is warned about touching. */
  deployedPlayerViewId?: string | null;
}

/**
 * Tests an automation task against one of the user's own Player views, as it is in the editor, saved or not. The
 * run is a test: it is kept apart from the exercise's history and only the newest few are kept.
 */
@Component({
  selector: 'app-automation-test-dialog',
  imports: [
    AsyncPipe,
    AutomationStatusChipComponent,
    CrucibleDialogActionsDirective,
    CrucibleDialogComponent,
    CrucibleDialogContentDirective,
    DatePipe,
    FormsModule,
    MatButton,
    MatCheckbox,
    MatDialogClose,
    MatFormField,
    MatIcon,
    MatLabel,
    MatOption,
    MatSelect,
  ],
  templateUrl: './automation-test-dialog.component.html',
  styleUrls: ['./automation-test-dialog.component.scss'],
})
export class AutomationTestDialogComponent {
  readonly data = inject<AutomationTestDialogData>(MAT_DIALOG_DATA);
  private actionData = inject(AutomationActionDataService);
  private automationService = inject(AutomationService);
  private playerService = inject(PlayerService);
  private runData = inject(AutomationRunDataService);
  private runQuery = inject(AutomationRunQuery);
  private destroyRef = inject(DestroyRef);

  readonly views = signal<View[] | undefined>(undefined);
  readonly viewsError = signal('');
  readonly playerViewId = signal<string | null>(null);
  readonly taskId = signal(this.data.taskId ?? this.data.tasks[0]?.id);
  readonly includeChain = signal(false);
  readonly preview = signal<AutomationVmPreview | undefined>(undefined);
  /** While the test is asked for, before its run is known. */
  private readonly starting = signal(false);
  readonly errorMessage = signal('');
  readonly runId = signal<string | null>(null);

  readonly task = computed(() =>
    this.data.tasks.find((t) => t.id === this.taskId()),
  );
  // the catalog may arrive after the dialog opens, so the definition follows it
  private readonly actions = toSignal(this.actionData.actions, {
    initialValue: [] as AutomationActionDefinition[],
  });
  readonly definition = computed(() =>
    this.actions().find((a) => a.action === this.task()?.action),
  );
  readonly isSaved = computed(() =>
    this.data.savedTaskIds.includes(this.taskId()),
  );
  readonly touchesDeployedView = computed(
    () =>
      !!this.data.deployedPlayerViewId &&
      this.playerViewId() === this.data.deployedPlayerViewId,
  );
  /** The test's run, then the runs of the tasks chained after it, which the API makes as each run ends. */
  readonly chain$: Observable<AutomationRun[]> = toObservable(this.runId).pipe(
    switchMap((id) =>
      id
        ? this.runQuery.selectAll().pipe(map((runs) => runChain(id, runs)))
        : of<AutomationRun[]>([]),
    ),
  );
  private readonly chain = toSignal(this.chain$, {
    initialValue: [] as AutomationRun[],
  });
  /**
   * Until the test's run and every run chained after it have ended. A run's end can reach the store before the run
   * chained after it, so this may go off and on again for a moment; the poll waits for the whole chain.
   */
  readonly running = computed(
    () =>
      this.starting() || (this.chain().length > 0 && !chainEnded(this.chain())),
  );
  readonly previous$: Observable<AutomationRun[]> = toObservable(
    this.taskId,
  ).pipe(
    switchMap((id) =>
      this.isSaved()
        ? this.runQuery.selectByTask(id, AutomationRunKind.Test)
        : of<AutomationRun[]>([]),
    ),
    map((runs) => runs.filter((r) => r.id !== this.runId()).slice(0, 5)),
  );

  constructor() {
    this.actionData.load();
    this.playerService
      .getMyPlayerViews()
      .pipe(take(1))
      .subscribe({
        next: (views) => {
          const sorted = [...views].sort((a, b) =>
            (a.name ?? '').localeCompare(b.name ?? ''),
          );
          this.views.set(sorted);
          const preferred = sorted.find((v) => v.id === this.data.playerViewId);
          this.setView(preferred?.id ?? sorted[0]?.id ?? null);
        },
        error: () =>
          this.viewsError.set(
            'Your Player views could not be read, so there is no view to test against.',
          ),
      });
    toObservable(this.taskId)
      .pipe(takeUntilDestroyed())
      .subscribe((id) => {
        if (this.data.savedTaskIds.includes(id)) {
          this.runData.loadByTask(this.data.mselId, id, AutomationRunKind.Test);
        }
      });
    // The VMs the task's mask matches in the chosen view. A newer task or view drops the request before it, and the
    // preview is empty until its answer, so Run Test never goes by another task's or view's VMs.
    toObservable(
      computed(() => ({
        task: this.task(),
        viewId: this.playerViewId(),
        requiresVm: !!this.definition()?.requiresVm,
      })),
    )
      .pipe(
        tap(() => this.preview.set(undefined)),
        switchMap(({ task, viewId, requiresVm }) =>
          !task || !viewId || !requiresVm || !task.vmMask
            ? of(undefined)
            : this.automationService
                .previewAutomationTaskVms(this.data.mselId, {
                  playerViewId: viewId,
                  vmMask: task.vmMask,
                })
                .pipe(
                  catchError(() =>
                    of({ error: 'The VMs could not be listed.', vms: [] }),
                  ),
                ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((p) => this.preview.set(p));
  }

  setView(id: string | null) {
    this.playerViewId.set(id);
  }

  setTask(id: string) {
    this.taskId.set(id);
    this.runId.set(null);
  }

  canRun(): boolean {
    const definition = this.definition();
    // until the catalog arrives, what the action needs is not known
    if (!definition) return false;
    const needsView = (definition?.requires ?? []).includes('playerView');
    return (
      !!this.task() &&
      !this.running() &&
      (!needsView || !!this.playerViewId()) &&
      !(definition?.requiresVm && (this.preview()?.vms?.length ?? 0) === 0)
    );
  }

  runTest() {
    const task = this.task();
    if (!task) return;
    this.starting.set(true);
    this.errorMessage.set('');
    this.runData
      .test({
        scenarioEventId: this.data.scenarioEventId,
        taskId: this.isSaved() ? task.id : null,
        task: toFields(task),
        playerViewId: this.playerViewId(),
        includeChain: this.includeChain(),
      })
      .pipe(take(1))
      .subscribe({
        next: (run) => {
          this.runId.set(run.id);
          this.starting.set(false);
          this.watch(run);
        },
        error: (error: unknown) => {
          this.starting.set(false);
          this.errorMessage.set(
            problemText(error) ?? 'The test could not be started.',
          );
        },
      });
  }

  /**
   * Follows the run and the runs chained after it to their end. Their updates arrive over SignalR for those who can
   * open the Facilitator View, as everyone who may test a task can; the API is also asked every two seconds for the
   * MSEL's test runs made since, which brings each run's results, until the whole chain has ended.
   */
  private watch(run: AutomationRun) {
    // as an ISO string: the generated client sends a Date as JSON, in quotes, which the API refuses
    const since = run.dateCreated
      ? (new Date(run.dateCreated).toISOString() as unknown as Date)
      : undefined;
    interval(2000)
      .pipe(
        switchMap(() =>
          this.automationService
            .getAutomationRunsByMsel(
              this.data.mselId,
              AutomationRunKind.Test,
              undefined,
              since,
            )
            .pipe(catchError(() => EMPTY)),
        ),
        tap((runs) => runs.forEach((r) => this.runData.updateStore(r))),
        takeWhile((runs) => !chainEnded(runChain(run.id, runs)), true),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  taskLabel(task: AutomationTaskDraft): string {
    const index = this.data.tasks.indexOf(task);
    return `${index + 1}. ${task.name || 'New task'}`;
  }
}
