// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ProviderToken } from '@angular/core';
import { Subject, firstValueFrom, of } from 'rxjs';
import * as signalR from '@microsoft/signalr';
import { ComnAuthService, ComnSettingsService } from '@cmusei/crucible-common';
import { MselUnit, MselUnitService } from 'src/app/generated/blueprint.api';
import { ApplicationArea, SignalRService } from './signalr.service';
import { HubReconnectService } from './hub-reconnect.service';
import { AutomationRunQuery } from '../data/automation-run/automation-run.query';
import { AutomationTaskQuery } from '../data/automation-task/automation-task.query';
import { CardQuery } from '../data/card/card.query';
import { CatalogQuery } from '../data/catalog/catalog.query';
import { CiteActionQuery } from '../data/cite-action/cite-action.query';
import { CiteDutyQuery } from '../data/cite-duty/cite-duty.query';
import { DataFieldQuery } from '../data/data-field/data-field.query';
import { DataFieldTemplateQuery } from '../data/data-field/data-field-template.query';
import { DataOptionQuery } from '../data/data-option/data-option.query';
import { DataValueQuery } from '../data/data-value/data-value.query';
import { InjectmQuery } from '../data/injectm/injectm.query';
import { InjectTypeQuery } from '../data/inject-type/inject-type.query';
import { MoveQuery } from '../data/move/move.query';
import { MselQuery } from '../data/msel/msel.query';
import { MselUnitQuery } from '../data/msel-unit/msel-unit.query';
import { OrganizationQuery } from '../data/organization/organization.query';
import { PlayerApplicationQuery } from '../data/player-application/player-application.query';
import { ScenarioEventQuery } from '../data/scenario-event/scenario-event.query';
import { TeamQuery } from '../data/team/team.query';
import { TeamUserQuery } from '../data/team-user/team-user.query';
import { UnitQuery } from '../data/unit/unit.query';
import { UserQuery } from '../data/user/user.query';
import { UserMselRoleQuery } from '../data/user-msel-role/user-msel-role.query';
import { CardTeamDataService } from '../data/team/card-team-data.service';
import { PlayerApplicationTeamDataService } from '../data/team/player-application-team-data.service';
import { ApiStub } from '../test-utils/api-stub';
import { getDefaultProviders } from '../test-utils/default-test-providers';
import { recordEmissions } from '../test-utils/record-emissions';
import {
  mockHubConnectionBuilder,
  rejectInvokes,
} from '../test-utils/fake-hub-connection';
import {
  captureUnhandledRejections,
  flush,
} from '../test-utils/unhandled-rx-errors';

// Set in beforeEach: every HubConnectionBuilder.build() returns a FakeHubConnection.
let hubs: ReturnType<typeof mockHubConnectionBuilder>;
const builtUrls = () => hubs.withUrl.mock.calls.map(([url]) => url);

/** A presence state as the hub sends it. */
function state(
  mselId: string,
  version: number,
  ...users: { id: string; name: string }[]
) {
  return { mselId, version, users };
}

function setup() {
  const user$ = new Subject<unknown>();
  const mselUnitApi = {
    getMselUnits: vi.fn(() => of<MselUnit[]>([])),
  } satisfies ApiStub<MselUnitService>;
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      ...getDefaultProviders([
        // The defaults hold a placeholder for SignalRService; use the real one.
        SignalRService,
        {
          provide: ComnAuthService,
          useValue: {
            // The tests push bare { profile } objects, not full oidc Users.
            user$: user$ as unknown as ComnAuthService['user$'],
            getAuthorizationToken: () => 'tok-123',
          } satisfies Pick<ComnAuthService, 'user$' | 'getAuthorizationToken'>,
        },
        {
          provide: ComnSettingsService,
          useValue: {
            settings: { ApiUrl: 'https://blueprint.test' },
          } satisfies Pick<ComnSettingsService, 'settings'>,
        },
        { provide: MselUnitService, useValue: mselUnitApi },
      ]),
    ],
  });
  const service = TestBed.inject(SignalRService);
  return { service, user$, mselUnitApi };
}

async function connect(area = ApplicationArea.home) {
  const ctx = setup();
  await ctx.service.startConnection(area);
  await flush();
  const [hub] = hubs.connections;
  return { ...ctx, hub };
}

// The slice of an Akita QueryEntity these tests read; every entity query satisfies it.
interface EntityLookup {
  getEntity(id: string): unknown;
  hasEntity(id: string): boolean;
  getAll(): Array<{ id?: string }>;
}

function ids(token: ProviderToken<EntityLookup>) {
  return TestBed.inject(token)
    .getAll()
    .map((e) => e.id);
}

describe('SignalRService', () => {
  beforeEach(() => {
    hubs = mockHubConnectionBuilder();
    TestBed.resetTestingModule();
  });

  describe('connection lifecycle', () => {
    /**
     * Verifies: startConnection builds one hub connection to /hubs/main with the bearer token, starts it, and joins the home area.
     * Interacts with: mocked HubConnectionBuilder producing a FakeHubConnection, ComnAuthService.getAuthorizationToken (stub).
     * Data: ApiUrl https://blueprint.test, token tok-123.
     */
    it('connects with the bearer token and joins', async () => {
      const { hub } = await connect();

      expect(hubs.connections).toHaveLength(1);
      expect(builtUrls()).toEqual([
        'https://blueprint.test/hubs/main?bearer=tok-123',
      ]);
      expect(hub.start).toHaveBeenCalledTimes(1);
      expect(hub.invoke).toHaveBeenCalledWith('Join');
    });

    /**
     * Verifies: the admin area joins with JoinAdmin, and asking again for the same area reuses the existing connection.
     * Interacts with: SignalRService.startConnection, FakeHubConnection.invoke.
     * Data: ApplicationArea.admin requested twice.
     */
    it('joins the admin area once per connection', async () => {
      const { service, hub } = await connect(ApplicationArea.admin);

      const again = service.startConnection(ApplicationArea.admin);
      await again;

      expect(hubs.connections).toHaveLength(1);
      expect(hub.invoke).toHaveBeenCalledWith('JoinAdmin');
    });

    /**
     * Verifies: an automatic reconnect re-joins the area.
     * Interacts with: FakeHubConnection.reconnect() and invoke spy.
     * Data: the home area; invoke history cleared before the reconnect.
     */
    it('rejoins after an automatic reconnect', async () => {
      const { hub } = await connect();
      hub.invoke.mockClear();

      hub.reconnect();

      expect(hub.invoke).toHaveBeenCalledWith('Join');
    });

    /**
     * Verifies: a new signed-in user restarts the existing connection with a fresh token URL and re-joins.
     * Interacts with: ComnAuthService.user$ (stub subject), FakeHubConnection stop/start/baseUrl.
     * Data: a user$ emission after the connection is up.
     */
    it('reconnects with a fresh URL when the signed-in user changes', async () => {
      const { hub, user$ } = await connect();
      hub.invoke.mockClear();

      user$.next({ profile: { sub: 'user-2' } });
      await flush();

      expect(hub.stop).toHaveBeenCalledTimes(1);
      expect(hub.start).toHaveBeenCalledTimes(2);
      expect(hub.baseUrl).toBe(
        'https://blueprint.test/hubs/main?bearer=tok-123',
      );
      expect(hub.invoke).toHaveBeenCalledWith('Join');
    });

    /**
     * Verifies: after an automatic reconnect the pages are told to reload, but only once the new connection has
     * rejoined its groups, so nothing broadcast after their reload starts is missed.
     * Interacts with: FakeHubConnection.reconnect() and invoke (Join held open), HubReconnectService.reconnected$.
     * Data: the home area; Join resolves only when the test releases it.
     */
    it('announces a reconnect once the new connection has rejoined', async () => {
      const { hub } = await connect();
      const reconnected = recordEmissions(
        TestBed.inject(HubReconnectService).reconnected$,
      );
      let rejoin: () => void = () => {};
      hub.invoke.mockImplementation((method) =>
        method === 'Join'
          ? new Promise<unknown>(
              (resolve) => (rejoin = () => resolve(undefined)),
            )
          : Promise.resolve(),
      );

      hub.reconnect();
      await flush();
      expect(reconnected).toHaveLength(0);

      rejoin();
      await flush();
      expect(reconnected).toHaveLength(1);
    });

    /**
     * Verifies: the first connection is not announced as a reconnect, since the pages are loading anyway.
     * Interacts with: SignalRService.startConnection, HubReconnectService.reconnected$.
     * Data: the home area.
     */
    it('does not announce the first connection', async () => {
      const { service } = setup();
      const reconnected = recordEmissions(
        TestBed.inject(HubReconnectService).reconnected$,
      );

      await service.startConnection(ApplicationArea.home);
      await flush();

      expect(reconnected).toHaveLength(0);
    });

    /**
     * Verifies: the restart for a new signed-in user is announced, since it replaced the connection too.
     * Interacts with: ComnAuthService.user$ (stub subject), HubReconnectService.reconnected$.
     * Data: a user$ emission after the connection is up.
     */
    it('announces the restart for a new signed-in user', async () => {
      const { user$ } = await connect();
      const reconnected = recordEmissions(
        TestBed.inject(HubReconnectService).reconnected$,
      );

      user$.next({ profile: { sub: 'user-2' } });
      await flush();

      expect(reconnected).toHaveLength(1);
    });

    /**
     * Verifies: leave invokes Leave for the joined area and clears presence.
     * Interacts with: FakeHubConnection.invoke, SignalRService.actors$.
     * Data: one actor present before leaving.
     */
    it('leave exits the area and clears presence', async () => {
      const { service, hub } = await connect();
      const actors = recordEmissions(service.actors$);
      hub.trigger(
        'PresenceChanged',
        state('msel-1', 1, { id: 'user-2', name: 'Bob' }),
      );

      service.leave();

      expect(hub.invoke).toHaveBeenCalledWith('Leave');
      expect(actors.at(-1)).toEqual([]);
    });
  });

  describe('failed start', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    const refused = new Error('connection refused');
    // Every connection built from here on fails to start.
    const failEveryStart = () => {
      hubs = mockHubConnectionBuilder({
        onBuild: (c) => c.start.mockRejectedValue(refused),
      });
    };

    /**
     * Verifies: when start() fails, startConnection rejects to the caller, never joins, and the internal join chain is an unhandled rejection.
     * Interacts with: mocked HubConnectionBuilder whose FakeHubConnection.start rejects, captureUnhandledRejections.
     * Data: start() rejects with "connection refused".
     */
    it('startConnection leaves a failed start unhandled', async () => {
      failEveryStart();
      const rejections = captureUnhandledRejections();
      const { service } = setup();

      await expect(
        service.startConnection(ApplicationArea.home),
      ).rejects.toThrow('connection refused');
      await flush();

      expect(hubs.connections[0].invoke).not.toHaveBeenCalled();
      expect(rejections).toEqual([refused]);
    });

    /**
     * Verifies: after a failed start, asking for the same area again returns the cached rejected promise instead of building a new connection.
     * Interacts with: SignalRService.startConnection, mocked HubConnectionBuilder, captureUnhandledRejections.
     * Data: start() rejects; the home area requested twice.
     */
    it('never retries an area whose start failed', async () => {
      failEveryStart();
      const rejections = captureUnhandledRejections();
      const { service } = setup();
      await service
        .startConnection(ApplicationArea.home)
        .catch(() => undefined);

      const again = service.startConnection(ApplicationArea.home);
      await expect(again).rejects.toThrow('connection refused');
      await flush();

      expect(hubs.connections).toHaveLength(1);
      expect(hubs.connections[0].start).toHaveBeenCalledTimes(1);
      // Only the first call's join chain is unhandled; the cached promise is not re-joined.
      expect(rejections).toEqual([refused]);
    });

    /**
     * Verifies: when stopping or restarting after a user change fails, the rejection is unhandled and no retry is scheduled.
     * Interacts with: ComnAuthService.user$ (stub subject), FakeHubConnection stop/start, Vitest fake timers, captureUnhandledRejections.
     * Data: a connected hub whose stop or next start rejects; timers advanced 2 s.
     */
    it.each([
      { phase: 'stop', starts: 1 },
      { phase: 'restart', starts: 2 },
    ])(
      'reconnect leaves a failed $phase unhandled and does not retry',
      async ({ phase, starts }) => {
        const { hub, user$ } = await connect();
        if (phase === 'stop') {
          hub.stop.mockRejectedValue(refused);
        } else {
          hub.start.mockRejectedValue(refused);
        }
        const rejections = captureUnhandledRejections();
        vi.useFakeTimers();

        user$.next({ profile: { sub: 'user-2' } });
        await vi.advanceTimersByTimeAsync(2000);

        expect(rejections).toEqual([refused]);
        expect(hub.stop).toHaveBeenCalledTimes(1);
        expect(hub.start).toHaveBeenCalledTimes(starts);
      },
    );
  });

  describe('hub calls', () => {
    const failure = new Error('hub call failed');

    /**
     * Verifies: a hub call the service fires without a .catch leaves an unhandled rejection when the hub rejects it (current behavior).
     * Interacts with: FakeHubConnection with rejectInvokes (only the named method rejects), SignalRService.join / leave, captureUnhandledRejections.
     * Data: the hub rejects Join or Leave with "hub call failed"; every other invoke resolves.
     */
    it.each([
      {
        method: 'join',
        hubMethod: 'Join',
        act: async () => {
          let calls: Array<[string, ...unknown[]]> = [];
          hubs = mockHubConnectionBuilder({
            onBuild: (c) => (calls = rejectInvokes(c, failure, ['Join'])),
          });
          await setup().service.startConnection(ApplicationArea.home);
          return calls;
        },
      },
      {
        method: 'leave',
        hubMethod: 'Leave',
        act: async () => {
          const { service, hub } = await connect();
          const calls = rejectInvokes(hub, failure, ['Leave']);
          service.leave();
          return calls;
        },
      },
    ])(
      '$method leaves a rejected $hubMethod unhandled',
      async ({ hubMethod, act }) => {
        const rejections = captureUnhandledRejections();

        const calls = await act();
        await flush();

        expect(calls.map(([m]) => m)).toContain(hubMethod);
        expect(rejections).toEqual([failure]);
      },
    );
  });

  describe('entity events', () => {
    // Each Akita-backed entity: the event prefix, its query, and a payload.
    // Payloads follow blueprint.api's Infrastructure/EventHandlers/*Handler.cs:
    // Created and Updated send (entity, modifiedProperties), null for Created;
    // Deleted sends the bare id (TeamUser and UnitUser send the entity). The
    // API has no DataOption or MselUnit handler, so those two rows exercise UI
    // handlers that nothing triggers today (DataField events carry options).
    const cases: Array<
      [string, ProviderToken<EntityLookup>, Record<string, unknown>]
    > = [
      [
        'AutomationTask',
        AutomationTaskQuery,
        { name: 'Power on WS-01', scenarioEventId: 'se-1' },
      ],
      ['AutomationRun', AutomationRunQuery, { status: 'Running' }],
      ['Card', CardQuery, { name: 'Breach Card', mselId: 'msel-1' }],
      ['Catalog', CatalogQuery, { name: 'Ransomware Catalog' }],
      ['CiteAction', CiteActionQuery, { description: 'Isolate the host' }],
      ['CiteDuty', CiteDutyQuery, { name: 'Incident Commander' }],
      ['DataOption', DataOptionQuery, { optionName: 'Open' }],
      ['DataValue', DataValueQuery, { value: 'RED' }],
      ['Inject', InjectmQuery, { name: 'Ransom note' }],
      ['InjectType', InjectTypeQuery, { name: 'Email' }],
      ['Move', MoveQuery, { description: 'Move 1' }],
      ['Msel', MselQuery, { name: 'Exercise Alpha' }],
      ['MselUnit', MselUnitQuery, { unitId: 'unit-red' }],
      ['Organization', OrganizationQuery, { name: 'City Hospital' }],
      ['PlayerApplication', PlayerApplicationQuery, { name: 'Gallery' }],
      ['ScenarioEvent', ScenarioEventQuery, { deltaSeconds: 60 }],
      ['Team', TeamQuery, { name: 'Red Cell' }],
      ['UserMselRole', UserMselRoleQuery, { role: 'Editor' }],
    ];

    /**
     * Verifies: for each entity, the Created event adds it to its store, Updated merges the change, and Deleted (carrying the id) removes it.
     * Interacts with: FakeHubConnection.trigger, the real data services, stores and queries.
     * Data: one entity per type with id "<prefix>-1"; the update adds an "edited" flag.
     */
    it.each(cases)(
      '%sCreated/Updated/Deleted keep the store in step',
      async (prefix, token, payload) => {
        const { hub } = await connect();
        const query = TestBed.inject(token);
        const id = `${prefix}-1`;

        hub.trigger(`${prefix}Created`, { id, ...payload }, null);
        expect(query.getEntity(id)).toMatchObject(payload);

        hub.trigger(`${prefix}Updated`, { id, ...payload, edited: true }, [
          'edited',
        ]);
        expect(query.getEntity(id)).toMatchObject({ ...payload, edited: true });

        hub.trigger(`${prefix}Deleted`, id);
        expect(query.hasEntity(id)).toBe(false);
      },
    );

    /**
     * Verifies: a run's results arrive on their own and attach to it, newest iteration first; a run broadcast, which carries no results, keeps them; AutomationResultDeleted removes one; a result of a run the store lacks is dropped.
     * Interacts with: FakeHubConnection.trigger, AutomationRunDataService, AutomationRunQuery.
     * Data: run run-1 with results res-1 (iteration 1) and res-2 (iteration 2), a status update to run-1, and res-x of run-9.
     */
    it('AutomationResult events attach results to their run', async () => {
      const { hub } = await connect();
      const query = TestBed.inject(AutomationRunQuery);

      hub.trigger(
        'AutomationRunCreated',
        { id: 'run-1', status: 'Running', results: [] },
        null,
      );
      hub.trigger(
        'AutomationResultCreated',
        { id: 'res-1', runId: 'run-1', iteration: 1, status: 'Succeeded' },
        null,
      );
      hub.trigger(
        'AutomationResultCreated',
        { id: 'res-2', runId: 'run-1', iteration: 2, status: 'Running' },
        null,
      );
      hub.trigger(
        'AutomationRunUpdated',
        { id: 'run-1', status: 'Succeeded', results: [] },
        ['status'],
      );
      hub.trigger(
        'AutomationResultUpdated',
        { id: 'res-2', runId: 'run-1', iteration: 2, status: 'Succeeded' },
        ['status'],
      );
      hub.trigger(
        'AutomationResultCreated',
        { id: 'res-x', runId: 'run-9', iteration: 1 },
        null,
      );

      const run = query.getEntity('run-1');
      expect(run.status).toBe('Succeeded');
      expect(run.results.map((r) => `${r.id}:${r.status}`)).toEqual([
        'res-2:Succeeded',
        'res-1:Succeeded',
      ]);
      expect(query.hasEntity('run-9')).toBe(false);

      hub.trigger('AutomationResultDeleted', 'res-1');
      expect(query.getEntity('run-1').results.map((r) => r.id)).toEqual([
        'res-2',
      ]);
    });

    /**
     * Verifies: DataField events route templates and MSEL fields to their own stores, and DataFieldDeleted removes from both.
     * Interacts with: FakeHubConnection.trigger, DataFieldDataService, DataFieldQuery and DataFieldTemplateQuery.
     * Data: an MSEL field df-1 and a template tmpl-1.
     */
    it('DataField events split templates from MSEL fields', async () => {
      const { hub } = await connect();

      hub.trigger(
        'DataFieldCreated',
        { id: 'df-1', name: 'Title', isTemplate: false },
        null,
      );
      hub.trigger(
        'DataFieldUpdated',
        { id: 'tmpl-1', name: 'Template', isTemplate: true },
        ['name', 'isTemplate'],
      );
      expect(ids(DataFieldQuery)).toEqual(['df-1']);
      expect(ids(DataFieldTemplateQuery)).toEqual(['tmpl-1']);

      hub.trigger('DataFieldDeleted', 'df-1');
      hub.trigger('DataFieldDeleted', 'tmpl-1');
      expect(ids(DataFieldQuery)).toEqual([]);
      expect(ids(DataFieldTemplateQuery)).toEqual([]);
    });

    /**
     * Verifies: TeamUserDeleted carries the whole team user and removes it by its id.
     * Interacts with: FakeHubConnection.trigger, TeamUserDataService, TeamUserQuery.
     * Data: team user tu-1 created then deleted.
     */
    it('TeamUser events add and remove team users', async () => {
      const { hub } = await connect();

      hub.trigger(
        'TeamUserCreated',
        { id: 'tu-1', teamId: 'team-red', userId: 'user-1' },
        null,
      );
      hub.trigger(
        'TeamUserUpdated',
        { id: 'tu-2', teamId: 'team-red', userId: 'user-2' },
        ['teamId'],
      );
      expect(ids(TeamUserQuery)).toEqual(['tu-1', 'tu-2']);

      hub.trigger('TeamUserDeleted', {
        id: 'tu-1',
        teamId: 'team-red',
        userId: 'user-1',
      });
      expect(ids(TeamUserQuery)).toEqual(['tu-2']);
    });

    /**
     * Verifies: UserCreated adds a user, UserUpdated merges into a stored user, and UserDeleted removes it.
     * Interacts with: FakeHubConnection.trigger, UserDataService, UserQuery.
     * Data: user-1 "Alice" created, updated to "Alice Admin", deleted.
     */
    it('User events add, update and remove users', async () => {
      const { hub } = await connect();
      const users = TestBed.inject(UserQuery);

      hub.trigger('UserCreated', { id: 'user-1', name: 'Alice' }, null);
      hub.trigger('UserUpdated', { id: 'user-1', name: 'Alice Admin' }, [
        'name',
      ]);
      expect(users.getEntity('user-1').name).toBe('Alice Admin');

      // a role set and then removed by another admin shows as removed
      hub.trigger(
        'UserUpdated',
        { id: 'user-1', name: 'Alice Admin', roleId: 'role-a' },
        ['roleId'],
      );
      expect(users.getEntity('user-1').roleId).toBe('role-a');
      hub.trigger(
        'UserUpdated',
        { id: 'user-1', name: 'Alice Admin', roleId: null },
        ['roleId'],
      );
      expect(users.getEntity('user-1').roleId).toBeNull();

      hub.trigger('UserDeleted', 'user-1');
      expect(users.getAll()).toEqual([]);
    });

    /**
     * Verifies: CardTeam and PlayerApplicationTeam events update their list services.
     * Interacts with: FakeHubConnection.trigger, CardTeamDataService.cardTeams and PlayerApplicationTeamDataService.playerApplicationTeams.
     * Data: one card team and one application team, each created then deleted.
     */
    it('CardTeam and PlayerApplicationTeam events update their lists', async () => {
      const { hub } = await connect();
      const cardTeams = recordEmissions(
        TestBed.inject(CardTeamDataService).cardTeams,
      );
      const appTeams = recordEmissions(
        TestBed.inject(PlayerApplicationTeamDataService).playerApplicationTeams,
      );

      hub.trigger(
        'CardTeamCreated',
        { id: 'ct-1', cardId: 'card-1', teamId: 'team-red' },
        null,
      );
      hub.trigger(
        'CardTeamUpdated',
        { id: 'ct-1', cardId: 'card-1', teamId: 'team-blue' },
        ['teamId'],
      );
      hub.trigger(
        'PlayerApplicationTeamCreated',
        { id: 'pat-1', teamId: 'team-red' },
        null,
      );
      hub.trigger(
        'PlayerApplicationTeamUpdated',
        { id: 'pat-1', teamId: 'team-blue' },
        ['teamId'],
      );
      expect(cardTeams.at(-1)).toEqual([
        { id: 'ct-1', cardId: 'card-1', teamId: 'team-blue' },
      ]);
      expect(appTeams.at(-1)).toEqual([{ id: 'pat-1', teamId: 'team-blue' }]);

      hub.trigger('CardTeamDeleted', 'ct-1');
      hub.trigger('PlayerApplicationTeamDeleted', 'pat-1');
      expect(cardTeams.at(-1)).toEqual([]);
      expect(appTeams.at(-1)).toEqual([]);
    });

    /**
     * Verifies: IntegrationStatusUpdated patches the MSEL's integration status text.
     * Interacts with: FakeHubConnection.trigger (two arguments), MselDataService, MselQuery.
     * Data: msel-1 stored; status "Pushing to CITE".
     */
    it('IntegrationStatusUpdated patches the MSEL status', async () => {
      const { hub } = await connect();
      hub.trigger(
        'MselCreated',
        { id: 'msel-1', name: 'Exercise Alpha' },
        null,
      );

      hub.trigger('IntegrationStatusUpdated', 'msel-1', 'Pushing to CITE');

      expect(TestBed.inject(MselQuery).getEntity('msel-1')).toMatchObject({
        name: 'Exercise Alpha',
        integrationStatus: 'Pushing to CITE',
      });
    });

    /**
     * Verifies: Unit changes and unit-user changes reload the selected MSEL's units, and do nothing when no MSEL is selected.
     * Interacts with: FakeHubConnection.trigger, UnitDataService, MselUnitDataService → MselUnitService.getMselUnits (stub).
     * Data: unit-red created/updated/deleted and two unit-user events, first with no MSEL selected, then with msel-1 selected.
     */
    it('Unit and UnitUser events reload the selected MSEL units', async () => {
      const { service, hub, mselUnitApi } = await connect();

      hub.trigger('UnitCreated', { id: 'unit-red', name: 'Red Cell' }, null);
      hub.trigger('UnitUpdated', { id: 'unit-red', name: 'Red Team' }, [
        'name',
      ]);
      hub.trigger(
        'UnitUserCreated',
        { unitId: 'unit-red', userId: 'user-1' },
        null,
      );
      expect(TestBed.inject(UnitQuery).getEntity('unit-red').name).toBe(
        'Red Team',
      );
      expect(mselUnitApi.getMselUnits).not.toHaveBeenCalled();

      service.selectMsel('msel-1');
      hub.trigger('UnitUpdated', { id: 'unit-red', name: 'Red Cell' }, [
        'name',
      ]);
      hub.trigger('UnitDeleted', 'unit-red');
      hub.trigger(
        'UnitUserCreated',
        { unitId: 'unit-blue', userId: 'user-1' },
        null,
      );
      hub.trigger('UnitUserDeleted', { unitId: 'unit-blue', userId: 'user-1' });

      expect(TestBed.inject(UnitQuery).getAll()).toEqual([]);
      expect(mselUnitApi.getMselUnits.mock.calls).toEqual([
        ['msel-1'],
        ['msel-1'],
        ['msel-1'],
        ['msel-1'],
      ]);
    });
  });

  describe('presence', () => {
    const ada = { id: 'user-1', name: 'Alice' };
    const bob = { id: 'user-2', name: 'Bob' };

    /**
     * Verifies: selecting an MSEL tells the hub, and the answer, everyone present, becomes the list with
     * colours assigned in order.
     * Interacts with: FakeHubConnection.invoke ('selectMsel'), SignalRService.actors$.
     * Data: selectMsel answers Alice and Bob for msel-1.
     */
    it('selectMsel announces the MSEL and loads current presence', async () => {
      const { service, hub } = await connect();
      hub.invoke.mockImplementation((method) =>
        Promise.resolve(
          method === 'selectMsel' ? state('msel-1', 1, ada, bob) : undefined,
        ),
      );
      const actors = recordEmissions(service.actors$);

      service.selectMsel('msel-1');
      await flush();

      expect(hub.invoke).toHaveBeenCalledWith('selectMsel', ['msel-1']);
      expect(actors.at(-1).map((a) => `${a.name}:${a.color}`)).toEqual([
        'Alice:primary',
        'Bob:accent',
      ]);
      expect(actors.at(-1).every((a) => a.online)).toBe(true);
    });

    /**
     * Verifies: a Tasks page joins and leaves its participant group, and the group's change signal reaches the page with the MSEL's id.
     * Interacts with: FakeHubConnection.invoke ('JoinParticipantTasks', 'LeaveParticipantTasks') and trigger, participantTasksChanged$.
     * Data: msel-1's Tasks page; ParticipantTasksChanged for msel-1.
     */
    it('joins a Tasks page and passes on its change signal', async () => {
      const { service, hub } = await connect();
      const changed = recordEmissions(service.participantTasksChanged$);

      service.joinParticipantTasks('msel-1');
      hub.trigger('ParticipantTasksChanged', 'msel-1');
      service.leaveParticipantTasks('msel-1');

      expect(hub.invoke).toHaveBeenCalledWith('JoinParticipantTasks', 'msel-1');
      expect(hub.invoke).toHaveBeenCalledWith(
        'LeaveParticipantTasks',
        'msel-1',
      );
      expect(changed).toEqual(['msel-1']);
    });

    /**
     * Verifies: an Exercise View page joins and leaves its own group, apart from a Tasks page's, and the group's change
     * signal reaches the page with the MSEL's id.
     * Interacts with: FakeHubConnection.invoke ('JoinExerciseView', 'LeaveExerciseView') and trigger, exerciseViewChanged$.
     * Data: msel-1's Exercise View page; ExerciseViewChanged for msel-1, and ParticipantTasksChanged, which it ignores.
     */
    it('joins an Exercise View page and passes on its change signal', async () => {
      const { service, hub } = await connect();
      const changed = recordEmissions(service.exerciseViewChanged$);

      service.joinExerciseView('msel-1');
      hub.trigger('ExerciseViewChanged', 'msel-1');
      hub.trigger('ParticipantTasksChanged', 'msel-1');
      service.leaveExerciseView('msel-1');

      expect(hub.invoke).toHaveBeenCalledWith('JoinExerciseView', 'msel-1');
      expect(hub.invoke).toHaveBeenCalledWith('LeaveExerciseView', 'msel-1');
      expect(hub.invoke).not.toHaveBeenCalledWith(
        'JoinParticipantTasks',
        'msel-1',
      );
      expect(changed).toEqual(['msel-1']);
    });

    /**
     * Verifies: PresenceChanged replaces the list with the state it carries, and the hub is not asked
     * for anything else; there is no greeting back.
     * Interacts with: FakeHubConnection.trigger, SignalRService.actors$.
     * Data: msel-1 selected; states at versions 2 and 3.
     */
    it('PresenceChanged replaces the list', async () => {
      const { service, hub } = await connect();
      service.selectMsel('msel-1');
      await flush();
      const actors = recordEmissions(service.actors$);

      hub.trigger('PresenceChanged', state('msel-1', 2, ada, bob));
      expect(actors.at(-1).map((a) => a.name)).toEqual(['Alice', 'Bob']);

      hub.trigger('PresenceChanged', state('msel-1', 3, bob));
      expect(actors.at(-1).map((a) => a.name)).toEqual(['Bob']);
      expect(hub.invoke.mock.calls.map(([m]) => m)).not.toContain('Greet');
    });

    /**
     * Verifies: a state that arrives after a newer one, such as selectMsel's answer, doesn't replace it.
     * Interacts with: FakeHubConnection.invoke (answer held back), FakeHubConnection.trigger.
     * Data: the update at version 3 arrives before the answer at version 2.
     */
    it("ignores selectMsel's answer when a newer update arrived first", async () => {
      const { service, hub } = await connect();
      let answer!: (value: unknown) => void;
      hub.invoke.mockImplementation((method) =>
        method === 'selectMsel'
          ? new Promise((resolve) => (answer = resolve))
          : Promise.resolve(undefined),
      );
      const actors = recordEmissions(service.actors$);

      service.selectMsel('msel-1');
      hub.trigger('PresenceChanged', state('msel-1', 3, bob));
      answer(state('msel-1', 2, ada));
      await flush();

      expect(actors.at(-1).map((a) => a.name)).toEqual(['Bob']);
    });

    /**
     * Verifies: a state for another MSEL than the open one is ignored.
     * Interacts with: FakeHubConnection.trigger.
     * Data: msel-2 is open; msel-1 sends Alice.
     */
    it("ignores a state for a MSEL that isn't open", async () => {
      const { service, hub } = await connect();
      service.selectMsel('msel-2');
      await flush();
      const actors = recordEmissions(service.actors$);

      hub.trigger('PresenceChanged', state('msel-1', 9, ada));

      expect(actors.at(-1) ?? []).toEqual([]);
    });

    /**
     * Verifies: the signed-in user is not listed, though the hub's state includes them.
     * Interacts with: ComnAuthService.user$ (stub subject), FakeHubConnection.trigger.
     * Data: the user is user-1; the state lists user-1 and Bob.
     */
    it('never lists the signed-in user', async () => {
      const { service, hub, user$ } = await connect();
      user$.next({ profile: { sub: 'user-1' } });
      await flush();
      service.selectMsel('msel-1');
      await flush();
      const actors = recordEmissions(service.actors$);

      hub.trigger('PresenceChanged', state('msel-1', 1, ada, bob));

      expect(actors.at(-1).map((a) => a.name)).toEqual(['Bob']);
    });

    /**
     * Verifies: presence empties when the connection starts reconnecting or closes, so someone who leaves
     * meanwhile isn't shown, and a restarted API's lower versions apply afterwards.
     * Interacts with: FakeHubConnection.reconnectingCallbacks / closeCallbacks, SignalRService.actors$.
     * Data: Alice present at version 5; the connection drops; a state at version 1 arrives.
     */
    it('empties presence when the connection drops and takes a lower version after', async () => {
      const { service, hub } = await connect();
      service.selectMsel('msel-1');
      await flush();
      hub.trigger('PresenceChanged', state('msel-1', 5, ada));
      const actors = recordEmissions(service.actors$);

      hub.reconnectingCallbacks.forEach((cb) => cb());
      expect(actors.at(-1)).toEqual([]);

      hub.trigger('PresenceChanged', state('msel-1', 1, bob));
      expect(actors.at(-1).map((a) => a.name)).toEqual(['Bob']);

      hub.closeCallbacks.forEach((cb) => cb(new Error('closed')));
      expect(actors.at(-1)).toEqual([]);
    });

    /**
     * Verifies: selecting the MSEL that is already open keeps the list, and the colours the users have.
     * Interacts with: FakeHubConnection.invoke ('selectMsel' answers the same state), SignalRService.selectMsel.
     * Data: Alice and Bob present on msel-1; msel-1 is selected again.
     */
    it('selecting the open MSEL again keeps colours', async () => {
      const { service, hub } = await connect();
      hub.invoke.mockImplementation((method) =>
        Promise.resolve(
          method === 'selectMsel' ? state('msel-1', 1, ada, bob) : undefined,
        ),
      );
      const actors = recordEmissions(service.actors$);
      service.selectMsel('msel-1');
      await flush();
      hub.trigger('PresenceChanged', state('msel-1', 2, bob));
      const before = actors.at(-1);

      service.selectMsel('msel-1');
      await flush();

      expect(before.map((a) => `${a.name}:${a.color}`)).toEqual(['Bob:accent']);
      expect(actors.at(-1)).toEqual(before);
    });

    /**
     * Verifies: a connection that has been replaced can't clear the presence of the current one when it
     * finally closes.
     * Interacts with: FakeHubConnection.closeCallbacks, SignalRService.startConnection.
     * Data: a home connection with Alice present, replaced by an admin one; the home one closes.
     */
    it("ignores a replaced connection's close", async () => {
      const { service, hub } = await connect();
      service.selectMsel('msel-1');
      await flush();
      hub.trigger('PresenceChanged', state('msel-1', 1, ada));

      await service.startConnection(ApplicationArea.admin);
      hub.closeCallbacks.forEach((cb) => cb(new Error('closed')));

      expect(
        (await firstValueFrom(service.actors$)).map((a) => a.name),
      ).toEqual(['Alice']);
    });

    /**
     * Verifies: restarting the connection for a renewed token clears the list, as any lost connection does,
     * and the next state is taken whatever its version: the new connection may be on a restarted API.
     * Interacts with: ComnAuthService.user$ (stub subject), FakeHubConnection.closeCallbacks / trigger, SignalRService.actors$.
     * Data: Alice present at version 7; a renewal; the old connection closes; Bob arrives at version 1.
     */
    it('empties presence for a restart on a renewed token and takes a lower version after', async () => {
      const { service, hub, user$ } = await connect();
      service.selectMsel('msel-1');
      await flush();
      hub.trigger('PresenceChanged', state('msel-1', 7, ada));

      user$.next({ profile: { sub: 'user-9' } });
      hub.closeCallbacks.forEach((cb) => cb());
      expect(await firstValueFrom(service.actors$)).toEqual([]);

      hub.trigger('PresenceChanged', state('msel-1', 1, bob));

      expect(
        (await firstValueFrom(service.actors$)).map((a) => a.name),
      ).toEqual(['Bob']);
    });

    /**
     * Verifies: clearPresence tells the hub the user left the MSEL and empties presence.
     * Interacts with: FakeHubConnection.invoke, SignalRService.clearPresence / selectMsel, actors$.
     * Data: msel-1 selected in the home area with Bob present, then cleared.
     */
    it('clearPresence leaves the MSEL and empties presence', async () => {
      const { service, hub } = await connect();
      service.selectMsel('msel-1');
      await flush();
      hub.trigger('PresenceChanged', state('msel-1', 1, bob));
      const actors = recordEmissions(service.actors$);

      service.clearPresence();

      expect(hub.invoke).toHaveBeenCalledWith('selectMsel', []);
      expect(actors.at(-1)).toEqual([]);
    });

    /**
     * Verifies: an admin-area connection never announces MSEL selection to the hub.
     * Interacts with: FakeHubConnection.invoke, SignalRService.selectMsel.
     * Data: an admin-area connection selecting msel-2.
     */
    it('the admin area does not announce MSEL selection', async () => {
      const { service, hub } = await connect(ApplicationArea.admin);

      service.selectMsel('msel-2');
      await flush();

      expect(hub.invoke).toHaveBeenCalledWith('JoinAdmin');
      expect(hub.invoke).not.toHaveBeenCalledWith('selectMsel', ['msel-2']);
    });
  });

  describe('timers', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    /**
     * Verifies: selectMsel before the hub is connected retries every 500 ms until it is.
     * Interacts with: SignalRService.selectMsel, FakeHubConnection.state, Vitest fake timers.
     * Data: a connection left in the Connecting state, then marked Connected.
     */
    it('selectMsel waits for the connection', async () => {
      const { service, hub } = await connect();
      vi.useFakeTimers();
      hub.state = signalR.HubConnectionState.Connecting;
      hub.invoke.mockClear();

      service.selectMsel('msel-1');
      vi.advanceTimersByTime(500);
      expect(hub.invoke).not.toHaveBeenCalled();

      hub.state = signalR.HubConnectionState.Connected;
      vi.advanceTimersByTime(500);
      expect(hub.invoke).toHaveBeenCalledWith('selectMsel', ['msel-1']);
    });

    /**
     * Verifies: a selection waiting for the connection gives up once the page clears it, so a page that closed while
     * the hub reconnected does not select its MSEL again.
     * Interacts with: SignalRService.selectMsel and clearPresence, FakeHubConnection.state, Vitest fake timers.
     * Data: a connection left Connecting; msel-1 is selected and cleared, and the connection then comes up.
     */
    it('drops a selection waiting for the connection once it is cleared', async () => {
      const { service, hub } = await connect();
      vi.useFakeTimers();
      hub.state = signalR.HubConnectionState.Connecting;
      hub.invoke.mockClear();

      service.selectMsel('msel-1');
      vi.advanceTimersByTime(500);
      service.clearPresence();
      hub.state = signalR.HubConnectionState.Connected;
      vi.advanceTimersByTime(1000);

      expect(hub.invoke).not.toHaveBeenCalledWith(
        'selectMsel',
        expect.anything(),
      );
    });

    /**
     * Verifies: a newer selection replaces one waiting for the connection.
     * Interacts with: SignalRService.selectMsel, FakeHubConnection.state, Vitest fake timers.
     * Data: a connection left Connecting; msel-1 and then msel-2 are selected, and the connection then comes up.
     */
    it('drops a selection waiting for the connection once another replaces it', async () => {
      const { service, hub } = await connect();
      vi.useFakeTimers();
      hub.state = signalR.HubConnectionState.Connecting;
      hub.invoke.mockClear();

      service.selectMsel('msel-1');
      service.selectMsel('msel-2');
      hub.state = signalR.HubConnectionState.Connected;
      vi.advanceTimersByTime(1000);

      expect(hub.invoke).not.toHaveBeenCalledWith('selectMsel', ['msel-1']);
      expect(hub.invoke).toHaveBeenCalledWith('selectMsel', ['msel-2']);
    });

    /**
     * Verifies: the re-selection after a rejoin selects the MSEL asked for last, not the one open before the connection
     * dropped, even when the newer selection waiting for the connection runs first.
     * Interacts with: SignalRService.selectMsel and join, FakeHubConnection.reconnect(), Vitest fake timers.
     * Data: msel-1 open; the connection drops, msel-2 is selected, and the connection comes back just before msel-2's retry.
     */
    it('re-selects the MSEL asked for last after a rejoin', async () => {
      const { service, hub } = await connect();
      service.selectMsel('msel-1');
      await flush();
      vi.useFakeTimers();
      hub.state = signalR.HubConnectionState.Connecting;
      service.selectMsel('msel-2');
      vi.advanceTimersByTime(450);
      hub.invoke.mockClear();

      hub.reconnect();
      vi.advanceTimersByTime(200);

      const selected = hub.invoke.mock.calls.filter(
        ([method]) => method === 'selectMsel',
      );
      expect(selected).not.toContainEqual(['selectMsel', ['msel-1']]);
      expect(selected.at(-1)).toEqual(['selectMsel', ['msel-2']]);
    });

    /**
     * Verifies: a Tasks page that leaves before the hub connects does not end up in its group: the join waiting for the connection gives up.
     * Interacts with: SignalRService.joinParticipantTasks and leaveParticipantTasks, FakeHubConnection.state, Vitest fake timers.
     * Data: a connection left Connecting; msel-1's page joins, leaves, and the connection then comes up.
     */
    it('drops a participant join whose page left before the connection', async () => {
      const { service, hub } = await connect();
      vi.useFakeTimers();
      hub.state = signalR.HubConnectionState.Connecting;
      hub.invoke.mockClear();

      service.joinParticipantTasks('msel-1');
      vi.advanceTimersByTime(500);
      service.leaveParticipantTasks('msel-1');
      hub.state = signalR.HubConnectionState.Connected;
      vi.advanceTimersByTime(1000);

      expect(hub.invoke).not.toHaveBeenCalledWith(
        'JoinParticipantTasks',
        'msel-1',
      );
    });

    /**
     * Verifies: re-joining after a reconnect re-selects the previously selected MSEL after 100 ms.
     * Interacts with: FakeHubConnection.reconnect(), SignalRService.join, Vitest fake timers.
     * Data: msel-1 selected, then a reconnect.
     */
    it('re-selects the MSEL after rejoining', async () => {
      const { service, hub } = await connect();
      service.selectMsel('msel-1');
      await flush();
      vi.useFakeTimers();
      hub.invoke.mockClear();

      hub.reconnect();
      expect(hub.invoke).toHaveBeenCalledWith('Join');
      expect(hub.invoke).not.toHaveBeenCalledWith('selectMsel', ['msel-1']);

      vi.advanceTimersByTime(100);
      expect(hub.invoke).toHaveBeenCalledWith('selectMsel', ['msel-1']);
    });
  });
});
