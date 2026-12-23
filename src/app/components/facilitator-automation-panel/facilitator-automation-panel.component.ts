// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { DatePipe } from '@angular/common';
import { Component, inject, input, signal } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { take } from 'rxjs/operators';
import {
  AutomationRun,
  AutomationRunSource,
  AutomationTask,
} from 'src/app/generated/blueprint.api';
import { AutomationRunDataService } from 'src/app/data/automation-run/automation-run-data.service';
import { isFinal, triggerSummary } from 'src/app/utilities/automation-tasks';
import {
  DeploymentRuns,
  TaskScore,
  canCancel,
  cannotRerun,
  cannotRun,
} from 'src/app/utilities/facilitation';
import { AutomationStatusChipComponent } from '../automation-status-chip/automation-status-chip.component';

const SOURCES: Record<AutomationRunSource, string> = {
  Manual: 'Run by hand',
  Schedule: 'At its event time',
  Chain: 'Triggered by another task',
  Rerun: 'Run again',
  GroupStart: 'Started with its group',
  Participant: 'Run by a participant',
};

/**
 * A scenario event's automation tasks on the Facilitator View: how each is triggered, and every run of it in this
 * deployment, newest first, with who or what started it, how it went, and the actions a facilitator has on it.
 */
@Component({
  selector: 'app-facilitator-automation-panel',
  imports: [
    AutomationStatusChipComponent,
    DatePipe,
    MatButton,
    MatIcon,
    MatTooltip,
  ],
  templateUrl: './facilitator-automation-panel.component.html',
  styleUrls: ['./facilitator-automation-panel.component.scss'],
})
export class FacilitatorAutomationPanelComponent {
  private runData = inject(AutomationRunDataService);

  readonly tasks = input<AutomationTask[]>([]);
  readonly runs = input<DeploymentRuns>(new DeploymentRuns([], null));
  readonly canAct = input(false);
  /** The names of the MSEL's tasks, by id, for naming a trigger. */
  readonly taskNames = input<Map<string, string>>(new Map());
  /** Each task's points, by id. */
  readonly scores = input<Map<string, TaskScore>>(new Map());
  /** Names of the users who started runs, by id. */
  readonly userNames = input<Map<string, string>>(new Map());

  /** Whether any of the event's tasks offers points, so the panel has a Score column. */
  hasScores(): boolean {
    return this.tasks().some(
      (t) => (this.scores().get(t.id)?.totalScore ?? 0) > 0,
    );
  }

  score(task: AutomationTask): TaskScore | undefined {
    return this.scores().get(task.id);
  }

  readonly errorMessage = signal('');

  /** The task's runs in this deployment, newest first. */
  runsOf(task: AutomationTask): AutomationRun[] {
    return this.runs().byTask.get(task.id) ?? [];
  }

  source(run: AutomationRun): string {
    return SOURCES[run.source] ?? run.source;
  }

  who(run: AutomationRun): string {
    return run.requestedBy
      ? (this.userNames().get(run.requestedBy) ?? 'A user')
      : 'Blueprint';
  }

  trigger(task: AutomationTask): string {
    return triggerSummary(
      task.triggerCondition,
      this.taskNames().get(task.triggerTaskId),
    );
  }

  vms(run: AutomationRun | undefined): string {
    const names = [
      ...new Set((run?.results ?? []).map((r) => r.vmName).filter((n) => !!n)),
    ];
    return names.length > 0 ? names.join(', ') : '—';
  }

  /**
   * Every result's output, each labelled with its VM and iteration when the run has several, or why the run ended
   * without any.
   */
  outputs(run: AutomationRun | undefined): string[] {
    const results = [...(run?.results ?? [])].sort(
      (a, b) =>
        (a.iteration ?? 0) - (b.iteration ?? 0) ||
        (a.vmName ?? '').localeCompare(b.vmName ?? ''),
    );
    const withOutput = results.filter((r) => !!r.actualOutput);
    if (withOutput.length === 0) {
      return run?.statusDetail ? [run.statusDetail] : [];
    }
    const byVm = new Set(results.map((r) => r.vmName)).size > 1;
    const byIteration = new Set(results.map((r) => r.iteration)).size > 1;
    return withOutput.map((r) => {
      const label = [
        byVm ? r.vmName : '',
        byIteration ? `iteration ${r.iteration}` : '',
      ]
        .filter((part) => !!part)
        .join(', ');
      return label ? `${label}: ${r.actualOutput}` : r.actualOutput;
    });
  }

  isRunning(run: AutomationRun | undefined): boolean {
    return !!run && !isFinal(run.status);
  }

  cannotRun(task: AutomationTask): string {
    return cannotRun(task, this.runs(), this.canAct());
  }

  cannotRerun(task: AutomationTask, run: AutomationRun): string {
    return cannotRerun(run, task, this.runs(), this.canAct());
  }

  canCancel(run: AutomationRun | undefined): boolean {
    return canCancel(run, this.canAct());
  }

  // the buttons stay hoverable while disabled (disabledInteractive), to show why, so a click is checked here
  run(task: AutomationTask) {
    if (this.cannotRun(task)) return;
    this.act(this.runData.run(task.id), `${task.name} could not be run.`);
  }

  rerun(task: AutomationTask, run: AutomationRun) {
    if (this.cannotRerun(task, run)) return;
    this.act(
      this.runData.rerun(run.id),
      `${task.name} could not be run again.`,
    );
  }

  cancel(task: AutomationTask, run: AutomationRun) {
    this.act(
      this.runData.cancel(run.id),
      `${task.name} could not be cancelled; it may have just ended.`,
    );
  }

  private act(
    request: ReturnType<AutomationRunDataService['run']>,
    failure: string,
  ) {
    this.errorMessage.set('');
    request.pipe(take(1)).subscribe({
      error: () => this.errorMessage.set(failure),
    });
  }
}
