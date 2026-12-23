// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Component, input, output } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { Observable, Subject, of } from 'rxjs';
import {
  AutomationPausedForm,
  AutomationRun,
  AutomationRunKind,
  AutomationRunSource,
  AutomationStatus,
  AutomationTask,
  AutomationTrigger,
  DataField,
  DataFieldType,
  EventType,
  Move,
  Msel,
  MselAdvanceResult,
  MselExecution,
  MselExecutionService,
  MselItemStatus,
  ScenarioEvent,
} from 'src/app/generated/blueprint.api';
import { AutomationRunStore } from 'src/app/data/automation-run/automation-run.store';
import { AutomationTaskStore } from 'src/app/data/automation-task/automation-task.store';
import { DataFieldStore } from 'src/app/data/data-field/data-field.store';
import { DataValueStore } from 'src/app/data/data-value/data-value.store';
import { MoveStore } from 'src/app/data/move/move.store';
import { MselExecutionDataService } from 'src/app/data/msel-execution/msel-execution-data.service';
import { MselStore } from 'src/app/data/msel/msel.store';
import { ScenarioEventStore } from 'src/app/data/scenario-event/scenario-event.store';
import { ApiStub } from 'src/app/test-utils/api-stub';
import { renderComponent } from 'src/app/test-utils/render-component';
import { DataValueComponent } from '../data-value/data-value.component';
import {
  MselAdvanceDialogComponent,
  MselAdvanceDialogData,
} from '../msel-advance-dialog/msel-advance-dialog.component';
import {
  AutomationResumeDialogComponent,
  AutomationResumeDialogData,
} from '../automation-resume-dialog/automation-resume-dialog.component';
import { DurationViewComponent } from '../shared/duration-view/duration-view.component';
import { FacilitatorViewComponent } from './facilitator-view.component';

@Component({ selector: 'app-duration-view', template: '' })
class DurationViewStub {
  readonly startTime = input<Date>(undefined);
  readonly durationSeconds = input<number>(undefined);
  readonly showRealTime = input<boolean>(undefined);
}
@Component({ selector: 'app-data-value', template: '{{ value() }}' })
class DataValueStub {
  readonly value = input<string>(undefined);
  readonly valueChange = output<string>();
  readonly dataField = input<DataField>(undefined);
  readonly canEdit = input<boolean>(undefined);
  readonly canApprove = input<boolean>(undefined);
  readonly isOwner = input<boolean>(undefined);
  readonly showValueOnly = input<boolean>(undefined);
  readonly organizationOptions = input<unknown[]>(undefined);
  readonly teamOptions = input<unknown[]>(undefined);
  readonly unitOptions = input<unknown[]>(undefined);
  readonly cardOptions = input<unknown[]>(undefined);
  readonly moveOptions = input<unknown[]>(undefined);
  readonly gallerySourceTypeOptions = input<unknown[]>(undefined);
  readonly galleryItemStatusOptions = input<string[]>(undefined);
  readonly userOptions = input<unknown[]>(undefined);
}

const MSEL: Msel = {
  id: 'msel-1',
  name: 'Exercise Alpha',
  status: MselItemStatus.Deployed,
  startTime: new Date('2026-01-01T10:00:00Z'),
  currentMoveNumber: 1,
  currentGroupNumber: 0,
  useGallery: true,
  galleryExhibitId: 'ex-1',
  showMoveOnFacilitatorView: true,
  showGroupOnFacilitatorView: true,
  showTimeOnFacilitatorView: true,
  showIntegrationTargetOnFacilitatorView: false,
};
// the API sends its numbers as strings
const n = (value: number) => `${value}` as unknown as number;
const MOVES: Move[] = [
  {
    id: 'm-0',
    mselId: 'msel-1',
    moveNumber: n(0),
    deltaSeconds: n(0),
    description: 'Setup',
  },
  {
    id: 'm-1',
    mselId: 'msel-1',
    moveNumber: n(1),
    deltaSeconds: n(900),
    description: 'Initial Access',
  },
  {
    id: 'm-2',
    mselId: 'msel-1',
    moveNumber: n(2),
    deltaSeconds: n(3600),
    description: 'Defacement',
  },
];
const EVENTS: ScenarioEvent[] = [
  {
    id: 'se-1',
    mselId: 'msel-1',
    scenarioEventType: EventType.Inject,
    deltaSeconds: 900,
    groupOrder: 1,
  },
  {
    id: 'se-2',
    mselId: 'msel-1',
    scenarioEventType: EventType.Inject,
    deltaSeconds: 900,
    groupOrder: 2,
  },
  {
    id: 'se-3',
    mselId: 'msel-1',
    scenarioEventType: EventType.Inject,
    deltaSeconds: 3600,
    groupOrder: 1,
  },
];
const TITLE: DataField = {
  id: 'df-title',
  mselId: 'msel-1',
  name: 'Title',
  dataType: DataFieldType.String,
  displayOrder: 1,
  onFacilitatorView: true,
};
// t-2's points come as a string, as the API sends them
const TASKS: AutomationTask[] = [
  {
    id: 't-1',
    mselId: 'msel-1',
    scenarioEventId: 'se-1',
    displayOrder: 0,
    name: 'Snapshot web-01',
    enabled: true,
    triggerCondition: AutomationTrigger.AtEventTime,
  },
  {
    id: 't-2',
    mselId: 'msel-1',
    scenarioEventId: 'se-3',
    displayOrder: 0,
    name: 'Notify Blue',
    enabled: true,
    triggerCondition: AutomationTrigger.Manual,
  },
  {
    id: 't-3',
    mselId: 'msel-1',
    scenarioEventId: 'se-3',
    displayOrder: 1,
    name: 'Deface',
    enabled: true,
    triggerCondition: AutomationTrigger.Manual,
  },
];
const RUNS: AutomationRun[] = [
  {
    id: 'r-1',
    mselId: 'msel-1',
    automationTaskId: 't-1',
    kind: AutomationRunKind.Exercise,
    mselRunId: 'dep-1',
    status: AutomationStatus.Failed,
    dateCreated: new Date('2026-01-01T10:15:00Z'),
    results: [],
  },
];
// the server's numbering, which differs from the client's on purpose: se-2 is in group 1
const EXECUTION: MselExecution = {
  mselId: 'msel-1',
  mselRunId: 'dep-1',
  currentMoveNumber: n(1),
  currentGroupNumber: n(0),
  automationPaused: false,
  positions: [
    { scenarioEventId: 'se-1', moveNumber: n(1), groupNumber: n(0) },
    { scenarioEventId: 'se-2', moveNumber: n(1), groupNumber: n(1) },
    { scenarioEventId: 'se-3', moveNumber: n(2), groupNumber: n(0) },
  ],
};

function seeded<S extends { set(entities: unknown[]): void }>(
  Store: new () => S,
  entities: unknown[],
  active?: string,
) {
  return {
    provide: Store,
    useFactory: () => {
      const store = new Store();
      store.set(structuredClone(entities));
      if (active)
        (store as unknown as { setActive(id: string): void }).setActive(active);
      return store;
    },
  };
}

async function renderView(
  options: {
    canFacilitate?: boolean;
    msel?: Partial<Msel>;
    fields?: DataField[];
    tasks?: AutomationTask[];
    events?: ScenarioEvent[];
    moves?: Move[];
    /** The MSEL becomes active only after the view renders, as the page's loadById answers after its tasks. */
    mselLater?: boolean;
    /** The answer to the view's first read of the execution; later reads answer at once. */
    firstExecution?: Observable<MselExecution>;
    /** Changes to the server's execution, as every read answers it. */
    execution?: Partial<MselExecution>;
    runs?: AutomationRun[];
    /**
     * The execution the store already holds when the view opens, as the MSEL editor's read at the MSEL's opening
     * leaves it; the test's own read after the render is then left out, so only the view's reads answer.
     */
    stale?: MselExecution;
  } = {},
) {
  const {
    canFacilitate = true,
    msel = {},
    fields = [TITLE],
    tasks = TASKS,
    events = EVENTS,
    moves = MOVES,
    mselLater = false,
    firstExecution,
    execution = {},
    runs = RUNS,
    stale,
  } = options;
  const executionApi = {
    getMselExecution: vi.fn(() =>
      of({ ...structuredClone(EXECUTION), ...execution }),
    ),
    setMselAutomationPaused: vi.fn<
      (id: string, form?: AutomationPausedForm) => Observable<MselExecution>
    >(() => of({ ...structuredClone(EXECUTION), automationPaused: true })),
    startMselMove: vi.fn(() =>
      of<MselAdvanceResult>({
        execution: { ...structuredClone(EXECUTION), ...execution },
        succeeded: true,
        messages: [],
      }),
    ),
    startMselGroup: vi.fn(() =>
      of<MselAdvanceResult>({
        execution: { ...structuredClone(EXECUTION), ...execution },
        succeeded: true,
        messages: [],
      }),
    ),
  } satisfies ApiStub<MselExecutionService>;
  if (firstExecution)
    executionApi.getMselExecution.mockReturnValueOnce(firstExecution);
  const open = vi.fn();
  const rendered = await renderComponent(FacilitatorViewComponent, {
    childStubs: [
      { replace: DurationViewComponent, with: DurationViewStub },
      { replace: DataValueComponent, with: DataValueStub },
    ],
    providers: [
      { provide: MselExecutionService, useValue: executionApi },
      {
        provide: MatDialog,
        useValue: { open } satisfies Pick<MatDialog, 'open'>,
      },
      {
        provide: MselStore,
        useFactory: () => {
          const store = new MselStore();
          store.set([{ ...structuredClone(MSEL), ...msel }]);
          if (!mselLater) store.setActive('msel-1');
          return store;
        },
      },
      seeded(MoveStore, moves),
      seeded(ScenarioEventStore, events),
      seeded(DataFieldStore, fields),
      seeded(DataValueStore, [
        {
          id: 'dv-1',
          scenarioEventId: 'se-1',
          dataFieldId: 'df-title',
          value: 'Phishing wave',
        },
        {
          id: 'dv-2',
          scenarioEventId: 'se-2',
          dataFieldId: 'df-title',
          value: 'Quiet hour',
        },
        {
          id: 'dv-3',
          scenarioEventId: 'se-3',
          dataFieldId: 'df-title',
          value: 'Portal defaced',
        },
      ]),
      seeded(AutomationTaskStore, tasks),
      seeded(AutomationRunStore, runs),
      ...(stale
        ? [
            {
              provide: MselExecutionDataService,
              useFactory: () => {
                const service = new MselExecutionDataService();
                service.updateStore(structuredClone(stale));
                return service;
              },
            },
          ]
        : []),
    ],
    inputs: { canFacilitate, loggedInUserId: 'user-me' },
  });
  // the server's positions arrive after the first render
  if (!stale) TestBed.inject(MselExecutionDataService).load('msel-1');
  rendered.fixture.detectChanges();
  return { ...rendered, executionApi, open };
}

const expandAll = () =>
  userEvent.setup().click(screen.getByRole('button', { name: 'Expand All' }));

/** Opens the search row and turns on "Only events with tasks". */
async function onlyEventsWithTasks() {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Search Events' }));
  await user.click(
    screen.getByRole('switch', { name: 'Only events with tasks' }),
  );
}

/** An exercise that no move has started yet. */
const NOT_STARTED = {
  msel: { currentMoveNumber: null, currentGroupNumber: null },
  execution: { currentMoveNumber: null, currentGroupNumber: null },
};

const rowOf = (text: string) =>
  screen.getByText(text).closest('tr') as HTMLElement;

describe('FacilitatorViewComponent', () => {
  beforeEach(() => localStorage.clear());

  /**
   * Verifies: the summary says where the exercise is and when that group started, how its tasks stand, and which move is next.
   * Interacts with: runCounts, nextMoveStatus, startedText, the execution store.
   * Data: the MSEL at move 1 group 0, started at 10:15; t-1's run failed; move 2 at +01:00:00.
   */
  it('summarizes the exercise', async () => {
    await renderView({
      msel: { currentGroupStartedAt: new Date('2026-01-01T10:15:00Z') },
    });

    expect(
      screen.getByText(/Now: Move 1 · Group 0 · started \S/),
    ).toBeInTheDocument();
    expect(screen.getByText('1 failed')).toBeInTheDocument();
    expect(screen.getByText(/Next: Move 2 at \+01:00:00/)).toBeInTheDocument();
  });

  /**
   * Verifies: the summary shows the exercise's score once a task offers points, earned as the newest runs went.
   * Interacts with: scoreTasks, the task and run stores.
   * Data: t-1 offers 10 and failed; t-2 offers 5, as the string "5", and has not run.
   */
  it('shows the exercise score', async () => {
    const tasks = structuredClone(TASKS);
    tasks[0].score = 10;
    tasks[1].score = '5' as unknown as number;
    await renderView({ tasks });

    expect(screen.getByText('Score 0/15')).toBeInTheDocument();
  });

  /**
   * Verifies: every move, group and event has a row, the move with no events too, in the group the server put it in;
   * a move or group offers Start until it starts, then says it is current, then completed. With "Only events with
   * tasks" on an event without tasks is hidden, its group's row is not, and closing the search row turns it off.
   * Interacts with: displayRows, the server positions, moveState/groupState, the search row and its toggle.
   * Data: the exercise at move 1 group 0; moves 0 (no events, completed), 1 and 2; se-2 has no tasks and is in move 1
   * group 1; the MSEL uses Gallery.
   */
  it('lists every move, group and event, and where each stands', async () => {
    await renderView();
    const user = userEvent.setup();

    expect(within(rowOf('Move 0')).getByText('Completed')).toBeInTheDocument();
    expect(within(rowOf('Move 1')).getByText('Current')).toBeInTheDocument();
    expect(
      within(rowOf('Move 2')).getByText(/^Scheduled \+01:00:00/),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Group 0')).toHaveLength(2);
    // move 1's group 0 is current, and its group 1 still to come
    expect(screen.getAllByText('Current')).toHaveLength(2);
    expect(
      screen
        .getAllByRole('button', { name: /^Start (Move|Group) \d+$/ })
        .map((b) => b.textContent?.trim()),
    ).toEqual(['Start Group 1', 'Start Move 2']);
    // # , Move, Group: the server's group 1
    expect(
      within(rowOf('Quiet hour')).getAllByRole('cell')[2],
    ).toHaveTextContent('1');

    await onlyEventsWithTasks();
    expect(screen.queryByText('Quiet hour')).not.toBeInTheDocument();
    expect(screen.getByText('Group 1')).toBeInTheDocument();
    expect(screen.getByText('Phishing wave')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear Search' }));
    expect(
      screen.queryByRole('switch', { name: 'Only events with tasks' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Quiet hour')).toBeInTheDocument();
  });

  /**
   * Verifies: before the exercise starts, a move offers Start only when starting it does something: moves CITE or
   * Gallery, or offers enabled manual tasks to run. A group waits for its move to start, and group 0 never has its own:
   * Start Move starts it. Move 0 never offers one either: a push leaves the exercise at it.
   * Interacts with: canStartMove, canStartGroup, msel.useCite/useGallery.
   * Data: no move started; move 0 has no events; move 1 group 0 has Phishing wave's task, which runs at event time,
   * and group 1 only Quiet hour, with none; move 2 has two manual tasks.
   */
  describe('offers Start only when there is something to do', () => {
    const startButtons = () =>
      screen
        .queryAllByRole('button', { name: /^Start (Move|Group) \d+$/ })
        .map((b) => b.textContent?.trim());

    it('without CITE or Gallery, only for the moves with manual tasks', async () => {
      await renderView({
        msel: { ...NOT_STARTED.msel, useGallery: false },
        execution: NOT_STARTED.execution,
      });

      expect(screen.getByText('Quiet hour')).toBeInTheDocument();
      expect(startButtons()).toEqual(['Start Move 2']);
    });

    it('with Gallery, for every move but move 0, and for no group before its move starts', async () => {
      await renderView({
        msel: { ...NOT_STARTED.msel, useGallery: true },
        execution: NOT_STARTED.execution,
      });

      expect(startButtons()).toEqual(['Start Move 1', 'Start Move 2']);
    });

    it('with CITE only, for every move but move 0 and for the groups with tasks', async () => {
      await renderView({
        msel: {
          ...NOT_STARTED.msel,
          useGallery: false,
          useCite: true,
          citeEvaluationId: 'ev-1',
        },
        execution: NOT_STARTED.execution,
      });

      expect(startButtons()).toEqual(['Start Move 1', 'Start Move 2']);
    });
  });

  /**
   * Verifies: a push leaves a MSEL whose first move is move 1 at move 0, before it, so move 1 still offers its Start,
   * even when it has nothing to move or run; a later move with nothing to start still offers none; and once move 1 is
   * started it reads Current.
   * Interacts with: canStartMove, firstMoveNumber, nextMove.
   * Data: moves 1 and 2, with no move 0; no CITE or Gallery, and no tasks.
   */
  it('offers Start on a first move numbered 1 after a push', async () => {
    const { fixture, executionApi } = await renderView({
      msel: {
        useGallery: false,
        currentMoveNumber: n(0),
        currentGroupNumber: n(0),
      },
      execution: { currentMoveNumber: n(0), currentGroupNumber: n(0) },
      moves: MOVES.slice(1),
      tasks: [],
      runs: [],
    });

    expect(screen.getByText(/Now: Move 0 · Group 0/)).toBeInTheDocument();
    expect(screen.getByText(/^Next: Move 1/)).toBeInTheDocument();
    expect(
      within(rowOf('Move 1')).getByRole('button', { name: 'Start Move 1' }),
    ).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: 'Start Move 2' }),
    ).not.toBeInTheDocument();

    // another facilitator starts it
    executionApi.getMselExecution.mockReturnValue(
      of({
        ...structuredClone(EXECUTION),
        currentMoveNumber: n(1),
        currentGroupNumber: n(0),
      }),
    );
    TestBed.inject(MselExecutionDataService).live('msel-1', {
      currentMoveNumber: 1,
      currentGroupNumber: 0,
    });
    fixture.detectChanges();
    expect(
      screen.queryByRole('button', { name: 'Start Move 1' }),
    ).not.toBeInTheDocument();
    expect(within(rowOf('Move 1')).getByText(/^Current/)).toBeInTheDocument();
  });

  /**
   * Verifies: every event starts closed; an event with tasks opens to its tasks by a click on its row or by Enter or
   * Space once it has the focus, but not by a key pressed inside it; Expand All and Collapse All open and close them
   * all; an event without tasks does not open.
   * Interacts with: toggleEventRow, expandAll/collapseAll, the automation panel.
   * Data: Phishing wave (se-1) with t-1, whose run failed; Quiet hour (se-2) with no tasks.
   */
  it('opens the events with tasks', async () => {
    await renderView();
    const user = userEvent.setup();
    const phishing = rowOf('Phishing wave');

    expect(phishing).toHaveAttribute('aria-expanded', 'false');
    expect(rowOf('Quiet hour')).not.toHaveAttribute('aria-expanded');
    expect(screen.queryByText('1. Snapshot web-01')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Collapse All' })).toBeDisabled();

    await user.click(phishing);
    expect(phishing).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('1. Snapshot web-01')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(screen.queryByText('1. Snapshot web-01')).not.toBeInTheDocument();
    await user.keyboard(' ');
    expect(phishing).toHaveAttribute('aria-expanded', 'true');
    // a key pressed inside the row, as on a button of its tasks, is that control's own
    const inside = new KeyboardEvent('keydown', {
      key: ' ',
      bubbles: true,
      cancelable: true,
    });
    within(phishing).getAllByRole('cell')[1].dispatchEvent(inside);
    expect(inside.defaultPrevented).toBe(false);
    expect(phishing).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{Enter}');

    await user.click(rowOf('Quiet hour'));
    // no panel opens under it: the next row is move 2's
    expect(rowOf('Quiet hour').nextElementSibling).toHaveClass(
      'move-header-row',
    );

    await expandAll();
    expect(screen.getByText('1. Snapshot web-01')).toBeInTheDocument();
    expect(screen.getByText('1. Notify Blue')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Expand All' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Collapse All' }));
    expect(screen.queryByText('1. Notify Blue')).not.toBeInTheDocument();
  });

  /**
   * Verifies: an event's highlight is a tint over the rows' background, and an event without one has none.
   * Interacts with: getRowStyle.
   * Data: Phishing wave highlighted red, Portal defaced not.
   */
  it('tints a highlighted event', async () => {
    await renderView({
      events: EVENTS.map((e) =>
        e.id === 'se-1' ? { ...e, rowMetadata: '0,255,0,0' } : e,
      ),
    });

    const phishing = rowOf('Phishing wave');
    expect(phishing.style.backgroundImage).toContain('rgba(255, 0, 0, 0.4)');
    expect(phishing.style.backgroundColor).toBe('');
    expect(rowOf('Portal defaced').style.backgroundImage).toBe('');
  });

  /**
   * Verifies: the columns are the ones the MSEL's Facilitator View flags and the Facilitate data fields choose, with the event's automation status.
   * Interacts with: msel.show*OnFacilitatorView, DataField.onFacilitatorView.
   * Data: Move, Group and Time on, Integration Target off; Title marked Facilitate.
   */
  it('shows the columns the MSEL chose', async () => {
    await renderView();

    const headers = within(screen.getAllByRole('rowgroup')[0])
      .getAllByRole('columnheader')
      .map((h) => h.textContent.trim());
    expect(headers).toEqual([
      '#',
      'Move',
      'Group',
      'Execution Time',
      'Automation',
      'Title',
    ]);
    const phishing = screen
      .getByText('Phishing wave')
      .closest('tr') as HTMLElement;
    expect(within(phishing).getByText('1 of 1 failed')).toBeInTheDocument();
  });

  /**
   * Verifies: without a Facilitate field the view still lists the events, and says how to add fields.
   * Interacts with: facilitatorDataFields.
   * Data: no data field marked Facilitate.
   */
  it('works without Facilitate fields', async () => {
    await renderView({ fields: [{ ...TITLE, onFacilitatorView: false }] });

    expect(
      screen.getByText(/No data field is marked "Facilitate"/),
    ).toBeInTheDocument();
    expect(screen.getByText('Move 1')).toBeInTheDocument();
  });

  /**
   * Verifies: Start Move offers the move's enabled manual tasks, labelled by event and order, with the integrations it moves.
   * Interacts with: startMove, manualTasksOf, MatDialog.open (stub).
   * Data: move 2, whose event se-3 has two manual tasks; the MSEL uses Gallery.
   */
  it('starts a move with its manual tasks', async () => {
    const { open } = await renderView();

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Start Move 2' }));

    const [component, config] = open.mock.calls[0] as [
      unknown,
      { data: MselAdvanceDialogData },
    ];
    expect(component).toBe(MselAdvanceDialogComponent);
    expect(config.data).toEqual(
      expect.objectContaining({
        mselId: 'msel-1',
        moveNumber: 2,
        hasGallery: true,
        hasCite: false,
      }),
    );
    expect(config.data.tasks.map((t) => t.label)).toEqual([
      'Event 3 › 1. Notify Blue',
      'Event 3 › 2. Deface',
    ]);
  });

  /** The record a Start Move or Start Group writes: a run with no task, which says whether CITE and Gallery moved. */
  const startRecord = (
    id: string,
    status: AutomationStatus,
    at: string,
    mselRunId = 'dep-1',
  ): AutomationRun => ({
    id,
    mselId: 'msel-1',
    automationTaskId: null,
    kind: AutomationRunKind.Exercise,
    source: AutomationRunSource.GroupStart,
    mselRunId,
    status,
    statusDetail:
      status === AutomationStatus.Failed
        ? 'The CITE evaluation could not be moved: CITE is down (status 503)'
        : 'The CITE evaluation is at move 1.',
    dateCreated: new Date(at),
    results: [],
  });

  /**
   * Verifies: when CITE or Gallery refused part of the start of the current move, the move and its group 0 say "Failed
   * start" where they would say Current, with what was refused on hover; the move offers Retry, which starts the move
   * again without its tasks. A later start that succeeded, or a failed one of another MSEL run, says Current.
   * Interacts with: latestStart, startFailed, retryStart, MselExecutionService.startMselMove (stub).
   * Data: the exercise at move 1 group 0; its start record failed.
   */
  describe('a start CITE or Gallery refused', () => {
    // the position began with the start: a start record is the position's when made since then
    const started = new Date('2026-01-01T10:15:00Z');

    it('says Failed start on the move and its group 0, and retries the move', async () => {
      const { executionApi } = await renderView({
        execution: { currentGroupStartedAt: started },
        runs: [
          ...RUNS,
          startRecord(
            'start-1',
            AutomationStatus.Failed,
            '2026-01-01T10:15:00Z',
          ),
        ],
      });
      const user = userEvent.setup();

      expect(screen.getAllByText('Failed start')).toHaveLength(2);
      expect(
        within(rowOf('Move 1')).getByText('Failed start'),
      ).toBeInTheDocument();
      expect(screen.queryByText(/^Current/)).not.toBeInTheDocument();
      const retry = screen.getByRole('button', { name: 'Retry Start Move 1' });
      expect(screen.getAllByRole('button', { name: /^Retry/ })).toEqual([
        retry,
      ]);

      await user.click(retry);
      expect(executionApi.startMselMove).toHaveBeenCalledWith('msel-1', 1, {
        runTaskIds: [],
      });
      expect(executionApi.startMselGroup).not.toHaveBeenCalled();
    });

    it('retries a group start in its group', async () => {
      const { executionApi } = await renderView({
        execution: { currentGroupNumber: n(1), currentGroupStartedAt: started },
        runs: [
          ...RUNS,
          startRecord(
            'start-1',
            AutomationStatus.Failed,
            '2026-01-01T10:20:00Z',
          ),
        ],
      });

      expect(
        within(rowOf('Group 1')).getByText('Failed start'),
      ).toBeInTheDocument();
      expect(within(rowOf('Move 1')).getByText(/^Current/)).toBeInTheDocument();
      await userEvent
        .setup()
        .click(
          screen.getByRole('button', { name: 'Retry Start Move 1 Group 1' }),
        );
      expect(executionApi.startMselGroup).toHaveBeenCalledWith('msel-1', 1, 1, {
        runTaskIds: [],
      });
    });

    it('says Current once a later start succeeded, and ignores another MSEL run', async () => {
      await renderView({
        execution: { currentGroupStartedAt: started },
        runs: [
          ...RUNS,
          startRecord(
            'start-1',
            AutomationStatus.Failed,
            '2026-01-01T10:15:00Z',
          ),
          startRecord(
            'start-2',
            AutomationStatus.Succeeded,
            '2026-01-01T10:16:00Z',
          ),
          startRecord(
            'old',
            AutomationStatus.Failed,
            '2026-01-01T10:30:00Z',
            'dep-0',
          ),
        ],
      });

      expect(screen.queryByText('Failed start')).not.toBeInTheDocument();
      expect(within(rowOf('Move 1')).getByText(/^Current/)).toBeInTheDocument();
    });

    it('offers no Retry to a read-only role', async () => {
      await renderView({
        canFacilitate: false,
        execution: { currentGroupStartedAt: started },
        runs: [
          ...RUNS,
          startRecord(
            'start-1',
            AutomationStatus.Failed,
            '2026-01-01T10:15:00Z',
          ),
        ],
      });

      expect(screen.getAllByText('Failed start')).toHaveLength(2);
      expect(
        screen.queryByRole('button', { name: /^Retry/ }),
      ).not.toBeInTheDocument();
    });

    /**
     * A start refused before the position began is not its start, as when the MSEL has since moved on by itself to a
     * group that runs on its own: that group says Current, with no Retry that would retry the wrong start.
     */
    it('leaves a start refused before the current group began to that group', async () => {
      await renderView({
        execution: {
          currentGroupNumber: n(1),
          currentGroupStartedAt: new Date('2026-01-01T10:20:00Z'),
        },
        runs: [
          ...RUNS,
          startRecord(
            'start-1',
            AutomationStatus.Failed,
            '2026-01-01T10:15:00Z',
          ),
        ],
      });

      expect(screen.queryByText('Failed start')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /^Retry/ }),
      ).not.toBeInTheDocument();
    });
  });

  /**
   * Verifies: a move or group with timed tasks and no manual one, whose start would move neither CITE nor Gallery, says
   * "Auto Started at …" once its first task starts, in place of its schedule, and Completed once they have all ended.
   * A move with manual tasks still offers Start.
   * Interacts with: moveAutoStart, groupAutoStart, autoStart, moveTiming.
   * Data: no move started, no CITE or Gallery; move 1 has only Phishing wave's At Event Time task t-1, move 2 two
   * manual tasks.
   */
  describe('after a push or Remove Integrations', () => {
    // the MSEL as Remove Integrations leaves it, and the execution the API then answers
    const REMOVED: Partial<Msel> = {
      status: MselItemStatus.Approved,
      currentMoveNumber: undefined,
      currentGroupNumber: undefined,
    };
    const UNDEPLOYED: Partial<MselExecution> = {
      status: MselItemStatus.Approved,
      mselRunId: null,
      currentMoveNumber: null,
      currentGroupNumber: null,
    };

    /**
     * Verifies: the view reads the execution when it opens, so the MSEL editor's tab, opened after Remove Integrations on another tab, does not count the removed deployment's runs.
     * Interacts with: the execution store as the editor left it, the view's own read when it opens.
     * Data: the store holds the deployed execution (MSEL run dep-1, whose t-1 run failed); the API answers it undeployed.
     */
    it('forgets the removed deployment when it opens', async () => {
      const { executionApi } = await renderView({
        msel: REMOVED,
        execution: UNDEPLOYED,
        stale: EXECUTION,
      });

      expect(executionApi.getMselExecution).toHaveBeenCalledWith('msel-1');
      expect(screen.getByText('0 failed')).toBeInTheDocument();
      expect(screen.queryByText('1 failed')).not.toBeInTheDocument();
    });

    /**
     * Verifies: opened on a MSEL that is not deployed, the view counts none of the runs of the execution the store kept
     * from when it was, even while its own read is unanswered.
     * Interacts with: the execution store as the editor left it, a read that never answers.
     * Data: the store holds the deployed execution (MSEL run dep-1, whose t-1 run failed); the MSEL is Approved.
     */
    it('counts no runs of a kept execution while its read is unanswered', async () => {
      await renderView({
        msel: REMOVED,
        stale: EXECUTION,
        firstExecution: new Subject<MselExecution>(),
      });

      expect(screen.getByText('0 failed')).toBeInTheDocument();
      expect(screen.queryByText('1 failed')).not.toBeInTheDocument();
    });

    /**
     * Verifies: Remove Integrations while the view is open drops the deployment's runs at once, before the execution is read again.
     * Interacts with: the MSEL's update (its status alone changing), MselExecutionDataService.live, a read that never answers.
     * Data: the deployed MSEL, whose t-1 run failed; the MSEL updated to Approved at the same move.
     */
    it('drops the runs as soon as the MSEL is no longer deployed', async () => {
      const { executionApi, fixture } = await renderView();
      expect(screen.getByText('1 failed')).toBeInTheDocument();
      executionApi.getMselExecution.mockReturnValue(
        new Subject<MselExecution>(),
      );

      TestBed.inject(MselStore).update('msel-1', {
        status: MselItemStatus.Approved,
      });
      fixture.detectChanges();

      expect(screen.getByText('0 failed')).toBeInTheDocument();
    });

    /**
     * Verifies: a push while the view is open counts the new deployment's runs, which the execution's new MSEL run names.
     * Interacts with: the MSEL's update (Approved to Deployed), the read it asks for.
     * Data: an undeployed MSEL; the new deployment's MSEL run dep-2, whose t-1 run failed.
     */
    it('counts the new deployment after a push', async () => {
      const { executionApi, fixture } = await renderView({
        msel: REMOVED,
        execution: UNDEPLOYED,
        runs: [{ ...structuredClone(RUNS[0]), mselRunId: 'dep-2' }],
      });
      expect(screen.getByText('0 failed')).toBeInTheDocument();
      executionApi.getMselExecution.mockReturnValue(
        of({ ...structuredClone(EXECUTION), mselRunId: 'dep-2' }),
      );

      TestBed.inject(MselStore).update('msel-1', {
        status: MselItemStatus.Deployed,
        currentMoveNumber: 1,
        currentGroupNumber: 0,
      });
      fixture.detectChanges();

      expect(screen.getByText('1 failed')).toBeInTheDocument();
    });
  });

  describe('a move that runs on its own', () => {
    const NO_INTEGRATIONS = {
      msel: { ...NOT_STARTED.msel, useGallery: false },
      execution: NOT_STARTED.execution,
    };
    const run = (status: AutomationStatus): AutomationRun => ({
      ...RUNS[0],
      status,
      startedAt: new Date('2026-01-01T10:15:00Z'),
    });
    const at = new Date('2026-01-01T10:15:00Z').toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    it('says nothing before its first task starts', async () => {
      await renderView({ ...NO_INTEGRATIONS, runs: [] });

      expect(
        within(rowOf('Move 1')).getByText(/^Scheduled/),
      ).toBeInTheDocument();
      expect(screen.queryByText(/^Auto Started/)).not.toBeInTheDocument();
    });

    it('says when its first task started', async () => {
      await renderView({
        ...NO_INTEGRATIONS,
        runs: [run(AutomationStatus.Running)],
      });

      expect(
        within(rowOf('Move 1')).getByText(`Auto Started at ${at}`),
      ).toBeInTheDocument();
      expect(
        within(rowOf('Move 1')).queryByText(/^Scheduled/),
      ).not.toBeInTheDocument();
      // move 1's group 0 holds the task; its group 1 has none
      expect(screen.getAllByText(`Auto Started at ${at}`)).toHaveLength(2);
      expect(
        screen.getByRole('button', { name: 'Start Move 2' }),
      ).toBeInTheDocument();
    });

    it('says Completed once its tasks have ended', async () => {
      await renderView({
        ...NO_INTEGRATIONS,
        runs: [run(AutomationStatus.Succeeded)],
      });

      expect(
        within(rowOf('Move 1')).getByText('Completed'),
      ).toBeInTheDocument();
      expect(screen.queryByText(/^Auto Started/)).not.toBeInTheDocument();
    });

    it('is a move to start once the MSEL moves Gallery', async () => {
      await renderView({
        ...NOT_STARTED,
        msel: { ...NOT_STARTED.msel, useGallery: true },
        runs: [run(AutomationStatus.Running)],
      });

      expect(screen.queryByText(/^Auto Started/)).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Start Move 1' }),
      ).toBeInTheDocument();
    });
  });

  /**
   * Verifies: a group whose move's start would do nothing, and so offers no Start Move, can be started before its
   * move is current: otherwise nothing could start it.
   * Interacts with: canStartGroup, canStartMove.
   * Data: no move started, no CITE or Gallery; move 1's group 0 has only t-1, at event time; its group 1 gains the
   * manual task Collect logs.
   */
  it('lets a group start when its move has nothing to start', async () => {
    await renderView({
      msel: { ...NOT_STARTED.msel, useGallery: false },
      execution: NOT_STARTED.execution,
      tasks: [
        ...TASKS,
        {
          id: 't-5',
          mselId: 'msel-1',
          scenarioEventId: 'se-2',
          displayOrder: 1,
          name: 'Collect logs',
          enabled: true,
          triggerCondition: AutomationTrigger.Manual,
        },
      ],
    });

    expect(
      screen
        .queryAllByRole('button', { name: /^Start (Move|Group) \d+$/ })
        .map((b) => b.textContent?.trim()),
    ).toEqual(['Start Group 1', 'Start Move 2']);
  });

  describe("offers each start its own group's manual tasks", () => {
    const manual = (id: string, scenarioEventId: string, name: string) => ({
      id,
      mselId: 'msel-1',
      scenarioEventId,
      displayOrder: 1,
      name,
      enabled: true,
      triggerCondition: AutomationTrigger.Manual,
    });
    // move 1's group 0 (Phishing wave) gains the manual task Brief, and its group 1 (Quiet hour) Collect logs
    const TASKS_BY_GROUP = [
      ...TASKS,
      manual('t-4', 'se-1', 'Brief'),
      manual('t-5', 'se-2', 'Collect logs'),
    ];
    const offered = (open: { mock: { calls: unknown[][] } }) =>
      (open.mock.calls[0] as [unknown, { data: MselAdvanceDialogData }])[1]
        .data;

    /**
     * Verifies: Start Move starts the move's group 0, so it offers only that group's manual tasks; a later group's wait
     * for its own Start Group.
     * Interacts with: openAdvance, the advance dialog data.
     * Data: no move started; TASKS_BY_GROUP.
     */
    it("Start Move, group 0's", async () => {
      const { open } = await renderView({
        ...NOT_STARTED,
        tasks: TASKS_BY_GROUP,
      });
      const user = userEvent.setup();

      await user.click(screen.getByRole('button', { name: 'Start Move 1' }));
      expect(offered(open).groupNumber).toBeUndefined();
      expect(offered(open).tasks.map((t) => t.label)).toEqual([
        'Event 1 › 2. Brief',
      ]);
    });

    /**
     * Verifies: Start Group, once its move is current, offers the group's own manual tasks.
     * Interacts with: openAdvance, the advance dialog data.
     * Data: the exercise at move 1 group 0; TASKS_BY_GROUP.
     */
    it("Start Group, the group's", async () => {
      const { open } = await renderView({ tasks: TASKS_BY_GROUP });
      const user = userEvent.setup();

      await user.click(screen.getByRole('button', { name: 'Start Group 1' }));
      expect(offered(open).groupNumber).toBe(1);
      expect(offered(open).tasks.map((t) => t.label)).toEqual([
        'Event 2 › 1. Collect logs',
      ]);
    });
  });

  /**
   * Verifies: Start Move marks a task whose run is still going, which the start would leave out, rather than offering to run it.
   * Interacts with: openAdvance, the advance dialog data.
   * Data: move 2's Notify Blue (t-2) has a run that is still pending.
   */
  it('marks a task that is already running when starting a move', async () => {
    const { open } = await renderView();
    TestBed.inject(AutomationRunStore).add({
      id: 'r-2',
      mselId: 'msel-1',
      automationTaskId: 't-2',
      kind: AutomationRunKind.Exercise,
      mselRunId: 'dep-1',
      status: AutomationStatus.Pending,
      dateCreated: new Date('2026-01-01T11:00:00Z'),
      results: [],
    });

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Start Move 2' }));

    const [, config] = open.mock.calls[0] as [
      unknown,
      { data: MselAdvanceDialogData },
    ];
    expect(config.data.tasks.map((t) => t.cannotRun)).toEqual([
      'it is already running',
      undefined,
    ]);
  });

  /**
   * Verifies: Pause Automation pauses it, and the view says so and offers Resume.
   * Interacts with: MselExecutionService.setMselAutomationPaused (stub).
   * Data: unpaused, then paused.
   */
  it('pauses the automation', async () => {
    const { executionApi, fixture } = await renderView();

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Pause Automation' }));
    fixture.detectChanges();

    expect(executionApi.setMselAutomationPaused).toHaveBeenCalledWith(
      'msel-1',
      { paused: true },
    );
    expect(screen.getByText('Automation is paused')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Resume Automation' }),
    ).toBeInTheDocument();
  });

  describe('resuming', () => {
    const PAUSED = { automationPaused: true, missedScheduleGraceSeconds: 300 };
    // t-1 is due at its event time, 10:15, long past
    const resumeData = (open: ReturnType<typeof vi.fn>) =>
      (open.mock.calls[0] as [unknown, { data: AutomationResumeDialogData }])[1]
        .data;

    /**
     * Verifies: Resume warns of a task whose time passed longer ago than the API's limit, which resuming would record as skipped; Cancel keeps the automation paused.
     * Interacts with: tasksResumeWouldSkip, MatDialog.open (stub closing with nothing, as Cancel does), setMselAutomationPaused (stub).
     * Data: paused; t-1 due at 10:15 with no run; a 300 s limit.
     */
    /**
     * Verifies: the warning goes by the MSEL's start time, which its broadcasts keep current, not the execution's, which
     * a change of the start time alone does not read again.
     * Interacts with: tasksResumeWouldSkip, MatDialog.open (stub).
     * Data: paused; the execution read when the MSEL started an hour from now; the MSEL since moved to start at 10:00.
     */
    it('warns by the MSEL start time it has now', async () => {
      const { open } = await renderView({
        execution: { ...PAUSED, startTime: new Date('2999-01-01T10:00:00Z') },
        runs: [],
      });
      open.mockReturnValue({ afterClosed: () => of(undefined) });

      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'Resume Automation' }));

      expect(open).toHaveBeenCalledWith(
        AutomationResumeDialogComponent,
        expect.anything(),
      );
    });

    it('warns of the tasks it would skip, and Cancel keeps it paused', async () => {
      const { executionApi, open } = await renderView({
        execution: PAUSED,
        runs: [],
      });
      open.mockReturnValue({ afterClosed: () => of(undefined) });

      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'Resume Automation' }));

      expect(open).toHaveBeenCalledWith(
        AutomationResumeDialogComponent,
        expect.anything(),
      );
      expect(resumeData(open)).toEqual({
        tasks: [
          {
            label: 'Event 1 › 1. Snapshot web-01',
            dueAt: new Date('2026-01-01T10:15:00Z'),
          },
        ],
        graceSeconds: 300,
      });
      expect(executionApi.setMselAutomationPaused).not.toHaveBeenCalled();
    });

    /**
     * Verifies: confirming the warning resumes the automation.
     * Interacts with: MatDialog.open (stub closing with true), setMselAutomationPaused (stub).
     * Data: paused; t-1 past its time with no run.
     */
    it('resumes once the warning is confirmed', async () => {
      const { executionApi, open } = await renderView({
        execution: PAUSED,
        runs: [],
      });
      open.mockReturnValue({ afterClosed: () => of(true) });

      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'Resume Automation' }));

      expect(executionApi.setMselAutomationPaused).toHaveBeenCalledWith(
        'msel-1',
        { paused: false },
      );
    });

    /**
     * Verifies: with nothing to skip, Resume resumes at once: a task run by hand since its time has had its run, a scheduled one has been dealt with, and one within the limit still runs.
     * Interacts with: tasksResumeWouldSkip, MatDialog.open (stub), setMselAutomationPaused (stub).
     * Data: t-1 run by hand at 10:20, after its time; or scheduled; or a limit longer than the time since 10:15.
     */
    it.each([
      {
        label: 'a task run by hand since its time',
        runs: [
          {
            ...structuredClone(RUNS[0]),
            source: AutomationRunSource.Manual,
            dueAt: new Date('2026-01-01T10:20:00Z'),
          },
        ],
        grace: 300,
      },
      {
        label: 'a task that was scheduled',
        runs: [
          {
            ...structuredClone(RUNS[0]),
            source: AutomationRunSource.Schedule,
            dueAt: new Date('2026-01-01T10:15:00Z'),
          },
        ],
        grace: 300,
      },
      { label: 'a task within the limit', runs: [], grace: 2_000_000_000 },
    ])('resumes at once past $label', async ({ runs, grace }) => {
      const { executionApi, open } = await renderView({
        execution: { ...PAUSED, missedScheduleGraceSeconds: grace },
        runs,
      });

      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'Resume Automation' }));

      expect(open).not.toHaveBeenCalled();
      expect(executionApi.setMselAutomationPaused).toHaveBeenCalledWith(
        'msel-1',
        { paused: false },
      );
    });

    /**
     * Verifies: a task run by hand before its time does not count as its run, so it is still warned of.
     * Interacts with: tasksResumeWouldSkip.
     * Data: t-1 run by hand at 10:10, before its 10:15 time.
     */
    it('still warns of a task run by hand only before its time', async () => {
      const { open } = await renderView({
        execution: PAUSED,
        runs: [
          {
            ...structuredClone(RUNS[0]),
            source: AutomationRunSource.Manual,
            dueAt: new Date('2026-01-01T10:10:00Z'),
          },
        ],
      });
      open.mockReturnValue({ afterClosed: () => of(undefined) });

      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'Resume Automation' }));

      expect(resumeData(open).tasks.map((t) => t.label)).toEqual([
        'Event 1 › 1. Snapshot web-01',
      ]);
    });
  });

  /**
   * Verifies: an Editor or Approver follows the exercise but has no Start or Pause, and nor does anyone on a MSEL that is not deployed.
   * Interacts with: canFacilitate, canAct.
   * Data: canFacilitate false; then a facilitator on an approved MSEL.
   */
  it.each([
    {
      label: 'read-only',
      options: { canFacilitate: false },
      note: /You can follow the exercise here/,
    },
    {
      label: 'not deployed',
      options: { msel: { status: MselItemStatus.Approved } },
      note: /This MSEL is not deployed/,
    },
  ])('offers no actions when $label', async ({ options, note }) => {
    await renderView(options);

    expect(screen.getByText(note)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Start / }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Pause Automation' }),
    ).not.toBeInTheDocument();
  });

  /**
   * Verifies: another facilitator's pause and start, which reach this view as the MSEL's update, win over the execution read before them.
   * Interacts with: the MSEL store's update (as SignalR's MselUpdated makes it), isPaused, currentMove.
   * Data: unpaused at move 1; the MSEL then paused at move 2.
   */
  it('follows another facilitator through the MSEL', async () => {
    const { executionApi, fixture } = await renderView();
    // the read the update asks for answers the server's state after it
    executionApi.getMselExecution.mockReturnValue(
      of({
        ...structuredClone(EXECUTION),
        automationPaused: true,
        currentMoveNumber: n(2),
      }),
    );

    TestBed.inject(MselStore).update('msel-1', {
      automationPaused: true,
      currentMoveNumber: 2,
      currentGroupNumber: 0,
    });
    fixture.detectChanges();

    expect(screen.getByText('Automation is paused')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Resume Automation' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Now: Move 2 · Group 0/)).toBeInTheDocument();
  });

  /**
   * Verifies: a read of the execution that was asked for before another facilitator's start, and answers after it, does not put the earlier move back.
   * Interacts with: MselExecutionDataService.load (one read in flight), the MSEL's update, the read that update asks for.
   * Data: an older read answering move 1 late; the MSEL updated to move 2, whose read answers move 2.
   */
  it('keeps a live start over an older read of the execution', async () => {
    const { executionApi, fixture } = await renderView();
    const older = new Subject<MselExecution>();
    executionApi.getMselExecution
      .mockReturnValueOnce(older)
      .mockReturnValue(
        of({ ...structuredClone(EXECUTION), currentMoveNumber: n(2) }),
      );

    TestBed.inject(MselExecutionDataService).load('msel-1');
    TestBed.inject(MselStore).update('msel-1', {
      currentMoveNumber: 2,
      currentGroupNumber: 0,
    });
    older.next(structuredClone(EXECUTION));
    fixture.detectChanges();

    expect(screen.getByText(/Now: Move 2 · Group 0/)).toBeInTheDocument();
  });

  /**
   * Verifies: another facilitator's start, arriving while the view's first read of the execution is unanswered, is not undone by that read's late answer.
   * Interacts with: the first MselExecutionDataService.load (pending), the MSEL's update, the read that update asks for.
   * Data: the first read answers move 1 late; the MSEL updated to move 2 and paused, whose read answers that.
   */
  it('keeps a live start over the first read of the execution', async () => {
    const first = new Subject<MselExecution>();
    const { executionApi, fixture } = await renderView({
      firstExecution: first,
    });
    executionApi.getMselExecution.mockReturnValue(
      of({
        ...structuredClone(EXECUTION),
        automationPaused: true,
        currentMoveNumber: n(2),
      }),
    );

    TestBed.inject(MselStore).update('msel-1', {
      automationPaused: true,
      currentMoveNumber: 2,
      currentGroupNumber: 0,
    });
    first.next(structuredClone(EXECUTION));
    fixture.detectChanges();

    expect(screen.getByText(/Now: Move 2 · Group 0/)).toBeInTheDocument();
    expect(screen.getByText('Automation is paused')).toBeInTheDocument();
  });

  /**
   * Verifies: tasks read before the MSEL arrived are shown once it does, rather than left out for belonging to no MSEL yet.
   * Interacts with: the task store's first emission before the active MSEL, the MSEL subscription.
   * Data: the tasks seeded; the MSEL made active after the view renders.
   */
  it('shows the tasks that arrived before the MSEL', async () => {
    const { fixture } = await renderView({ mselLater: true });

    TestBed.inject(MselStore).setActive('msel-1');
    fixture.detectChanges();
    await expandAll();

    expect(
      within(
        screen.getByText('Phishing wave').closest('tr') as HTMLElement,
      ).getByText('1 of 1 failed'),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: a row's number is the event's place in the MSEL, as the labels in the Start dialog are, so hiding rows
   * does not renumber the others.
   * Interacts with: eventNumber, the Only events with tasks toggle (on).
   * Data: se-2 hidden for having no tasks; se-3 is the MSEL's third event.
   */
  it('numbers each row by its place in the MSEL', async () => {
    await renderView();
    await onlyEventsWithTasks();

    expect(
      within(rowOf('Portal defaced')).getAllByRole('cell')[0],
    ).toHaveTextContent('3');
  });
});
