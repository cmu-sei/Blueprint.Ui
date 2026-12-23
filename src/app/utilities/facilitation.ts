// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import {
  AutomationRun,
  AutomationRunSource,
  AutomationStatus,
  AutomationTask,
  AutomationTrigger,
  Move,
  MselExecution,
} from 'src/app/generated/blueprint.api';
import { isFinal } from './automation-tasks';

/**
 * What a deployment's runs say about its tasks, by task: each task's runs newest first, and whether a task has
 * succeeded, which a task that is not repeatable runs only until it does.
 */
export class DeploymentRuns {
  readonly byTask = new Map<string, AutomationRun[]>();
  private readonly succeeded = new Set<string>();

  /**
   * runs: the MSEL's exercise runs, newest first; only those of mselRunId, the MSEL run its automation belongs to now
   * (the execution's), count.
   */
  constructor(runs: AutomationRun[], mselRunId: string | null | undefined) {
    runs
      .filter((r) => !!mselRunId && r.mselRunId === mselRunId)
      .forEach((r) => {
        if (!r.automationTaskId) return;
        this.byTask.set(r.automationTaskId, [
          ...(this.byTask.get(r.automationTaskId) ?? []),
          r,
        ]);
        if (r.status === AutomationStatus.Succeeded) {
          this.succeeded.add(r.automationTaskId);
        }
      });
  }

  latest(taskId: string): AutomationRun | undefined {
    return this.byTask.get(taskId)?.[0];
  }

  hasSucceeded(taskId: string): boolean {
    return this.succeeded.has(taskId);
  }
}

/** A task due at its event time that resuming the automation would record as skipped, and when it was due. */
export interface MissedTask {
  task: AutomationTask;
  dueAt: Date;
}

/**
 * The tasks resuming would record as skipped instead of running, as the API's scheduler decides: the enabled At Event
 * Time tasks whose event time passed more than graceSeconds ago, with no run since. One run by hand since its time has
 * had its run, and a scheduled one has been dealt with. Oldest first.
 */
export function tasksResumeWouldSkip(
  tasks: AutomationTask[],
  eventSeconds: Map<string, number>,
  startTime: Date | string,
  runs: DeploymentRuns,
  graceSeconds: number,
  now: Date,
): MissedTask[] {
  const start = new Date(startTime).valueOf();
  return tasks
    .filter(
      (t) =>
        t.enabled &&
        t.triggerCondition === AutomationTrigger.AtEventTime &&
        eventSeconds.has(t.scenarioEventId),
    )
    .map((task) => ({
      task,
      dueAt: new Date(start + eventSeconds.get(task.scenarioEventId) * 1000),
    }))
    .filter(
      ({ task, dueAt }) =>
        now.valueOf() - dueAt.valueOf() > graceSeconds * 1000 &&
        !(runs.byTask.get(task.id) ?? []).some(
          (r) =>
            r.source === AutomationRunSource.Schedule ||
            (!!r.dueAt && new Date(r.dueAt).valueOf() >= dueAt.valueOf()),
        ),
    )
    .sort((a, b) => a.dueAt.valueOf() - b.dueAt.valueOf());
}

/** Why a task cannot be run by hand now, as the API would refuse it; empty when it can. */
export function cannotRun(
  task: AutomationTask,
  runs: DeploymentRuns,
  canAct: boolean,
): string {
  if (!canAct)
    return 'Only a Facilitator or Owner of the deployed MSEL can run tasks.';
  if (!task.enabled) return 'The task is disabled.';
  const latest = runs.latest(task.id);
  if (latest && !isFinal(latest.status)) return 'The task is already running.';
  if (!task.repeatable && runs.hasSucceeded(task.id)) {
    return 'The task is not repeatable, and has already succeeded.';
  }
  return '';
}

/** Why a run cannot be run again now; empty when it can. */
export function cannotRerun(
  run: AutomationRun,
  task: AutomationTask | undefined,
  runs: DeploymentRuns,
  canAct: boolean,
): string {
  if (!canAct)
    return 'Only a Facilitator or Owner of the deployed MSEL can run tasks.';
  if (!task) return 'The task this run ran has been deleted.';
  if (!isFinal(run.status)) return 'The run has not ended.';
  if (!task.enabled) return 'The task is disabled.';
  // an older run is rerun from the history while a newer one may still be going
  const latest = runs.latest(task.id);
  if (latest && !isFinal(latest.status)) return 'The task is already running.';
  if (!task.repeatable && runs.hasSucceeded(task.id)) {
    return 'The task is not repeatable, and has already succeeded.';
  }
  return '';
}

export function canCancel(
  run: AutomationRun | undefined,
  canAct: boolean,
): boolean {
  return canAct && !!run && !isFinal(run.status) && !run.cancelRequested;
}

/** One status and a few words for an event's tasks, as its row shows them. */
export function eventAutomationSummary(
  tasks: AutomationTask[],
  runs: DeploymentRuns,
): { status: AutomationStatus | undefined; label: string } {
  const statuses = tasks.map((t) => runs.latest(t.id)?.status);
  const count = (...these: AutomationStatus[]) =>
    statuses.filter((s) => !!s && these.includes(s)).length;
  const total = tasks.length;
  const failed = count(
    AutomationStatus.Failed,
    AutomationStatus.Expired,
    AutomationStatus.Error,
  );
  if (failed > 0) {
    return {
      status: AutomationStatus.Failed,
      label: `${failed} of ${total} failed`,
    };
  }
  const running = count(AutomationStatus.Running, AutomationStatus.Queued);
  if (running > 0) {
    return { status: AutomationStatus.Running, label: `${running} running` };
  }
  const waiting = count(AutomationStatus.Pending);
  if (waiting > 0) {
    return { status: AutomationStatus.Pending, label: `${waiting} waiting` };
  }
  const succeeded = count(AutomationStatus.Succeeded);
  if (succeeded === total && total > 0) {
    return { status: AutomationStatus.Succeeded, label: `${total} succeeded` };
  }
  if (succeeded > 0) {
    return {
      status: AutomationStatus.Succeeded,
      label: `${succeeded} of ${total} succeeded`,
    };
  }
  return { status: undefined, label: `${total} not run` };
}

/** The counts the Facilitator View's summary shows. */
export function runCounts(tasks: AutomationTask[], runs: DeploymentRuns) {
  const statuses = tasks.map((t) => runs.latest(t.id)?.status);
  const has = (...these: AutomationStatus[]) =>
    statuses.filter((s) => !!s && these.includes(s)).length;
  return {
    failed: has(
      AutomationStatus.Failed,
      AutomationStatus.Expired,
      AutomationStatus.Error,
    ),
    running: has(AutomationStatus.Running, AutomationStatus.Queued),
    waiting: has(AutomationStatus.Pending),
  };
}

export type MoveState = 'completed' | 'current' | 'upcoming';

/** Where a move is in the deployed exercise; every move is upcoming before the first starts. */
export function moveState(
  moveNumber: number,
  execution: MselExecution | undefined,
): MoveState {
  const current = execution?.currentMoveNumber;
  if (current == null) return 'upcoming';
  if (moveNumber < current) return 'completed';
  return moveNumber === current ? 'current' : 'upcoming';
}

/**
 * Where a group is in the deployed exercise: completed when it comes before the current group (in an earlier move, or
 * earlier in the current move), current, or upcoming. A move started without a group is at its group 0.
 */
export function groupState(
  moveNumber: number,
  groupNumber: number,
  execution: MselExecution | undefined,
): MoveState {
  const move = moveState(moveNumber, execution);
  if (move !== 'current') return move;
  const current = execution.currentGroupNumber ?? 0;
  if (groupNumber < current) return 'completed';
  return groupNumber === current ? 'current' : 'upcoming';
}

/** The next move to start: the first after the current one, or the first when none has started. */
export function nextMove(
  moves: Move[],
  execution: MselExecution | undefined,
): Move | undefined {
  const current = execution?.currentMoveNumber;
  return [...moves]
    .sort((a, b) => a.moveNumber - b.moveNumber)
    .find((m) => current == null || m.moveNumber > current);
}

/** "+01:05:00" from the MSEL's start. */
export function formatOffset(seconds: number): string {
  const sign = seconds < 0 ? '-' : '+';
  const total = Math.abs(Math.round(seconds));
  const pad = (n: number) => `${n}`.padStart(2, '0');
  return `${sign}${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/** "in 12 min", "3 min ago", "now", from a time and the present. */
export function relativeTime(at: Date, now: Date): string {
  const minutes = Math.round((at.valueOf() - now.valueOf()) / 60000);
  if (minutes === 0) return 'now';
  const amount =
    Math.abs(minutes) >= 120
      ? `${Math.round(Math.abs(minutes) / 60)} h`
      : `${Math.abs(minutes)} min`;
  return minutes > 0 ? `in ${amount}` : `${amount} ago`;
}

/**
 * The tasks a facilitator is offered to run when a move or group starts: the enabled manual tasks of its events, in
 * event and list order. They run one after another, as the Steamfitter push ran a group's tasks.
 */
export function manualTasksOf(
  eventIds: string[],
  tasksByEvent: Map<string, AutomationTask[]>,
): AutomationTask[] {
  return eventIds.flatMap((id) =>
    (tasksByEvent.get(id) ?? []).filter(
      (t) => t.enabled && t.triggerCondition === AutomationTrigger.Manual,
    ),
  );
}

/** A task's points: its own, and with the tasks its outcome triggers. */
export interface TaskScore {
  score: number;
  totalScore: number;
  scoreEarned: number;
  totalScoreEarned: number;
}

export interface MselScore {
  score: number;
  scoreEarned: number;
  tasks: Map<string, TaskScore>;
}

const chainTriggers: AutomationTrigger[] = [
  AutomationTrigger.OnSuccess,
  AutomationTrigger.OnFailure,
  AutomationTrigger.OnCompletion,
  AutomationTrigger.OnExpiration,
];

/**
 * Scores a deployment's tasks as the API's AutomationScoring does, and as Steamfitter scored a scenario's: a task earns
 * its points when its newest run succeeded, and the most a chain can earn takes the best way each run can go.
 */
export function scoreTasks(
  tasks: AutomationTask[],
  runs: DeploymentRuns,
): MselScore {
  const ids = new Set(tasks.map((t) => t.id));
  const triggeredBy = (t: AutomationTask) =>
    t.triggerTaskId &&
    ids.has(t.triggerTaskId) &&
    chainTriggers.includes(t.triggerCondition)
      ? t.triggerTaskId
      : null;
  const children = new Map<string, AutomationTask[]>();
  tasks.forEach((t) => {
    const parent = triggeredBy(t);
    if (parent) children.set(parent, [...(children.get(parent) ?? []), t]);
  });
  const scores = new Map<string, TaskScore>();

  const score = (task: AutomationTask, path: Set<string>): TaskScore => {
    const known = scores.get(task.id);
    if (known) return known;
    const own = task.enabled ? Math.max(0, task.score ?? 0) : 0;
    const earned =
      runs.latest(task.id)?.status === AutomationStatus.Succeeded ? own : 0;
    // the writer refuses a loop; one in old data counts each task once
    const kids = (children.get(task.id) ?? [])
      .filter((c) => !path.has(c.id))
      .map((c) => ({ task: c, score: score(c, new Set([...path, c.id])) }));
    const sum = (trigger: AutomationTrigger) =>
      kids
        .filter((k) => k.task.triggerCondition === trigger)
        .reduce((total, k) => total + k.score.totalScore, 0);
    const completion =
      sum(AutomationTrigger.OnCompletion) +
      Math.max(
        sum(AutomationTrigger.OnSuccess),
        sum(AutomationTrigger.OnFailure),
      );
    const result: TaskScore = {
      score: own,
      totalScore:
        own + Math.max(completion, sum(AutomationTrigger.OnExpiration)),
      scoreEarned: earned,
      totalScoreEarned:
        earned + kids.reduce((total, k) => total + k.score.totalScoreEarned, 0),
    };
    scores.set(task.id, result);
    return result;
  };

  const roots = tasks.filter((t) => !triggeredBy(t));
  roots.forEach((r) => score(r, new Set([r.id])));
  tasks
    .filter((t) => !scores.has(t.id))
    .forEach((t) => score(t, new Set([t.id])));
  return {
    score: roots.reduce((total, r) => total + scores.get(r.id).totalScore, 0),
    scoreEarned: roots.reduce(
      (total, r) => total + scores.get(r.id).totalScoreEarned,
      0,
    ),
    tasks: scores,
  };
}

/** " · started 10:45", or nothing before the start time is known. */
export function startedText(
  startedAt: Date | string | null | undefined,
): string {
  return startedAt ? ` · started ${clockTime(startedAt)}` : '';
}

/** A time as the Facilitator View says it: "02:00 PM". */
export function clockTime(at: Date | string): string {
  return new Date(at).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * The record of the start of the current move and group: the latest Start Move or Start Group of the MSEL run,
 * mselRunId (the run a start writes, which has no task), when it was made since the position began at
 * positionStartedAt. A retry keeps that time, so its record counts; a start from before it, as when the MSEL has moved
 * on by itself since, is not this position's. It failed when an integration refused the change. The API decides a
 * retry the same way.
 */
export function latestStart(
  runs: AutomationRun[],
  mselRunId: string | null | undefined,
  positionStartedAt: Date | string | null | undefined,
): AutomationRun | undefined {
  const started = (r: AutomationRun) => {
    const at = r.startedAt ?? r.dateCreated;
    return at ? new Date(at).valueOf() : 0;
  };
  if (!positionStartedAt) return undefined;
  const since = new Date(positionStartedAt).valueOf();
  const latest = runs
    .filter(
      (r) =>
        !!mselRunId &&
        r.mselRunId === mselRunId &&
        !r.automationTaskId &&
        r.source === AutomationRunSource.GroupStart,
    )
    .reduce<AutomationRun | undefined>(
      (newest, r) => (!newest || started(r) > started(newest) ? r : newest),
      undefined,
    );
  return latest && started(latest) >= since ? latest : undefined;
}

/** How a move or group that runs on its own stands: when its first task started, and whether all have ended. */
export interface AutoStart {
  startedAt: Date;
  completed: boolean;
}

/**
 * Where a move's or group's timed tasks are, from their runs in the MSEL run: undefined until the first of its tasks
 * starts; completed once every enabled At Event Time task has a run that ended and none of its tasks is still going.
 */
export function autoStart(
  tasks: AutomationTask[],
  runs: DeploymentRuns,
): AutoStart | undefined {
  const enabled = tasks.filter((t) => t.enabled);
  const taskRuns = enabled.flatMap((t) => runs.byTask.get(t.id) ?? []);
  const starts = taskRuns
    .filter((r) => !!r.startedAt)
    .map((r) => new Date(r.startedAt).valueOf());
  if (starts.length === 0) return undefined;
  const timedEnded = enabled
    .filter((t) => t.triggerCondition === AutomationTrigger.AtEventTime)
    .every((t) => isFinal(runs.latest(t.id)?.status));
  return {
    startedAt: new Date(Math.min(...starts)),
    completed: timedEnded && taskRuns.every((r) => isFinal(r.status)),
  };
}

/** "Auto Started at 02:00 PM": a move or group whose timed tasks have begun. */
export function autoStartedText(startedAt: Date | string): string {
  return `Auto Started at ${clockTime(startedAt)}`;
}

/** "Current · started 10:45", or "Current" before the start time is known. */
export function currentStatus(
  startedAt: Date | string | null | undefined,
): string {
  return `Current${startedText(startedAt)}`;
}

/** "Move 2 at +00:30:00" and "in 23 min": the next move to start and when it is scheduled to. */
export function nextMoveStatus(
  moves: Move[],
  execution: MselExecution | undefined,
  startTime: Date | string | undefined,
  now: Date,
): { label: string; detail: string } | undefined {
  const move = nextMove(moves, execution);
  if (!move) return undefined;
  const at = new Date(
    new Date(startTime).valueOf() + (move.deltaSeconds ?? 0) * 1000,
  );
  return {
    label: `Move ${move.moveNumber} at ${formatOffset(move.deltaSeconds ?? 0)}`,
    detail: relativeTime(at, now),
  };
}
