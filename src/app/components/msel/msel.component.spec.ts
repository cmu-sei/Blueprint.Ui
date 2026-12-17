// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { MselDataService } from 'src/app/data/msel/msel-data.service';
import { SignalRService } from 'src/app/services/signalr.service';
import { PlayerApplicationDataService } from 'src/app/data/player-application/player-application-data.service';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Component, input, output } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatSidenavModule } from '@angular/material/sidenav';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { of, Subject } from 'rxjs';
import { Theme } from '@cmusei/crucible-common';
import {
  AutomationRun,
  AutomationRunKind,
  AutomationService,
  AutomationTask,
  Msel,
  MselExecution,
  MselExecutionService,
  MselPage,
  MselPageService,
  MselRole,
  MselUnit,
  PlayerApplicationService,
  SystemPermissionsService,
  UserMselRole,
} from 'src/app/generated/blueprint.api';
import { permissionApiStubs } from 'src/app/test-utils/mock-permission-data.service';
import { ApiStub } from 'src/app/test-utils/api-stub';
import { MselPageQuery } from 'src/app/data/msel-page/msel-page.query';
import { MselUnitStore } from 'src/app/data/msel-unit/msel-unit.store';
import { XApiService } from 'src/app/services/xapi/xapi.service';
import { MselComponent } from './msel.component';
import { activatedRouteStub } from 'src/app/test-utils/activated-route';
import { renderComponent } from 'src/app/test-utils/render-component';
import {
  mselLoadApiProviders,
  mselLoadApiStubs,
} from 'src/app/test-utils/msel-load-api-stubs';
import { MselInfoComponent } from '../msel-info/msel-info.component';
import { MselContributorsComponent } from '../msel-contributors/msel-contributors.component';
import { MselTeamsComponent } from '../msel-teams/msel-teams.component';
import { DataFieldListComponent } from '../data-field-list/data-field-list.component';
import { OrganizationListComponent } from '../organization-list/organization-list.component';
import { MselNetworksComponent } from '../msel-networks/msel-networks.component';
import { MoveListComponent } from '../move-list/move-list.component';
import { MselPlayerTabComponent } from '../msel-player-tab/msel-player-tab.component';
import { CardListComponent } from '../card-list/card-list.component';
import { CiteActionListComponent } from '../cite-action-list/cite-action-list.component';
import { CiteDutyListComponent } from '../cite-duty-list/cite-duty-list.component';
import { MselCompetenciesComponent } from '../msel-competencies/msel-competencies.component';
import { MselTechniquesComponent } from '../msel-techniques/msel-techniques.component';
import { MselTechniqueDataService } from 'src/app/data/msel-technique/msel-technique-data.service';
import { MselCountermeasureDataService } from 'src/app/data/msel-technique/msel-countermeasure-data.service';
import { ScenarioEventListComponent } from '../scenario-event-list/scenario-event-list.component';
import { MselViewComponent } from '../msel-view/msel-view.component';
import { AssessorViewComponent } from '../assessor-view/assessor-view.component';
import { FacilitatorViewComponent } from '../facilitator-view/facilitator-view.component';
import { InvitationListComponent } from '../invitation-list/invitation-list.component';
import { MselPlaybookComponent } from '../msel-playbook/msel-playbook.component';
import { MselAssistantComponent } from '../msel-assistant/msel-assistant.component';
import { MselAiBuildComponent } from '../msel-ai-build/msel-ai-build.component';
import { MselAiBuildService } from 'src/app/data/msel/msel-ai-build.service';
import { MselScoringModelTabComponent } from '../msel-scoring-model-tab/msel-scoring-model-tab.component';
import { HubReconnectService } from 'src/app/services/hub-reconnect.service';

// One stub per tab; each declares the inputs MselComponent binds.
@Component({ selector: 'app-msel-info', template: '' })
class MselInfoStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly deleteThisMsel = output<string>();
  readonly openTab = output<string>();
}
@Component({ selector: 'app-msel-contributors', template: '' })
class MselContributorsStub {
  readonly loggedInUserId = input<string>(undefined);
}
@Component({ selector: 'app-msel-teams', template: '' })
class MselTeamsStub {
  readonly loggedInUserId = input<string>(undefined);
}
@Component({ selector: 'app-data-field-list', template: '' })
class DataFieldListStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly showTemplates = input<boolean>(undefined);
  readonly userTheme = input<Theme>(undefined);
}
@Component({ selector: 'app-organization-list', template: '' })
class OrganizationListStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly canEdit = input<boolean>(undefined);
  readonly showTemplates = input<boolean>(undefined);
}
@Component({ selector: 'app-msel-networks', template: '' })
class MselNetworksStub {
  readonly canEdit = input<boolean>(undefined);
}
@Component({ selector: 'app-move-list', template: '' })
class MoveListStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly canEditMsel = input<boolean>(undefined);
}
@Component({ selector: 'app-msel-player-tab', template: '' })
class MselPlayerTabStub {
  readonly loggedInUserId = input<string>(undefined);
}
@Component({ selector: 'app-card-list', template: '' })
class CardListStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly canEdit = input<boolean>(undefined);
  readonly showTemplates = input<boolean>(undefined);
}
@Component({ selector: 'app-cite-action-list', template: '' })
class CiteActionListStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly canEdit = input<boolean>(undefined);
}
@Component({ selector: 'app-cite-duty-list', template: '' })
class CiteDutyListStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly canEdit = input<boolean>(undefined);
}
@Component({ selector: 'app-msel-scoring-model-tab', template: '' })
class MselScoringModelTabStub {
  readonly loggedInUserId = input<string>(undefined);
}
@Component({ selector: 'app-msel-competencies', template: '' })
class MselCompetenciesStub {
  readonly loggedInUserId = input<string>(undefined);
}
@Component({ selector: 'app-msel-techniques', template: '' })
class MselTechniquesStub {
  readonly loggedInUserId = input<string>(undefined);
}
@Component({ selector: 'app-scenario-event-list', template: '' })
class ScenarioEventListStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly userTheme = input<Theme>(undefined);
}
@Component({ selector: 'app-msel-view', template: '' })
class MselViewStub {
  readonly tabHeight = input<number>(undefined);
  readonly userTheme = input<Theme>(undefined);
}
@Component({ selector: 'app-assessor-view', template: '' })
class AssessorViewStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly userTheme = input<Theme>(undefined);
  readonly canEditCheckboxes = input<boolean>(undefined);
}
@Component({ selector: 'app-facilitator-view', template: '' })
class FacilitatorViewStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly userTheme = input<Theme>(undefined);
  readonly canFacilitate = input<boolean>(undefined);
}
@Component({ selector: 'app-invitation-list', template: '' })
class InvitationListStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly canEditMsel = input<boolean>(undefined);
  readonly hideSearch = input<boolean>(undefined);
}
@Component({ selector: 'app-msel-playbook', template: '' })
class MselPlaybookStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly canEditMsel = input<boolean>(undefined);
}

const MSEL: Msel = {
  id: 'msel-1',
  name: 'Exercise Alpha',
  usePlayer: true,
  useGallery: true,
  useCite: true,
  createdBy: 'someone-else',
  userMselRoles: [],
};

@Component({ selector: 'app-msel-assistant', template: '' })
class MselAssistantStub {
  readonly mselId = input<string>(undefined);
  readonly closePanel = output<void>();
}

@Component({ selector: 'app-msel-ai-build', template: '' })
class MselAiBuildStub {
  readonly mselId = input<string>(undefined);
  readonly mselName = input<string>(undefined);
  readonly stage = input<string>(undefined);
  readonly canEdit = input<boolean>(undefined);
  readonly canDiscard = input<boolean>(undefined);
  readonly discard = output<string>();
}

async function renderMsel(
  overrides: {
    canEditMsel?: boolean;
    canAccessAdminSection?: boolean;
    canEditCheckboxes?: boolean;
    msel?: Msel;
    mselUnits?: MselUnit[];
    userMselRoles?: UserMselRole[];
    creating?: boolean;
  } = {},
) {
  const {
    canEditMsel = false,
    canAccessAdminSection = false,
    canEditCheckboxes = false,
    msel = MSEL,
    mselUnits = [],
    userMselRoles = [],
    creating = false,
  } = overrides;
  const apis = mselLoadApiStubs({ msel, mselUnits, userMselRoles });
  const automationApi = {
    getAutomationTasksByMsel: vi.fn(() => of<AutomationTask[]>([])),
    getAutomationRunsByMsel: vi.fn(() => of<AutomationRun[]>([])),
  } satisfies ApiStub<AutomationService>;
  const executionApi = {
    getMselExecution: vi.fn(() =>
      of<MselExecution>({ mselId: 'msel-1', positions: [] }),
    ),
  } satisfies ApiStub<MselExecutionService>;
  // the Facilitator View tab and Ask AI depend on the system permissions, which the component loads itself;
  // UseAi decides only Ask AI and the build
  const permissionApis = permissionApiStubs({ system: ['UseAi'] });
  const xApi = { viewedMsel: vi.fn(() => of(null)) } satisfies Pick<
    XApiService,
    'viewedMsel'
  >;
  const { route, setQueryParams } = activatedRouteStub({ msel: 'msel-1' });
  const finished$ = new Subject<string>();
  const created$ = new Subject<{ requestedId: string; mselId: string }>();
  const mselPages: MselPage[] = [
    { id: 'page-1', mselId: 'msel-1', name: 'Read-In' },
  ];
  const mselPageApi = {
    getMselPages: vi.fn(() => of(structuredClone(mselPages))),
  };
  // a finished build loads the Player applications it added
  const playerApplicationApi = {
    getApplicationsByMsel: vi.fn(() => of([])),
  };
  const rendered = await renderComponent(MselComponent, {
    imports: [MatButtonModule, MatIconModule, MatListModule, MatSidenavModule],
    childStubs: [
      { replace: MselInfoComponent, with: MselInfoStub },
      { replace: MselContributorsComponent, with: MselContributorsStub },
      { replace: MselTeamsComponent, with: MselTeamsStub },
      { replace: DataFieldListComponent, with: DataFieldListStub },
      { replace: OrganizationListComponent, with: OrganizationListStub },
      { replace: MselNetworksComponent, with: MselNetworksStub },
      { replace: MoveListComponent, with: MoveListStub },
      { replace: MselPlayerTabComponent, with: MselPlayerTabStub },
      { replace: CardListComponent, with: CardListStub },
      { replace: CiteActionListComponent, with: CiteActionListStub },
      { replace: CiteDutyListComponent, with: CiteDutyListStub },
      { replace: MselScoringModelTabComponent, with: MselScoringModelTabStub },
      { replace: MselCompetenciesComponent, with: MselCompetenciesStub },
      { replace: MselTechniquesComponent, with: MselTechniquesStub },
      { replace: ScenarioEventListComponent, with: ScenarioEventListStub },
      { replace: MselViewComponent, with: MselViewStub },
      { replace: AssessorViewComponent, with: AssessorViewStub },
      { replace: FacilitatorViewComponent, with: FacilitatorViewStub },
      { replace: InvitationListComponent, with: InvitationListStub },
      { replace: MselPlaybookComponent, with: MselPlaybookStub },
      { replace: MselAssistantComponent, with: MselAssistantStub },
      { replace: MselAiBuildComponent, with: MselAiBuildStub },
    ],
    providers: [
      ...mselLoadApiProviders(apis),
      { provide: XApiService, useValue: xApi },
      { provide: AutomationService, useValue: automationApi },
      { provide: MselExecutionService, useValue: executionApi },
      {
        provide: SystemPermissionsService,
        useValue: permissionApis.systemPermissions,
      },
      { provide: ActivatedRoute, useValue: route },
      {
        provide: MselAiBuildService,
        useValue: { finished$, created$, isCreating: () => creating },
      },
      { provide: MselPageService, useValue: mselPageApi },
      { provide: PlayerApplicationService, useValue: playerApplicationApi },
      { provide: SignalRService, useValue: { selectMsel: vi.fn() } },
    ],
    inputs: {
      canEditMsel,
      canAccessAdminSection,
      canEditCheckboxes,
      loggedInUserId: 'user-me',
      userTheme$: of(Theme.LIGHT),
    },
  });
  return {
    ...rendered,
    apis,
    xApi,
    setQueryParams,
    automationApi,
    executionApi,
    finished$,
    created$,
    mselPageApi,
    playerApplicationApi,
  };
}

const nav = () =>
  within(document.querySelector('mat-drawer mat-list') as HTMLElement);
async function openTab(name: string) {
  const user = userEvent.setup();
  await user.click(nav().getByText(name));
  return user;
}
function child<T>(
  fixture: ComponentFixture<unknown>,
  stub: new (...args: never[]) => T,
): T | undefined {
  return fixture.debugElement.query(By.directive(stub))?.componentInstance;
}

// The tabs that pass canEditMsel down, with the input each child receives it as.
const EDIT_TABS = [
  {
    tab: 'Organizations',
    read: (f: ComponentFixture<unknown>) =>
      child(f, OrganizationListStub)?.canEdit(),
  },
  {
    tab: 'Networks',
    read: (f: ComponentFixture<unknown>) =>
      child(f, MselNetworksStub)?.canEdit(),
  },
  {
    tab: 'Moves',
    read: (f: ComponentFixture<unknown>) =>
      child(f, MoveListStub)?.canEditMsel(),
  },
  {
    tab: 'Gallery Cards',
    read: (f: ComponentFixture<unknown>) => child(f, CardListStub)?.canEdit(),
  },
  {
    tab: 'Actions',
    read: (f: ComponentFixture<unknown>) =>
      child(f, CiteActionListStub)?.canEdit(),
  },
  {
    tab: 'Duties',
    read: (f: ComponentFixture<unknown>) =>
      child(f, CiteDutyListStub)?.canEdit(),
  },
  {
    tab: 'Invitations',
    read: (f: ComponentFixture<unknown>) =>
      child(f, InvitationListStub)?.canEditMsel(),
  },
  {
    tab: 'MSEL Playbook',
    read: (f: ComponentFixture<unknown>) =>
      child(f, MselPlaybookStub)?.canEditMsel(),
  },
];

describe('MselComponent', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  /**
   * Verifies: opening the page loads the MSEL named in the route and its data, logs the xAPI view, and shows the Info tab.
   * Interacts with: the MSEL endpoints (stubs), XApiService.viewedMsel (stub), real data services and stores.
   * Data: msel=msel-1; no saved tab.
   */
  it('loads the MSEL and opens the Info tab', async () => {
    const { fixture, apis, xApi } = await renderMsel();

    expect(xApi.viewedMsel).toHaveBeenCalledWith('msel-1');
    expect(apis.msel.getMsel).toHaveBeenCalledWith('msel-1');
    for (const endpoint of [
      apis.move.getMovesByMsel,
      apis.dataField.getDataFieldsByMsel,
      apis.scenarioEvent.getScenarioEventsByMsel,
      apis.invitation.getInvitations,
      apis.mselUnit.getMselUnits,
    ]) {
      expect(endpoint).toHaveBeenCalledWith('msel-1');
    }
    expect(child(fixture, MselInfoStub)?.loggedInUserId()).toBe('user-me');
  });

  /**
   * Verifies: the AI draft banner gets the MSEL and its build stage, and a build that finishes loads the MSEL and the pages it
   * added again; another MSEL's does not.
   * Interacts with: MselAiBuildService.finished$ (stub), the MSEL, page and Player application endpoints (stubs).
   * Data: msel-1 at the Articles stage; builds of msel-2, then msel-1, finish.
   */
  it('shows the AI draft banner and reloads when the build finishes', async () => {
    const { fixture, apis, finished$, mselPageApi, playerApplicationApi } =
      await renderMsel({
        canEditMsel: true,
        msel: { ...MSEL, aiDraftStage: 'Articles' },
      });
    const banner = child(fixture, MselAiBuildStub);

    expect(banner?.mselId()).toBe('msel-1');
    expect(banner?.stage()).toBe('Articles');
    expect(banner?.canEdit()).toBe(true);

    finished$.next('msel-2');
    expect(apis.msel.getMsel).toHaveBeenCalledTimes(1);
    expect(mselPageApi.getMselPages).not.toHaveBeenCalled();
    expect(playerApplicationApi.getApplicationsByMsel).not.toHaveBeenCalled();
    finished$.next('msel-1');
    expect(apis.msel.getMsel).toHaveBeenCalledTimes(2);
    expect(apis.scenarioEvent.getScenarioEventsByMsel).toHaveBeenCalledTimes(2);
    expect(mselPageApi.getMselPages).toHaveBeenCalledWith('msel-1');
    expect(playerApplicationApi.getApplicationsByMsel).toHaveBeenCalledWith(
      'msel-1',
    );
    expect(
      TestBed.inject(MselPageQuery)
        .getAll()
        .map((p) => p.name),
    ).toEqual(['Read-In']);
  });

  /**
   * Verifies: a build that finishes tells the tabs to load the scoring model it authored, and loads the Player applications
   * it added; one created after the page opened joins the MSEL's SignalR group.
   * Interacts with: MselAiBuildService.finished$ and created$ (stubs), MselDataService.scoringModelChanged$,
   * PlayerApplicationDataService.loadByMsel, SignalRService.selectMsel.
   * Data: msel-1 finishes; msel-1 is created.
   */
  it('loads what a finished build added and joins a created MSEL', async () => {
    const { finished$, created$ } = await renderMsel({ creating: true });
    const changed = vi.fn();
    TestBed.inject(MselDataService).scoringModelChanged$.subscribe(changed);
    const playerApps = vi
      .spyOn(TestBed.inject(PlayerApplicationDataService), 'loadByMsel')
      .mockImplementation(() => undefined);
    const select = TestBed.inject(SignalRService).selectMsel;

    created$.next({ requestedId: 'msel-1', mselId: 'msel-1' });
    expect(select).toHaveBeenCalledWith('msel-1');

    finished$.next('msel-1');
    expect(changed).toHaveBeenCalledWith('msel-1');
    expect(playerApps).toHaveBeenCalledWith('msel-1');
  });

  /**
   * Verifies: a MSEL still being created from its design is not loaded until it exists; then it is, and one created under
   * another id moves the page there.
   * Interacts with: MselAiBuildService.isCreating and created$ (stubs), the MSEL endpoints (stubs), the router.
   * Data: msel-1 being created; created as msel-1; a later create of msel-1 answered as msel-9.
   */
  it('waits for a MSEL being created before loading it', async () => {
    const { apis, created$ } = await renderMsel({ creating: true });
    expect(apis.msel.getMsel).not.toHaveBeenCalled();

    created$.next({ requestedId: 'msel-2', mselId: 'msel-2' });
    expect(apis.msel.getMsel).not.toHaveBeenCalled();
    created$.next({ requestedId: 'msel-1', mselId: 'msel-1' });
    expect(apis.msel.getMsel).toHaveBeenCalledTimes(1);

    const navigate = vi
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    created$.next({ requestedId: 'msel-1', mselId: 'msel-9' });
    expect(navigate).toHaveBeenCalledWith([], {
      queryParams: { msel: 'msel-9' },
      queryParamsHandling: 'merge',
    });
    expect(TestBed.inject(SignalRService).selectMsel).toHaveBeenCalledWith(
      'msel-9',
    );
  });

  /**
   * Verifies: the Techniques tab gets the signed-in user's id, as every other tab does, so a MSEL's creator or
   * owner can edit its techniques; leaving the MSEL drops its technique pool and countermeasures.
   * Interacts with: the Techniques tab (stub), MselTechniqueDataService.unload, MselCountermeasureDataService.unload.
   * Data: loggedInUserId user-me.
   */
  it('gives the Techniques tab the user id and unloads its data on leaving', async () => {
    const { fixture } = await renderMsel();
    const pool = TestBed.inject(MselTechniqueDataService);
    const countermeasures = TestBed.inject(MselCountermeasureDataService);
    const unloadPool = vi.spyOn(pool, 'unload');
    const unloadCountermeasures = vi.spyOn(countermeasures, 'unload');

    await openTab('Techniques');

    expect(child(fixture, MselTechniquesStub)?.loggedInUserId()).toBe(
      'user-me',
    );
    fixture.destroy();
    expect(unloadPool).toHaveBeenCalled();
    expect(unloadCountermeasures).toHaveBeenCalled();
  });

  /**
   * Verifies: a change to another query parameter, such as the theme, does not load the open MSEL again.
   * Interacts with: the route's queryParamMap (stub), the MSEL endpoints (stubs).
   * Data: msel=msel-1, then msel=msel-1 with theme=dark.
   */
  it('keeps the loaded MSEL when another query parameter changes', async () => {
    const { apis, setQueryParams } = await renderMsel();

    setQueryParams({ msel: 'msel-1', theme: 'dark' });

    expect(apis.msel.getMsel).toHaveBeenCalledTimes(1);
    expect(apis.move.getMovesByMsel).toHaveBeenCalledTimes(1);
    expect(apis.user.getMselUsers).toHaveBeenCalledTimes(1);
  });

  /**
   * Verifies: the MSEL's users load once with the MSEL, and again only when its contributor units change, not when a contributor row is merely updated.
   * Interacts with: UserService.getMselUsers (stub), real MselUnitDataService and MselUnitStore.
   * Data: one contributor unit; then the same row updated; then a second unit added.
   */
  it('reloads the MSEL users only when its contributors change', async () => {
    const contributor: MselUnit = {
      id: 'mu-1',
      mselId: 'msel-1',
      unitId: 'unit-1',
    };
    const { fixture, apis } = await renderMsel({ mselUnits: [contributor] });
    const mselUnitStore = fixture.debugElement.injector.get(MselUnitStore);

    expect(apis.user.getMselUsers).toHaveBeenCalledTimes(1);

    mselUnitStore.upsert('mu-1', { ...contributor, mselId: 'msel-1' });
    expect(apis.user.getMselUsers).toHaveBeenCalledTimes(1);

    mselUnitStore.upsert('mu-2', {
      id: 'mu-2',
      mselId: 'msel-1',
      unitId: 'unit-2',
    });
    expect(apis.user.getMselUsers).toHaveBeenCalledTimes(2);
    expect(apis.user.getMselUsers).toHaveBeenLastCalledWith('msel-1');
  });

  /**
   * Verifies: when the hub connection is replaced, the open MSEL and everything its tabs show load again, its
   * users once, and no second xAPI view is logged.
   * Interacts with: HubReconnectService.announceReconnected, the MSEL endpoints (stubs), XApiService.viewedMsel (stub).
   * Data: msel=msel-1 with one contributor unit.
   */
  it('reloads the MSEL when the hub connection is replaced', async () => {
    const { fixture, apis, xApi } = await renderMsel({
      mselUnits: [{ id: 'mu-1', mselId: 'msel-1', unitId: 'unit-1' }],
    });

    fixture.debugElement.injector
      .get(HubReconnectService)
      .announceReconnected();

    expect(apis.msel.getMsel).toHaveBeenCalledTimes(2);
    for (const endpoint of [
      apis.move.getMovesByMsel,
      apis.scenarioEvent.getScenarioEventsByMsel,
      apis.dataValue.getDataValuesByMsel,
      apis.mselUnit.getMselUnits,
      apis.user.getMselUsers,
    ]) {
      expect(endpoint).toHaveBeenCalledTimes(2);
      expect(endpoint).toHaveBeenLastCalledWith('msel-1');
    }
    expect(apis.unit.getUnits).toHaveBeenCalledTimes(2);
    expect(xApi.viewedMsel).toHaveBeenCalledTimes(1);
  });

  /**
   * Verifies: the integration tabs appear only for the integrations the MSEL uses.
   * Interacts with: MselComponent.getTabListItems, real MselQuery.
   * Data: an MSEL with Player, Gallery and CITE all off.
   */
  it('hides the tabs of integrations the MSEL does not use', async () => {
    await renderMsel({
      msel: { ...MSEL, usePlayer: false, useGallery: false, useCite: false },
    });

    expect(nav().getByText('Moves')).toBeInTheDocument();
    for (const tab of [
      'Player',
      'Gallery Cards',
      'Scoring Model',
      'Actions',
      'Duties',
    ]) {
      expect(nav().queryByText(tab)).not.toBeInTheDocument();
    }
  });

  /**
   * Verifies: a MSEL using CITE gets the Scoring Model, Actions and Duties tabs, in that order, and the Scoring Model tab opens its page with the user.
   * Interacts with: MselComponent.getTabListItems, the side navigation, MselScoringModelTabStub input.
   * Data: MSEL with CITE on.
   */
  it('offers the CITE tabs and opens the Scoring Model tab', async () => {
    const { fixture } = await renderMsel();

    const tabs = Array.from(
      document.querySelectorAll('mat-drawer mat-list mat-list-item'),
    ).map((item) => item.textContent.trim());
    expect(
      tabs.slice(
        tabs.indexOf('Scoring Model'),
        tabs.indexOf('Scoring Model') + 3,
      ),
    ).toEqual(['Scoring Model', 'Actions', 'Duties']);
    await openTab('Scoring Model');

    expect(child(fixture, MselScoringModelTabStub)?.loggedInUserId()).toBe(
      'user-me',
    );
  });

  /**
   * Verifies: the saved tab is reopened, unless it is no longer a tab (renamed from CITE Actions or CITE Duties) or this MSEL's settings hide it, when the Info tab opens and is saved instead of a blank page.
   * Interacts with: real UIDataService over localStorage, MselComponent.keepSelectedTabShown, child stubs.
   * Data: the saved tabs CITE Actions and CITE Duties; Gallery Cards on a MSEL without Gallery; Actions on a MSEL with CITE.
   */
  it.each([
    { saved: 'CITE Actions', msel: MSEL, opens: 'Info' },
    { saved: 'CITE Duties', msel: MSEL, opens: 'Info' },
    {
      saved: 'Gallery Cards',
      msel: { ...MSEL, useGallery: false },
      opens: 'Info',
    },
    { saved: 'Actions', msel: MSEL, opens: 'Actions' },
  ])('reopens a saved $saved tab as $opens', async ({ saved, msel, opens }) => {
    localStorage.setItem('uiState', JSON.stringify({ selectedMselTab: saved }));

    const { fixture } = await renderMsel({ msel });

    expect(fixture.componentInstance.selectedTab).toBe(opens);
    expect(
      opens === 'Info'
        ? child(fixture, MselInfoStub)
        : child(fixture, CiteActionListStub),
    ).toBeDefined();
    expect(JSON.parse(localStorage.getItem('uiState')).selectedMselTab).toBe(
      opens,
    );
  });

  /**
   * Verifies: a saved Player Apps tab, the Player tab's old name, opens the Player tab with the user, and is saved under its new name.
   * Interacts with: real UIDataService over localStorage, MselPlayerTabStub input.
   * Data: the saved tab Player Apps; a MSEL using Player.
   */
  it('reopens a saved Player Apps tab as the Player tab', async () => {
    localStorage.setItem(
      'uiState',
      JSON.stringify({ selectedMselTab: 'Player Apps' }),
    );

    const { fixture } = await renderMsel();

    expect(fixture.componentInstance.selectedTab).toBe('Player');
    expect(child(fixture, MselPlayerTabStub)?.loggedInUserId()).toBe('user-me');
    expect(JSON.parse(localStorage.getItem('uiState')).selectedMselTab).toBe(
      'Player',
    );
  });

  /**
   * Verifies: the Info page's Open the Scoring Model tab request opens that tab, through the same change as a click on the rail.
   * Interacts with: MselInfoStub openTab, MselComponent.tabChange, real UIDataService.
   * Data: MSEL with CITE on; the Info tab open.
   */
  it('opens the tab the Info page asks for', async () => {
    const { fixture } = await renderMsel();

    child(fixture, MselInfoStub).openTab.emit('Scoring Model');
    fixture.detectChanges();

    expect(child(fixture, MselScoringModelTabStub)).toBeDefined();
    expect(child(fixture, MselInfoStub)).toBeUndefined();
    expect(JSON.parse(localStorage.getItem('uiState')).selectedMselTab).toBe(
      'Scoring Model',
    );
  });

  /**
   * Verifies: each editing tab receives canEditMsel, as true when granted and false when not.
   * Interacts with: the side navigation, child stubs' inputs.
   * Data: canEditMsel true and false; one row per tab.
   */
  it.each(
    EDIT_TABS.flatMap((t) =>
      [true, false].map((canEditMsel) => ({ ...t, canEditMsel })),
    ),
  )(
    '$tab gets canEditMsel $canEditMsel',
    async ({ tab, read, canEditMsel }) => {
      const { fixture } = await renderMsel({ canEditMsel });

      await openTab(tab);

      expect(read(fixture)).toBe(canEditMsel);
    },
  );

  /**
   * Verifies: the Assessor View tab receives canEditCheckboxes, true and false.
   * Interacts with: the side navigation, AssessorViewStub input.
   * Data: canEditCheckboxes true and false.
   */
  it.each([true, false])(
    'passes canEditCheckboxes %s to the Assessor View',
    async (canEditCheckboxes) => {
      const { fixture } = await renderMsel({ canEditCheckboxes });

      await openTab('Assessor View');

      expect(child(fixture, AssessorViewStub)?.canEditCheckboxes()).toBe(
        canEditCheckboxes,
      );
    },
  );

  /**
   * Verifies: the Facilitator View tab is offered to the roles that can open the view, and passes whether the user may act;
   * opening it reads the MSEL's tasks, exercise runs and position.
   * Interacts with: MselComponent.getTabListItems, updateFacilitatorAccess, FacilitatorViewStub input, the automation and
   * execution endpoints (stubs).
   * Data: the user holds one MSEL role per row; no system permission but UseAi.
   */
  it.each([
    { role: MselRole.Facilitator, canFacilitate: true },
    { role: MselRole.Owner, canFacilitate: true },
    { role: MselRole.Editor, canFacilitate: false },
    { role: MselRole.Approver, canFacilitate: false },
  ])(
    'offers the Facilitator View to a $role, canFacilitate $canFacilitate',
    async ({ role, canFacilitate }) => {
      const { fixture, automationApi, executionApi } = await renderMsel({
        userMselRoles: [
          { id: 'umr-1', userId: 'user-me', mselId: 'msel-1', role },
        ],
      });
      await fixture.whenStable();
      fixture.detectChanges();

      await openTab('Facilitator View');

      expect(child(fixture, FacilitatorViewStub)?.canFacilitate()).toBe(
        canFacilitate,
      );
      expect(automationApi.getAutomationTasksByMsel).toHaveBeenCalledWith(
        'msel-1',
      );
      expect(automationApi.getAutomationRunsByMsel).toHaveBeenCalledWith(
        'msel-1',
        AutomationRunKind.Exercise,
      );
      expect(executionApi.getMselExecution).toHaveBeenCalledWith('msel-1');
    },
  );

  /**
   * Verifies: an Evaluator, a Viewer and a Move Editor are not offered the Facilitator View tab.
   * Interacts with: MselComponent.getTabListItems.
   * Data: one MSEL role per row; no system permission but UseAi.
   */
  it.each([MselRole.Evaluator, MselRole.Viewer, MselRole.MoveEditor])(
    'hides the Facilitator View from a %s',
    async (role) => {
      const { fixture } = await renderMsel({
        userMselRoles: [
          { id: 'umr-1', userId: 'user-me', mselId: 'msel-1', role },
        ],
      });
      await fixture.whenStable();
      fixture.detectChanges();

      expect(nav().queryByText('Facilitator View')).not.toBeInTheDocument();
      expect(nav().getByText('Assessor View')).toBeInTheDocument();
    },
  );

  /**
   * Verifies: with canAccessAdminSection the navigation offers Administration, which opens /admin with the return URL.
   * Interacts with: Router.navigate (spy).
   * Data: canAccessAdminSection true.
   */
  it('offers Administration with canAccessAdminSection', async () => {
    await renderMsel({ canAccessAdminSection: true });
    const navigate = vi
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Administration' }));

    expect(navigate).toHaveBeenCalledWith(['/admin'], {
      queryParams: { returnUrl: '/' },
    });
  });

  /**
   * Verifies: without canAccessAdminSection there is no Administration button.
   * Interacts with: MselComponent template.
   * Data: canAccessAdminSection false; canEditMsel true (near miss: an MSEL editor without admin access).
   */
  it('hides Administration without canAccessAdminSection', async () => {
    await renderMsel({ canAccessAdminSection: false, canEditMsel: true });

    expect(
      screen.queryByRole('button', { name: 'Administration' }),
    ).not.toBeInTheDocument();
  });

  /**
   * Verifies: an MSEL editor gets Ask AI, which opens the assistant panel for this MSEL beside the tabs, and the panel closes itself.
   * Interacts with: the Ask AI button, MselAssistantStub mselId and closePanel.
   * Data: canEditMsel true; MSEL msel-1.
   */
  it('opens and closes Ask AI for an editor', async () => {
    const { fixture } = await renderMsel({ canEditMsel: true });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Ask AI' }));
    const panel = child(fixture, MselAssistantStub);
    expect(panel.mselId()).toBe('msel-1');
    panel.closePanel.emit();
    fixture.detectChanges();

    expect(child(fixture, MselAssistantStub)).toBeUndefined();
  });

  /**
   * Verifies: the open Ask AI panel has a drag handle on its left edge, and the panel is as wide as the component says.
   * Interacts with: MselComponent template, the resize handle.
   * Data: canEditMsel true; the panel opened.
   */
  it('gives the open Ask AI panel a resize handle', async () => {
    localStorage.removeItem('blueprint.askAiPanelWidth');
    const { fixture } = await renderMsel({ canEditMsel: true });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Ask AI' }));
    fixture.detectChanges();

    expect(
      screen.getByRole('separator', { name: 'Resize the Ask AI panel' }),
    ).toBeInTheDocument();
    const drawer = (
      fixture.nativeElement as HTMLElement
    ).querySelector<HTMLElement>('.assistant-drawer');
    expect(drawer?.style.width).toBe('420px');
  });

  /**
   * Verifies: dragging the panel's edge sets its width within what the window allows, and the width is remembered.
   * Interacts with: the component's resize handlers, localStorage.
   * Data: widths below the minimum, in range and above 80% of the window.
   */
  it('resizes the Ask AI panel within limits and remembers the width', async () => {
    localStorage.removeItem('blueprint.askAiPanelWidth');
    const { fixture } = await renderMsel({ canEditMsel: true });
    const msel = fixture.componentInstance;
    const max = Math.floor(window.innerWidth * 0.8);

    expect(msel.assistantWidth).toBe(420);
    msel.assistantResizing({ rectangle: { width: 100 } });
    expect(msel.assistantWidth).toBe(320);
    msel.assistantResizing({ rectangle: { width: 100000 } });
    expect(msel.assistantWidth).toBe(max);

    msel.assistantResizeEnd({ rectangle: { width: 500 } });
    expect(localStorage.getItem('blueprint.askAiPanelWidth')).toBe(
      String(Math.min(500, max)),
    );
  });

  /**
   * Verifies: without canEditMsel there is no Ask AI button and no panel.
   * Interacts with: MselComponent template.
   * Data: canEditMsel false.
   */
  it('hides Ask AI without canEditMsel', async () => {
    const { fixture } = await renderMsel({ canEditMsel: false });

    expect(
      screen.queryByRole('button', { name: 'Ask AI' }),
    ).not.toBeInTheDocument();
    expect(child(fixture, MselAssistantStub)).toBeUndefined();
  });

  /**
   * Verifies: the MSEL's own owner gets Ask AI and the AI build controls without EditMsels, as the API allows.
   * Interacts with: MselPlus.hasRole, the Ask AI button, the AI draft banner (stub).
   * Data: a MSEL created by the signed-in user, canEditMsel false.
   */
  /**
   * Verifies: a MSEL editor who is not its owner gets Ask AI, which the API allows them, but not the build's controls,
   * which the API leaves to owners and EditMsels.
   * Interacts with: MselPlus.hasRole, the Ask AI button, the AI draft banner (stub).
   * Data: the signed-in user is an Editor of a MSEL someone else created, canEditMsel false.
   */
  it('offers an editor Ask AI but not the build controls', async () => {
    const { fixture } = await renderMsel({
      canEditMsel: false,
      msel: {
        ...MSEL,
        aiDraftStage: 'Articles',
        userMselRoles: [
          { userId: 'user-me', mselId: 'msel-1', role: MselRole.Editor },
        ],
      },
    });

    expect(
      screen.getAllByRole('button', { name: 'Ask AI' }).length,
    ).toBeGreaterThan(0);
    expect(child(fixture, MselAiBuildStub)?.canEdit()).toBe(false);
    expect(child(fixture, MselAiBuildStub)?.canDiscard()).toBe(false);
  });

  it('offers Ask AI and the build to the MSEL owner without canEditMsel', async () => {
    const { fixture } = await renderMsel({
      canEditMsel: false,
      msel: { ...MSEL, createdBy: 'user-me', aiDraftStage: 'Articles' },
    });

    expect(
      screen.getAllByRole('button', { name: 'Ask AI' }).length,
    ).toBeGreaterThan(0);
    expect(child(fixture, MselAiBuildStub)?.canEdit()).toBe(true);
    expect(child(fixture, MselAiBuildStub)?.canDiscard()).toBe(true);
  });
});
