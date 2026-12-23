// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Component, input } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { By } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSortModule } from '@angular/material/sort';
import { MatTooltipModule } from '@angular/material/tooltip';
import { screen, within } from '@testing-library/angular';
import { of, Subject } from 'rxjs';
import { SignalRService } from 'src/app/services/signalr.service';
import { AngularEditorModule } from '@kolkov/angular-editor';
import {
  Card,
  CompetencyFramework,
  CompetencyFrameworkService,
  DataField,
  DataFieldType,
  DataValue,
  EventType,
  Move,
  Msel,
  MselCompetency,
  MselCompetencyService,
  MselItemStatus,
  ScenarioEvent,
  Team,
  User,
} from 'src/app/generated/blueprint.api';
import { MselStore } from 'src/app/data/msel/msel.store';
import { MselViewComponent } from './msel-view.component';
import { IsDateTimeValuePipe } from 'src/app/utilities/date-time-value';
import { ApiStub } from 'src/app/test-utils/api-stub';
import { activatedRouteStub } from 'src/app/test-utils/activated-route';
import { renderComponent } from 'src/app/test-utils/render-component';
import {
  mselLoadApiProviders,
  mselLoadApiStubs,
} from 'src/app/test-utils/msel-load-api-stubs';

@Component({ selector: 'app-duration-view', template: '', standalone: false })
class DurationViewStub {
  readonly startTime = input<Date>(undefined);
  readonly durationSeconds = input<number>(undefined);
  readonly showRealTime = input<boolean>(undefined);
}

const MSEL: Msel = {
  id: 'msel-1',
  name: 'Exercise Alpha',
  teams: [],
  units: [],
  userMselRoles: [],
};
const FIELDS: DataField[] = [
  {
    id: 'df-title',
    mselId: 'msel-1',
    name: 'Title',
    dataType: DataFieldType.String,
    displayOrder: 1,
    onExerciseView: true,
  },
  {
    id: 'df-notes',
    mselId: 'msel-1',
    name: 'Planner Notes',
    dataType: DataFieldType.String,
    displayOrder: 2,
    onExerciseView: false,
  },
  {
    id: 'df-when',
    mselId: 'msel-1',
    name: 'When',
    dataType: DataFieldType.DateTime,
    displayOrder: 3,
    onExerciseView: true,
  },
];
const EVENTS: ScenarioEvent[] = [
  {
    id: 'se-1',
    mselId: 'msel-1',
    scenarioEventType: EventType.Inject,
    deltaSeconds: 0,
    groupOrder: 1,
    isHidden: false,
  },
];
const VALUES: DataValue[] = [
  {
    id: 'dv-1',
    scenarioEventId: 'se-1',
    dataFieldId: 'df-title',
    value: 'Phishing wave',
  },
  {
    id: 'dv-2',
    scenarioEventId: 'se-1',
    dataFieldId: 'df-notes',
    value: 'Planner only',
  },
  // left behind when When was changed to DateTime
  {
    id: 'dv-3',
    scenarioEventId: 'se-1',
    dataFieldId: 'df-when',
    value: 'Team 2',
  },
];

/** The hub, as the view uses it: only its own page joins the Exercise View group and hears its signal. */
function signalRStub() {
  return {
    exerciseViewChanged$: new Subject<string>(),
    startConnection: vi.fn(() => Promise.resolve()),
    joinExerciseView: vi.fn(),
    leaveExerciseView: vi.fn(),
  } satisfies Pick<
    SignalRService,
    | 'exerciseViewChanged$'
    | 'startConnection'
    | 'joinExerciseView'
    | 'leaveExerciseView'
  >;
}

async function renderMselView() {
  const apis = mselLoadApiStubs({
    msel: MSEL,
    dataFields: FIELDS,
    dataValues: VALUES,
    scenarioEvents: EVENTS,
  });
  const competencyApi = {
    getMselCompetencies: vi.fn(() => of<MselCompetency[]>([])),
  } satisfies ApiStub<MselCompetencyService>;
  const frameworkApi = {
    getCompetencyFrameworks: vi.fn(() => of<CompetencyFramework[]>([])),
  } satisfies ApiStub<CompetencyFrameworkService>;
  // Embedded in the MSEL page, the view reads the MSEL from ?msel.
  const { route } = activatedRouteStub({ msel: 'msel-1' });
  const signalR = signalRStub();
  const rendered = await renderComponent(MselViewComponent, {
    imports: [
      AngularEditorModule,
      MatButtonModule,
      MatCheckboxModule,
      MatFormFieldModule,
      MatIconModule,
      MatInputModule,
      MatSortModule,
      MatTooltipModule,
    ],
    declarations: [MselViewComponent, DurationViewStub, IsDateTimeValuePipe],
    providers: [
      ...mselLoadApiProviders(apis),
      { provide: MselCompetencyService, useValue: competencyApi },
      { provide: CompetencyFrameworkService, useValue: frameworkApi },
      { provide: SignalRService, useValue: signalR },
      { provide: ActivatedRoute, useValue: route },
      // The MSEL page has already loaded and activated the MSEL.
      {
        provide: MselStore,
        useFactory: () => {
          const store = new MselStore();
          store.set([structuredClone(MSEL)]);
          store.setActive('msel-1');
          return store;
        },
      },
      // The component posts an xAPI statement over HttpClient when opened on its own route.
      provideHttpClient(),
      provideHttpClientTesting(),
    ],
    inputs: { tabHeight: 48 },
  });
  return { ...rendered, apis, competencyApi, signalR };
}

describe('MselViewComponent', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  /**
   * Verifies: the component mounts with the default test providers and loads the MSEL's fields, values, events and
   * competencies. Embedded in the MSEL page, which follows the MSEL live, it doesn't join its own page's group.
   * Interacts with: the MSEL endpoints (stubs), MselCompetencyService.getMselCompetencies (stub), real data services and stores.
   * Data: ?msel=msel-1.
   */
  it('renders with the default test providers', async () => {
    const { fixture, apis, competencyApi, signalR } = await renderMselView();

    expect(signalR.startConnection).not.toHaveBeenCalled();
    expect(signalR.joinExerciseView).not.toHaveBeenCalled();

    expect(fixture.componentInstance).toBeInstanceOf(MselViewComponent);
    expect(apis.dataField.getDataFieldsByMsel).toHaveBeenCalledWith('msel-1');
    expect(apis.scenarioEvent.getScenarioEventsByMsel).toHaveBeenCalledWith(
      'msel-1',
    );
    expect(competencyApi.getMselCompetencies).toHaveBeenCalledWith('msel-1');
  });

  /**
   * Verifies: the exercise view shows only the fields marked for it.
   * Interacts with: MselViewComponent.getSortedDataFields, real ScenarioEventDataService view helpers.
   * Data: Title is on the exercise view, Planner Notes is not.
   */
  it('shows only the exercise-view fields', async () => {
    await renderMselView();
    const table = within(screen.getByRole('table'));

    expect(table.getByText('Phishing wave')).toBeInTheDocument();
    expect(table.queryByText('Planner only')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a DateTime value that is not a date is shown as its text, marked as not a date, rather than as an empty cell.
   * Interacts with: the DateTime cell of the MSEL view, IsDateTimeValuePipe, ScenarioEventDataService.getDisplayValueFromView.
   * Data: When (DateTime, on the exercise view) = "Team 2".
   */
  it('shows a DateTime value that is not a date as its text', async () => {
    await renderMselView();
    const table = within(screen.getByRole('table'));

    expect(table.getByText('Team 2')).toHaveAttribute(
      'title',
      'Not a date and time',
    );
  });

  describe('on its own route', () => {
    const PLANNER: User = { id: 'user-1', name: 'Pat Planner' };
    const TEAM: Team = {
      id: 'team-1',
      mselId: 'msel-1',
      name: 'Blue Team',
      shortName: 'BLUE',
      users: [PLANNER],
    };
    const STANDALONE_MSEL: Msel = {
      ...MSEL,
      showMoveOnExerciseView: true,
      teams: [TEAM],
    };
    const STANDALONE_FIELDS: DataField[] = [
      ...FIELDS,
      {
        id: 'df-card',
        mselId: 'msel-1',
        name: 'Gallery Card',
        dataType: DataFieldType.Card,
        displayOrder: 4,
        onExerciseView: true,
      },
      {
        id: 'df-owner',
        mselId: 'msel-1',
        name: 'Owner',
        dataType: DataFieldType.User,
        displayOrder: 5,
        onExerciseView: true,
      },
    ];
    const STANDALONE_VALUES: DataValue[] = [
      ...VALUES,
      {
        id: 'dv-4',
        scenarioEventId: 'se-1',
        dataFieldId: 'df-card',
        value: 'card-1',
      },
      {
        id: 'dv-5',
        scenarioEventId: 'se-1',
        dataFieldId: 'df-owner',
        value: 'user-1',
      },
    ];
    const CARDS: Card[] = [
      { id: 'card-1', mselId: 'msel-1', name: 'Breaking News' },
    ];
    const MOVES: Move[] = [
      { id: 'move-1', mselId: 'msel-1', moveNumber: 1, deltaSeconds: 0 },
    ];

    async function renderStandalone(
      msel: Msel = STANDALONE_MSEL,
      scenarioEvents: ScenarioEvent[] = EVENTS,
      moves: Move[] = MOVES,
      dataValues: DataValue[] = STANDALONE_VALUES,
    ) {
      const apis = mselLoadApiStubs({
        msel,
        dataFields: STANDALONE_FIELDS,
        dataValues,
        scenarioEvents,
        cards: CARDS,
        moves,
      });
      // msel/:mselid/view has the MSEL in the path and no ?msel
      const { route } = activatedRouteStub({}, { mselid: 'msel-1' });
      const signalR = signalRStub();
      const { fixture } = await renderComponent(MselViewComponent, {
        imports: [
          AngularEditorModule,
          MatButtonModule,
          MatCheckboxModule,
          MatFormFieldModule,
          MatIconModule,
          MatInputModule,
          MatSortModule,
          MatTooltipModule,
        ],
        declarations: [
          MselViewComponent,
          DurationViewStub,
          IsDateTimeValuePipe,
        ],
        providers: [
          ...mselLoadApiProviders(apis),
          {
            provide: MselCompetencyService,
            useValue: {
              getMselCompetencies: vi.fn(() => of<MselCompetency[]>([])),
            } satisfies ApiStub<MselCompetencyService>,
          },
          {
            provide: CompetencyFrameworkService,
            useValue: {
              getCompetencyFrameworks: vi.fn(() =>
                of<CompetencyFramework[]>([]),
              ),
            } satisfies ApiStub<CompetencyFrameworkService>,
          },
          { provide: SignalRService, useValue: signalR },
          { provide: ActivatedRoute, useValue: route },
          provideHttpClient(),
          provideHttpClientTesting(),
        ],
        inputs: { tabHeight: 48 },
      });
      return { ...apis, fixture, signalR };
    }

    /**
     * Verifies: opened on msel/:mselid/view, the view loads the MSEL itself and keeps it active, so the columns set on the MSEL show.
     * Interacts with: the MSEL, move and card endpoints (stubs), real MselDataService and MselStore.
     * Data: route param mselid=msel-1, no ?msel; the MSEL shows Move on the exercise view.
     */
    it('loads and keeps the MSEL from the path', async () => {
      const apis = await renderStandalone();

      expect(apis.msel.getMsel).toHaveBeenCalledWith('msel-1');
      expect(apis.move.getMovesByMsel).toHaveBeenCalledWith('msel-1');
      expect(apis.card.getCardsByMsel).toHaveBeenCalledWith('msel-1');
      expect(
        screen.getByRole('columnheader', { name: /Move/ }),
      ).toBeInTheDocument();
    });

    /**
     * Verifies: on its own route the view follows the MSEL live: it joins the MSEL's Exercise View group, reads what it
     * shows again once a burst of change signals for its MSEL ends, ignores another MSEL's, and leaves the group when
     * it closes. A participant may not join the MSEL's own group, so the signal carries nothing but the MSEL's id.
     * Interacts with: SignalRService (stub) startConnection, joinExerciseView, exerciseViewChanged$, leaveExerciseView.
     * Data: msel-1 from the path; three signals for msel-1 in a row, one for msel-2.
     */
    it('follows the MSEL live on its own route', async () => {
      const { fixture, signalR, ...apis } = await renderStandalone();
      await fixture.whenStable();
      expect(signalR.joinExerciseView).toHaveBeenCalledWith('msel-1');
      expect(apis.scenarioEvent.getScenarioEventsByMsel).toHaveBeenCalledTimes(
        1,
      );

      signalR.exerciseViewChanged$.next('msel-2');
      signalR.exerciseViewChanged$.next('msel-1');
      signalR.exerciseViewChanged$.next('msel-1');
      signalR.exerciseViewChanged$.next('msel-1');
      await new Promise((resolve) => setTimeout(resolve, 350));

      expect(apis.msel.getMsel).toHaveBeenCalledTimes(2);
      expect(apis.scenarioEvent.getScenarioEventsByMsel).toHaveBeenCalledTimes(
        2,
      );
      expect(apis.dataValue.getDataValuesByMsel).toHaveBeenCalledTimes(2);
      expect(apis.move.getMovesByMsel).toHaveBeenCalledTimes(2);

      fixture.destroy();
      expect(signalR.leaveExerciseView).toHaveBeenCalledWith('msel-1');
    });

    /**
     * Verifies: Card and User values show the card and user names, not empty cells, when the view is opened on its own.
     * Interacts with: ScenarioEventDataService.updateScenarioEventViewCards / updateScenarioEventViewUsers and getDisplayValueFromView.
     * Data: Gallery Card = card-1 (Breaking News), Owner = user-1 (Pat Planner, on Blue Team).
     */
    it('shows card and user names', async () => {
      await renderStandalone();
      const table = within(screen.getByRole('table'));

      expect(table.getByText('Phishing wave')).toBeInTheDocument();
      expect(table.getByText('Breaking News')).toBeInTheDocument();
      expect(table.getByText('Pat Planner')).toBeInTheDocument();
    });

    /**
     * Verifies: the Execution Time column set on the MSEL shows when the view is opened on its own, alongside the data-field columns.
     * Interacts with: the active MSEL from the path (MselStore), the Time cells of the MSEL view (app-duration-view stub).
     * Data: the MSEL shows Time on the exercise view; Phishing wave is at 15 minutes.
     */
    it('shows the Execution Time column', async () => {
      const { fixture } = await renderStandalone(
        { ...STANDALONE_MSEL, showTimeOnExerciseView: true },
        [{ ...EVENTS[0], deltaSeconds: 900 }],
      );

      expect(
        screen.getByRole('columnheader', { name: /Execution Time/ }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('columnheader', { name: /Title/ }),
      ).toBeInTheDocument();
      const times = fixture.debugElement.queryAll(By.css('app-duration-view'));
      expect(
        times.map((t) =>
          (t.componentInstance as DurationViewStub).durationSeconds(),
        ),
      ).toEqual([900]);
    });

    /**
     * Verifies: the Integration Target column set on the MSEL shows each event's integration target.
     * Interacts with: the active MSEL from the path (MselStore), the Integration Target cells of the MSEL view.
     * Data: the MSEL shows Integration Target on the exercise view; Phishing wave targets Gallery.
     */
    it('shows the Integration Target column', async () => {
      await renderStandalone(
        { ...STANDALONE_MSEL, showIntegrationTargetOnExerciseView: true },
        [{ ...EVENTS[0], integrationTarget: 'Gallery' }],
      );
      const table = within(screen.getByRole('table'));

      expect(
        table.getByRole('columnheader', { name: 'Integration Target' }),
      ).toBeInTheDocument();
      expect(table.getByRole('cell', { name: 'Gallery' })).toBeInTheDocument();
    });

    /**
     * Verifies: a deployed MSEL's top row says where the exercise is and what is next, and its move rows say which moves
     * are completed and which is current, since when; an undeployed MSEL's show neither, though the filter button stays.
     * Interacts with: app-msel-progress, getMoveStatus, the move rows.
     * Data: moves 1, 2 and 3 at +0, +15 and +30 minutes, one event each; the exercise at move 2, started at 10:15.
     */
    it.each([
      { label: 'deployed', status: MselItemStatus.Deployed },
      { label: 'not deployed', status: MselItemStatus.Approved },
    ])('says where the exercise is when $label', async ({ status }) => {
      const startedAt = new Date('2026-01-01T10:15:00Z');
      await renderStandalone(
        {
          ...STANDALONE_MSEL,
          status,
          startTime: new Date('2026-01-01T10:00:00Z'),
          currentMoveNumber: 2,
          currentGroupNumber: 0,
          currentGroupStartedAt: startedAt,
        },
        [0, 900, 1800].map((deltaSeconds, i) => ({
          ...EVENTS[0],
          id: `se-${i + 1}`,
          deltaSeconds,
        })),
        [0, 900, 1800].map((deltaSeconds, i) => ({
          id: `move-${i + 1}`,
          mselId: 'msel-1',
          moveNumber: i + 1,
          deltaSeconds,
        })),
        // the view lists only the events with values
        [1, 2, 3].map((i) => ({
          id: `dv-title-${i}`,
          scenarioEventId: `se-${i}`,
          dataFieldId: 'df-title',
          value: `Inject ${i}`,
        })),
      );
      const moveRow = (move: number) =>
        screen.getByText(new RegExp(`^\\s*Start Move ${move}`)).closest('td');
      const time = startedAt.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });

      expect(
        screen.getByRole('button', { name: 'Search Events' }),
      ).toBeInTheDocument();
      if (status === MselItemStatus.Deployed) {
        expect(
          screen.getByText(`Now: Move 2 · Group 0 · started ${time}`),
        ).toBeInTheDocument();
        expect(
          screen.getByText(/^Next: Move 3 at \+00:30:00/),
        ).toBeInTheDocument();
        expect(moveRow(1)).toHaveTextContent('Completed');
        expect(moveRow(2)).toHaveTextContent(`Current · started ${time}`);
        expect(moveRow(3)).not.toHaveTextContent(/Completed|Current/);
      } else {
        expect(screen.queryByText(/^Now:/)).not.toBeInTheDocument();
        expect(moveRow(1)).not.toHaveTextContent('Completed');
        expect(moveRow(2)).not.toHaveTextContent('Current');
      }
    });

    /**
     * Verifies: the Integration Target column stays hidden when the MSEL doesn't show it on the exercise view.
     * Interacts with: the active MSEL from the path (MselStore), the MSEL view header row.
     * Data: showIntegrationTargetOnExerciseView unset; Phishing wave targets Gallery.
     */
    it('hides the Integration Target column unless the MSEL shows it', async () => {
      await renderStandalone(STANDALONE_MSEL, [
        { ...EVENTS[0], integrationTarget: 'Gallery' },
      ]);
      const table = within(screen.getByRole('table'));

      expect(
        table.queryByRole('columnheader', { name: 'Integration Target' }),
      ).not.toBeInTheDocument();
      expect(table.queryByText('Gallery')).not.toBeInTheDocument();
    });
  });
});
