// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { Component, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatInput, MatSuffix } from '@angular/material/input';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MatTooltip } from '@angular/material/tooltip';
import { Sort } from '@angular/material/sort';
import { Router } from '@angular/router';
import { ComnSettingsService, Theme } from '@cmusei/crucible-common';
import { Observable, Subject, interval } from 'rxjs';
import { debounceTime, take } from 'rxjs/operators';
import {
  AutomationRun,
  AutomationRunKind,
  AutomationStatus,
  AutomationTask,
  AutomationTrigger,
  Card,
  DataField,
  DataValue,
  Move,
  MselExecution,
  MselItemStatus,
  Organization,
  ScenarioEvent,
  Team,
  User,
} from 'src/app/generated/blueprint.api';
import {
  AutomationRunQuery,
  newestFirst,
} from 'src/app/data/automation-run/automation-run.query';
import {
  AutomationTaskQuery,
  byDisplayOrder,
} from 'src/app/data/automation-task/automation-task.query';
import { CardQuery } from 'src/app/data/card/card.query';
import { DataFieldQuery } from 'src/app/data/data-field/data-field.query';
import { DataValueQuery } from 'src/app/data/data-value/data-value.query';
import { MoveQuery } from 'src/app/data/move/move.query';
import { MselExecutionDataService } from 'src/app/data/msel-execution/msel-execution-data.service';
import { MselPlus } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import { OrganizationQuery } from 'src/app/data/organization/organization.query';
import {
  DataValuePlus,
  ScenarioEventDataService,
  ScenarioEventView,
  ScenarioEventViewIndexing,
} from 'src/app/data/scenario-event/scenario-event-data.service';
import { ScenarioEventQuery } from 'src/app/data/scenario-event/scenario-event.query';
import { TeamQuery } from 'src/app/data/team/team.query';
import { UIDataService } from 'src/app/data/ui/ui-data.service';
import { UserQuery } from 'src/app/data/user/user.query';
import {
  AutoStart,
  autoStart,
  autoStartedText,
  DeploymentRuns,
  eventAutomationSummary,
  latestStart,
  formatOffset,
  groupState,
  manualTasksOf,
  moveState,
  MoveState,
  nextMoveStatus,
  currentStatus,
  startedText,
  MselScore,
  relativeTime,
  runCounts,
  scoreTasks,
  tasksResumeWouldSkip,
} from 'src/app/utilities/facilitation';
import { isFinal } from 'src/app/utilities/automation-tasks';
import {
  MoveAndGroupNumbers,
  MselSectionExpansion,
  MselSectionRow,
  buildSectionRows,
} from 'src/app/utilities/msel-section-rows';
import { AutomationStatusChipComponent } from '../automation-status-chip/automation-status-chip.component';
import { DataValueComponent } from '../data-value/data-value.component';
import { FacilitatorAutomationPanelComponent } from '../facilitator-automation-panel/facilitator-automation-panel.component';
import {
  MselAdvanceDialogComponent,
  MselAdvanceDialogData,
} from '../msel-advance-dialog/msel-advance-dialog.component';
import {
  AutomationResumeDialogComponent,
  AutomationResumeDialogData,
} from '../automation-resume-dialog/automation-resume-dialog.component';
import { DurationViewComponent } from '../shared/duration-view/duration-view.component';

/**
 * The Facilitator View: a deployed MSEL's events by move and group, with what their automation tasks have done in
 * this deployment. A Facilitator or Owner starts moves and groups, runs, reruns and cancels tasks, and pauses the
 * automation; an Editor or Approver sees the same, read-only.
 */
@Component({
  selector: 'app-facilitator-view',
  imports: [
    AutomationStatusChipComponent,
    DataValueComponent,
    DurationViewComponent,
    FacilitatorAutomationPanelComponent,
    FormsModule,
    MatButton,
    MatFormField,
    MatIcon,
    MatIconButton,
    MatInput,
    MatSlideToggle,
    MatSuffix,
    MatTooltip,
    NgTemplateOutlet,
  ],
  templateUrl: './facilitator-view.component.html',
  styleUrls: ['./facilitator-view.component.scss'],
})
export class FacilitatorViewComponent implements ScenarioEventView {
  private mselQuery = inject(MselQuery);
  private dataFieldQuery = inject(DataFieldQuery);
  private dataValueQuery = inject(DataValueQuery);
  private moveQuery = inject(MoveQuery);
  private cardQuery = inject(CardQuery);
  private organizationQuery = inject(OrganizationQuery);
  private teamQuery = inject(TeamQuery);
  private userQuery = inject(UserQuery);
  private scenarioEventDataService = inject(ScenarioEventDataService);
  private scenarioEventQuery = inject(ScenarioEventQuery);
  private automationTaskQuery = inject(AutomationTaskQuery);
  private automationRunQuery = inject(AutomationRunQuery);
  private executionData = inject(MselExecutionDataService);
  private uiDataService = inject(UIDataService);
  private settingsService = inject(ComnSettingsService);
  private router = inject(Router);
  private dialog = inject(MatDialog);
  private destroyRef = inject(DestroyRef);

  readonly loggedInUserId = input<string>(undefined);
  readonly userTheme = input<Theme>(undefined);
  /** Whether the user may act: start moves and groups, run tasks and pause. */
  readonly canFacilitate = input(false);
  // On the standalone page there is no Data Fields tab beside this view.
  readonly standalone = input(false);
  readonly canChooseFields = input(false);

  msel = new MselPlus();
  // ScenarioEventView
  mselScenarioEvents: ScenarioEvent[] = [];
  filterString = '';
  sort: Sort = { active: '', direction: '' };
  displayedScenarioEvents: ScenarioEvent[] = [];
  facilitatorDataFields: DataField[] = [];
  dataValues: DataValue[] = [];
  cardList: Card[] = [];
  users: User[] = [];
  viewIndex = new ScenarioEventViewIndexing();

  moveList: Move[] = [];
  teamList: Team[] = [];
  organizationList: Organization[] = [];
  /** The client's numbering, until the server's arrives. */
  private clientNumbers: MoveAndGroupNumbers = [];
  moveAndGroupNumbers: MoveAndGroupNumbers = [];
  execution: MselExecution | undefined;
  tasksByEvent = new Map<string, AutomationTask[]>();
  taskNames = new Map<string, string>();
  private exerciseRuns: AutomationRun[] = [];
  deploymentRuns = new DeploymentRuns([], null);
  scoring: MselScore = { score: 0, scoreEarned: 0, tasks: new Map() };
  userNames = new Map<string, string>();
  /** Off whenever the search row is closed, so no hidden filter applies: every event shows. */
  onlyEventsWithTasks = false;
  readonly sections = new MselSectionExpansion();
  showRealTime = this.uiDataService.useRealTime();
  /** The search row, closed until the filter button opens it. */
  showSearch = false;
  readonly filterChange = new Subject<string>();
  readonly now = signal(new Date());
  readonly pausing = signal(false);
  readonly retrying = signal(false);
  readonly errorMessage = signal('');
  private positionsChanged = new Subject<void>();
  private executionMselId = '';
  private eventNumbers = new Map<string, number>();

  blankDataValue = {
    id: '',
    scenarioEventId: '',
    dataFieldId: '',
    value: '',
    valueArray: [],
  } as DataValuePlus;
  // settings.json's tints for a highlighted event's row, as the other MSEL views use them
  private readonly tints = this.settingsService.settings as {
    DarkThemeTint?: number;
    LightThemeTint?: number;
  };
  private darkThemeTint = this.tints.DarkThemeTint || 0.7;
  private lightThemeTint = this.tints.LightThemeTint || 0.4;

  constructor() {
    (this.mselQuery.selectActive() as Observable<MselPlus>)
      .pipe(takeUntilDestroyed())
      .subscribe((msel) => {
        if (!msel) return;
        const changed = this.msel.id !== msel.id;
        const before = this.msel;
        this.msel = { ...msel } as MselPlus;
        // another facilitator's start or pause reaches this view as the MSEL's update: it is newer than the execution
        // read before it, including a first read still unanswered. So does a push or Remove Integrations, which
        // changes the MSEL's status and the MSEL run whose runs count: one that is not deployed has none.
        if (
          !changed &&
          (before.status !== msel.status ||
            before.automationPaused !== msel.automationPaused ||
            before.currentMoveNumber !== msel.currentMoveNumber ||
            before.currentGroupNumber !== msel.currentGroupNumber ||
            String(before.currentGroupStartedAt ?? '') !==
              String(msel.currentGroupStartedAt ?? ''))
        ) {
          // it outranks every read asked for before it, and the execution is read again
          this.executionData.live(msel.id, {
            status: msel.status,
            ...(msel.status !== MselItemStatus.Deployed
              ? { mselRunId: null }
              : {}),
            automationPaused: msel.automationPaused,
            currentMoveNumber: msel.currentMoveNumber,
            currentGroupNumber: msel.currentGroupNumber,
            currentGroupStartedAt: msel.currentGroupStartedAt ?? null,
          });
        }
        this.rebuildRuns();
        if (changed && msel.id) {
          this.watchExecution(msel.id);
          // tasks read before the MSEL arrived were left out, being of no MSEL yet
          this.groupTasks(
            [...this.automationTaskQuery.getAll()].sort(byDisplayOrder),
          );
        }
      });
    this.dataFieldQuery
      .selectAll()
      .pipe(takeUntilDestroyed())
      .subscribe((dataFields) => {
        this.facilitatorDataFields = dataFields
          .filter((df) => df.onFacilitatorView)
          .sort((a, b) => +a.displayOrder - +b.displayOrder);
        this.scenarioEventDataService.updateScenarioEventViewDataFields(this);
        this.scenarioEventDataService.updateScenarioEventViewDataValues(this);
        this.scenarioEventDataService.updateScenarioEventViewDisplayedEvents(
          this,
        );
      });
    this.dataValueQuery
      .selectAll()
      .pipe(takeUntilDestroyed())
      .subscribe((dataValues) => {
        this.dataValues = dataValues.map((dv) => ({ ...dv }));
        this.scenarioEventDataService.updateScenarioEventViewDataValues(this);
        this.scenarioEventDataService.updateScenarioEventViewDisplayedEvents(
          this,
        );
      });
    this.scenarioEventQuery
      .selectAll()
      .pipe(takeUntilDestroyed())
      .subscribe((scenarioEvents) => {
        this.scenarioEventDataService.refreshScenarioEventViewEvents(
          this,
          scenarioEvents,
        );
        this.eventNumbers = new Map(
          this.mselScenarioEvents.map((e, i) => [e.id, i + 1]),
        );
        this.renumber();
        this.scenarioEventDataService.updateScenarioEventViewDisplayedEvents(
          this,
        );
        this.positionsChanged.next();
      });
    this.moveQuery
      .selectAll()
      .pipe(takeUntilDestroyed())
      .subscribe((moves) => {
        // the API sends the numbers as strings
        this.moveList = moves
          .map((m) => ({
            ...m,
            moveNumber: Number(m.moveNumber),
            deltaSeconds: Number(m.deltaSeconds ?? 0),
          }))
          .sort((a, b) => a.moveNumber - b.moveNumber);
        this.renumber();
        this.positionsChanged.next();
      });
    this.cardQuery
      .selectAll()
      .pipe(takeUntilDestroyed())
      .subscribe((cards) => {
        this.cardList = cards;
        this.scenarioEventDataService.updateScenarioEventViewCards(this);
      });
    this.organizationQuery
      .selectAll()
      .pipe(takeUntilDestroyed())
      .subscribe((organizations) => {
        this.organizationList = organizations.filter(
          (org) => !org.isTemplate && org.mselId === this.msel.id,
        );
      });
    this.teamQuery
      .selectAll()
      .pipe(takeUntilDestroyed())
      .subscribe((teams) => (this.teamList = teams));
    this.userQuery
      .selectAll()
      .pipe(takeUntilDestroyed())
      .subscribe((users) => {
        this.users = users;
        this.userNames = new Map(users.map((u) => [u.id, u.name]));
      });
    this.automationTaskQuery
      .selectAll({ sortBy: byDisplayOrder })
      .pipe(takeUntilDestroyed())
      .subscribe((tasks) => this.groupTasks(tasks));
    this.automationRunQuery
      .selectAll({
        filterBy: (r) => r.kind === AutomationRunKind.Exercise,
        sortBy: newestFirst,
      })
      .pipe(takeUntilDestroyed())
      .subscribe((runs) => {
        this.exerciseRuns = runs;
        this.rebuildRuns();
      });
    // the server numbers the moves and groups the start endpoints take; ask again when events or moves change
    this.positionsChanged
      .pipe(debounceTime(500), takeUntilDestroyed())
      .subscribe(() => {
        if (this.executionMselId) this.executionData.load(this.executionMselId);
      });
    this.filterChange
      .pipe(debounceTime(250), takeUntilDestroyed())
      .subscribe(() => this.applyFilter(this.filterString));
    // relative times ("in 12 min") move on by themselves
    interval(30000)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.now.set(new Date()));
  }

  // ScenarioEventView
  get dataFields(): DataField[] {
    return this.facilitatorDataFields;
  }

  get userList(): User[] {
    return this.users;
  }

  // a facilitator runs every event, those hidden from the Exercise View too
  readonly showHiddenEvents = true;

  private watchExecution(mselId: string) {
    this.executionMselId = mselId;
    // read it again: the MSEL editor creates this view only while its tab is shown, and keeps the execution it read
    // when the MSEL opened, which a push or Remove Integrations on another tab has since left behind
    this.executionData.load(mselId);
    this.executionData
      .select(mselId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((execution) => {
        if (execution?.mselId !== this.executionMselId) return;
        this.execution = execution;
        this.renumber();
        // the execution names the MSEL run whose runs count
        this.rebuildRuns();
      });
  }

  /** The server's numbering when there is one, which is the one the start endpoints take. */
  private renumber() {
    this.clientNumbers = this.scenarioEventDataService.getMoveAndGroupNumbers(
      this.mselScenarioEvents,
      this.moveList,
    );
    const positions = this.execution?.positions;
    if (!positions || positions.length === 0) {
      this.moveAndGroupNumbers = this.clientNumbers;
      return;
    }
    const numbers = [] as unknown as MoveAndGroupNumbers;
    const byEvent = numbers as unknown as Record<string, number[]>;
    positions.forEach(
      (p) => (byEvent[p.scenarioEventId] = [p.moveNumber, p.groupNumber]),
    );
    this.moveAndGroupNumbers = numbers;
  }

  /** The MSEL's tasks by event, in their order, from the store's tasks. */
  private groupTasks(tasks: AutomationTask[]) {
    const byEvent = new Map<string, AutomationTask[]>();
    tasks
      .filter((t) => t.mselId === this.msel.id)
      .forEach((t) =>
        byEvent.set(t.scenarioEventId, [
          ...(byEvent.get(t.scenarioEventId) ?? []),
          t,
        ]),
      );
    this.tasksByEvent = byEvent;
    this.taskNames = new Map(tasks.map((t) => [t.id, t.name]));
    this.rescore();
  }

  private rebuildRuns() {
    // a MSEL that is not deployed has no runs that count, whatever execution was read before, as one kept from when
    // it was deployed
    const mselRunId =
      this.msel.status === MselItemStatus.Deployed
        ? this.execution?.mselRunId
        : undefined;
    this.deploymentRuns = new DeploymentRuns(this.exerciseRuns, mselRunId);
    this.lastStart = latestStart(
      this.exerciseRuns,
      mselRunId,
      this.execution?.currentGroupStartedAt,
    );
    this.rescore();
  }

  /** The record of the start that made the current move and group current; see latestStart. */
  private lastStart: AutomationRun | undefined;

  /** Whether CITE or Gallery refused part of the start of the current move or group. */
  get startFailed(): boolean {
    return this.lastStart?.status === AutomationStatus.Failed;
  }

  /** What the integrations said about the start of the current move or group, which "Failed start" shows on hover. */
  get startDetail(): string {
    return this.lastStart?.statusDetail ?? '';
  }

  /**
   * Starts the current move or group again, to retry what CITE or Gallery refused. Its tasks are not run again: the
   * first start ran them. The API keeps the time the move or group first started.
   */
  retryStart(event?: Event) {
    event?.stopPropagation();
    const move = this.currentMove;
    if (move == null || this.retrying()) return;
    const group = this.currentGroup ?? 0;
    this.retrying.set(true);
    this.errorMessage.set('');
    (group === 0
      ? this.executionData.startMove(this.msel.id, move, [])
      : this.executionData.startGroup(this.msel.id, move, group, [])
    )
      .pipe(take(1))
      .subscribe({
        next: () => this.retrying.set(false),
        error: () => {
          this.retrying.set(false);
          this.errorMessage.set(
            group === 0
              ? `Move ${move} could not be started again.`
              : `Move ${move} Group ${group} could not be started again.`,
          );
        },
      });
  }
  private rescore() {
    this.scoring = scoreTasks(this.allTasks, this.deploymentRuns);
  }

  get canAct(): boolean {
    return this.canFacilitate() && this.msel.status === MselItemStatus.Deployed;
  }

  get isPaused(): boolean {
    return !!(this.execution?.automationPaused ?? this.msel.automationPaused);
  }

  get currentMove(): number | null | undefined {
    const current =
      this.execution?.currentMoveNumber ?? this.msel.currentMoveNumber;
    return current == null ? current : Number(current);
  }

  get currentGroup(): number | null | undefined {
    const current =
      this.execution?.currentGroupNumber ?? this.msel.currentGroupNumber;
    return current == null ? current : Number(current);
  }

  private get position(): MselExecution {
    return {
      currentMoveNumber: this.currentMove,
      currentGroupNumber: this.currentGroup,
    };
  }

  eventTasks(event: ScenarioEvent): AutomationTask[] {
    return this.tasksByEvent.get(event.id) ?? [];
  }

  get allTasks(): AutomationTask[] {
    return [...this.tasksByEvent.values()].flat();
  }

  get counts() {
    return runCounts(this.allTasks, this.deploymentRuns);
  }

  summary(event: ScenarioEvent) {
    return eventAutomationSummary(this.eventTasks(event), this.deploymentRuns);
  }

  get next(): { label: string; detail: string } | undefined {
    return nextMoveStatus(
      this.moveList,
      this.position,
      this.msel.startTime,
      this.now(),
    );
  }

  /**
   * The rows: every move and group, so a move can always be started, and the events the search and the toggle leave.
   * The events stay in time order, the order the moves and groups run in. Every event's task panel starts closed.
   */
  get displayRows(): MselSectionRow[] {
    const rows = buildSectionRows(
      this.displayedScenarioEvents,
      this.moveAndGroupNumbers,
    ).filter(
      (row) =>
        row.type !== 'event' ||
        !this.onlyEventsWithTasks ||
        this.eventTasks(row.event).length > 0,
    );
    const shown = new Set(
      rows.filter((r) => r.type === 'move').map((r) => r.moveNumber),
    );
    this.moveList
      .filter((m) => !shown.has(m.moveNumber))
      .forEach((m) => {
        const index = rows.findIndex(
          (r) => r.type === 'move' && r.moveNumber > m.moveNumber,
        );
        const row: MselSectionRow = { type: 'move', moveNumber: m.moveNumber };
        if (index < 0) rows.push(row);
        else rows.splice(index, 0, row);
      });
    return rows;
  }

  get columnCount(): number {
    return (
      this.facilitatorDataFields.length +
      // the # and Automation columns
      2 +
      (this.msel.showMoveOnFacilitatorView ? 1 : 0) +
      (this.msel.showGroupOnFacilitatorView ? 1 : 0) +
      (this.msel.showTimeOnFacilitatorView ? 1 : 0) +
      (this.msel.showIntegrationTargetOnFacilitatorView ? 1 : 0)
    );
  }

  moveDescription(moveNumber: number): string {
    return (
      this.moveList.find((m) => +m.moveNumber === moveNumber)?.description ?? ''
    );
  }

  /** "completed", "current" or "upcoming", for the move row's Start Move or status. */
  moveStateOf(moveNumber: number): MoveState {
    return moveState(moveNumber, this.position);
  }

  /**
   * "Current · started 10:45", or "Current" before the start time is known: the status of the current move and of its
   * current group. The time is when the current group started, so a move's changes when a later group of it starts.
   */
  get currentMoveStatus(): string {
    return currentStatus(this.startedAt);
  }

  /** " · started 10:45", after the summary's "Now: Move 1 · Group 0". */
  get startedText(): string {
    return startedText(this.startedAt);
  }

  private get startedAt() {
    return (
      this.execution?.currentGroupStartedAt ?? this.msel.currentGroupStartedAt
    );
  }

  get currentGroupStatus(): string {
    return this.currentMoveStatus;
  }

  /**
   * When a move still to come is scheduled; nothing for the current move (its status says when it started), a
   * completed one, or one whose timed tasks have begun on their own.
   */
  moveTiming(moveNumber: number): string {
    if (moveState(moveNumber, this.position) !== 'upcoming') return '';
    if (this.moveAutoStart(moveNumber)) return '';
    const move = this.moveList.find((m) => +m.moveNumber === moveNumber);
    if (!move) return '';
    const at = new Date(
      new Date(this.msel.startTime).valueOf() + (move.deltaSeconds ?? 0) * 1000,
    );
    return `Scheduled ${formatOffset(move.deltaSeconds ?? 0)} · ${relativeTime(at, this.now())}`;
  }

  /** "completed", "current" or "upcoming", for the group row's status. */
  groupState(row: MselSectionRow): MoveState {
    return groupState(row.moveNumber, row.groupNumber, this.position);
  }

  /** The events of a move, or of one of its groups, whether or not the list shows them. */
  private eventIdsOf(moveNumber: number, groupNumber?: number): string[] {
    const byEvent = this.moveAndGroupNumbers as unknown as Record<
      string,
      number[] | undefined
    >;
    return this.mselScenarioEvents
      .filter((e) => {
        const nums = byEvent[e.id];
        return (
          !!nums &&
          +nums[0] === moveNumber &&
          (groupNumber === undefined || +nums[1] === groupNumber)
        );
      })
      .map((e) => e.id);
  }

  /** Whether a move, or one of its groups, has tasks its start would offer to run: enabled manual ones. */
  private hasTasks(moveNumber: number, groupNumber?: number): boolean {
    return (
      manualTasksOf(this.eventIdsOf(moveNumber, groupNumber), this.tasksByEvent)
        .length > 0
    );
  }

  /** Whether a start moves the MSEL's CITE evaluation, as a move's start does. */
  private get hasCite(): boolean {
    return !!this.msel.useCite && !!this.msel.citeEvaluationId;
  }

  /** Whether a start moves the MSEL's Gallery exhibit, as a move's or a group's start does. */
  private get hasGallery(): boolean {
    return !!this.msel.useGallery && !!this.msel.galleryExhibitId;
  }

  /**
   * Move 0 offers no Start: a push leaves the MSEL, CITE and Gallery at it. The MSEL's first move does when it has
   * another number, since the exercise begins with its start. A later move does when starting it does something: moves
   * CITE or Gallery, or has tasks to run in its group 0, which a move start starts.
   */
  canStartMove(moveNumber: number): boolean {
    if (+moveNumber === 0) return false;
    return (
      +moveNumber === this.firstMoveNumber ||
      this.hasCite ||
      this.hasGallery ||
      this.hasTasks(moveNumber, 0)
    );
  }

  private get firstMoveNumber(): number {
    return Math.min(...this.moveList.map((m) => +m.moveNumber));
  }

  /**
   * A group after the first offers Start when starting it moves Gallery or it has tasks to run; a group start leaves
   * CITE alone. Group 0 has none: Start Move starts it. A group waits for its move to be current, so a group start
   * can't skip the move's CITE change and group 0, unless the move's start would do nothing, and so offers none.
   */
  canStartGroup(row: MselSectionRow): boolean {
    return (
      +row.groupNumber !== 0 &&
      (this.moveStateOf(row.moveNumber) === 'current' ||
        !this.canStartMove(row.moveNumber)) &&
      (this.hasGallery || this.hasTasks(row.moveNumber, row.groupNumber))
    );
  }

  /**
   * A move or group that runs on its own: it has enabled At Event Time tasks, no enabled manual task, and a start
   * would move neither CITE (a move's start) nor Gallery, so it offers no Start.
   */
  private runsOnItsOwn(tasks: AutomationTask[], movesCite: boolean): boolean {
    const enabled = tasks.filter((t) => t.enabled);
    return (
      !(movesCite && this.hasCite) &&
      !this.hasGallery &&
      enabled.some(
        (t) => t.triggerCondition === AutomationTrigger.AtEventTime,
      ) &&
      !enabled.some((t) => t.triggerCondition === AutomationTrigger.Manual)
    );
  }

  private tasksOf(moveNumber: number, groupNumber?: number): AutomationTask[] {
    return this.eventIdsOf(moveNumber, groupNumber).flatMap(
      (id) => this.tasksByEvent.get(id) ?? [],
    );
  }

  /** Where a move that runs on its own stands once its first task has started; undefined otherwise. */
  moveAutoStart(moveNumber: number): AutoStart | undefined {
    const tasks = this.tasksOf(moveNumber);
    return this.runsOnItsOwn(tasks, true)
      ? autoStart(tasks, this.deploymentRuns)
      : undefined;
  }

  /** Where a group that runs on its own stands once its first task has started; undefined otherwise. */
  groupAutoStart(row: MselSectionRow): AutoStart | undefined {
    const tasks = this.tasksOf(row.moveNumber, row.groupNumber);
    return this.runsOnItsOwn(tasks, false)
      ? autoStart(tasks, this.deploymentRuns)
      : undefined;
  }

  /** "Auto Started at 02:00 PM", for a move or group whose timed tasks have begun. */
  autoStartedText(auto: AutoStart): string {
    return autoStartedText(auto.startedAt);
  }

  groupWaiting(row: MselSectionRow): number {
    return this.eventIdsOf(row.moveNumber, row.groupNumber)
      .flatMap((id) => this.tasksByEvent.get(id) ?? [])
      .filter(
        (t) =>
          this.deploymentRuns.latest(t.id)?.status === AutomationStatus.Pending,
      ).length;
  }

  /**
   * An event's number: its place in the MSEL, which the row shows and the labels in the Start dialog and the history
   * use, so a filter that hides rows does not renumber the ones it shows.
   */
  eventNumber(eventId: string): number {
    return this.eventNumbers.get(eventId) ?? 0;
  }

  /** Whether the task's newest run in the deployment has not ended: the start leaves it out, as a run by hand would. */
  private isGoing(task: AutomationTask): boolean {
    const latest = this.deploymentRuns.latest(task.id);
    return !!latest && !isFinal(latest.status);
  }

  eventLabel(eventId: string): string {
    return `Event ${this.eventNumber(eventId)}`;
  }

  startMove(moveNumber: number, event?: Event) {
    event?.stopPropagation();
    this.openAdvance(moveNumber, undefined);
  }

  startGroup(row: MselSectionRow, event?: Event) {
    event?.stopPropagation();
    this.openAdvance(row.moveNumber, row.groupNumber);
  }

  private openAdvance(moveNumber: number, groupNumber: number | undefined) {
    // a move start starts its group 0, so it offers that group's tasks; the later groups' wait for their own start
    const eventIds = this.eventIdsOf(moveNumber, groupNumber ?? 0);
    const tasks = manualTasksOf(eventIds, this.tasksByEvent).map((task) => {
      return {
        task,
        label: this.taskLabel(task),
        cannotRun: this.isGoing(task)
          ? 'it is already running'
          : !task.repeatable && this.deploymentRuns.hasSucceeded(task.id)
            ? 'it has succeeded, and runs only once'
            : undefined,
      };
    });
    this.dialog.open(MselAdvanceDialogComponent, {
      width: '560px',
      maxWidth: '90vw',
      data: {
        mselId: this.msel.id,
        moveNumber,
        groupNumber,
        hasCite: this.hasCite,
        hasGallery: this.hasGallery,
        tasks,
      } satisfies MselAdvanceDialogData,
    });
  }

  /**
   * Pauses the automation, or resumes it. Before resuming, warns of the tasks whose event time passed so long ago that
   * resuming records them as skipped; Cancel keeps it paused, so they can be run by hand first.
   */
  togglePause() {
    if (!this.isPaused) {
      this.setPaused(true);
      return;
    }
    const missed = tasksResumeWouldSkip(
      [...this.tasksByEvent.values()].flat(),
      new Map(this.mselScenarioEvents.map((e) => [e.id, e.deltaSeconds ?? 0])),
      // the MSEL's own, which its broadcasts keep current, as the API schedules by it
      this.msel.startTime ?? this.execution?.startTime,
      this.deploymentRuns,
      this.execution?.missedScheduleGraceSeconds ?? 0,
      new Date(),
    );
    if (missed.length === 0) {
      this.setPaused(false);
      return;
    }
    this.dialog
      .open(AutomationResumeDialogComponent, {
        width: '560px',
        maxWidth: '90vw',
        data: {
          tasks: missed.map(({ task, dueAt }) => ({
            label: this.taskLabel(task),
            dueAt,
          })),
          graceSeconds: this.execution?.missedScheduleGraceSeconds ?? 0,
        } satisfies AutomationResumeDialogData,
      })
      .afterClosed()
      .pipe(take(1))
      .subscribe((resume) => {
        if (resume === true) this.setPaused(false);
      });
  }

  /** "Event 4 › 1. Snapshot web-01": a task, by its event and its place among the event's tasks. */
  private taskLabel(task: AutomationTask): string {
    const index = (this.tasksByEvent.get(task.scenarioEventId) ?? []).indexOf(
      task,
    );
    return `${this.eventLabel(task.scenarioEventId)} › ${index + 1}. ${task.name}`;
  }

  private setPaused(paused: boolean) {
    this.pausing.set(true);
    this.errorMessage.set('');
    this.executionData
      .setPaused(this.msel.id, paused)
      .pipe(take(1))
      .subscribe({
        next: () => this.pausing.set(false),
        error: () => {
          this.pausing.set(false);
          this.errorMessage.set(
            'The automation could not be paused or resumed.',
          );
        },
      });
  }

  setOnlyEventsWithTasks(value: boolean) {
    this.onlyEventsWithTasks = value;
  }

  toggleEvent(eventId: string) {
    this.sections.toggleEvent(eventId);
  }

  /**
   * Whether a key was pressed on the row itself rather than on a control inside it, such as a checkbox or a field,
   * which keeps its own Enter and Space. Takes the key, so the page doesn't scroll on Space. The template answers null
   * rather than false otherwise, since Angular takes a key whose handler returns false.
   */
  rowKey(event: Event): boolean {
    if (event.target !== event.currentTarget) {
      return false;
    }
    event.preventDefault();
    return true;
  }

  /** A click on an event's row opens or closes its tasks, as its arrow does; an event without tasks does not open. */
  toggleEventRow(event: ScenarioEvent) {
    if (this.eventTasks(event).length > 0) this.toggleEvent(event.id);
  }

  /**
   * The events the list shows that open: those with tasks. The move and group rows always show, so only the events
   * open and close.
   */
  private get shownEventIds(): string[] {
    return this.displayRows
      .filter((r) => r.type === 'event' && this.eventTasks(r.event).length > 0)
      .map((r) => r.event.id);
  }

  /** Opens the task panel of every event the list shows that has tasks. */
  expandAll() {
    this.shownEventIds.forEach((id) => this.sections.eventIds.add(id));
  }

  collapseAll() {
    this.sections.eventIds.clear();
  }

  get isFullyExpanded(): boolean {
    return this.shownEventIds.every((id) => this.sections.eventIds.has(id));
  }

  get isFullyCollapsed(): boolean {
    return !this.shownEventIds.some((id) => this.sections.eventIds.has(id));
  }

  getDataValue(
    scenarioEvent: ScenarioEvent,
    dataFieldName: string,
  ): DataValuePlus {
    if (!scenarioEvent?.id) {
      return this.blankDataValue;
    }
    return this.scenarioEventDataService.getDataValueFromView(
      this,
      scenarioEvent,
      dataFieldName,
    );
  }

  getSortedOrganizationOptions(): string[] {
    return [
      ...this.organizationList.map((o) => o.shortName),
      ...(this.msel.teams ?? []).map((t) => t.shortName),
    ].sort((a, b) => (a < b ? -1 : 1));
  }

  getRowStyle(scenarioEvent: ScenarioEvent) {
    const meta = scenarioEvent?.rowMetadata?.split(',') ?? [];
    if (meta.length < 4) return {};
    const tint =
      this.userTheme() === Theme.DARK
        ? this.darkThemeTint
        : this.lightThemeTint;
    // a tint over the row's background, which its background-color keeps
    const color = `rgba(${meta[1]}, ${meta[2]}, ${meta[3]}, ${tint})`;
    return {
      'background-image': `linear-gradient(${color}, ${color})`,
    };
  }

  /**
   * Opens or closes the search row; closing it clears the search, as on the Assessor View, and turns "Only events with
   * tasks" off, so the events are never filtered by a control that cannot be seen.
   */
  setSearch(value: boolean) {
    if (!value) {
      this.applyFilter('');
      this.setOnlyEventsWithTasks(false);
    }
    this.showSearch = value;
  }

  applyFilter(filterValue: string) {
    this.filterString = filterValue;
    this.scenarioEventDataService.updateScenarioEventViewDisplayedEvents(this);
  }

  setRealTime(value: boolean) {
    this.showRealTime = value;
    this.uiDataService.setUseRealTime(value);
  }

  // The MSEL editor opens on the tab saved in the UI state, so save Data Fields first.
  openDataFields() {
    this.uiDataService.setMselTab('Data Fields');
    void this.router.navigate(['/build'], {
      queryParams: { msel: this.msel.id },
    });
  }
}
