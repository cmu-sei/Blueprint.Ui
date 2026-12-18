// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Component, Type, input, output } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { of } from 'rxjs';
import { ComnAuthService } from '@cmusei/crucible-common';
import {
  CompetencyFramework,
  CompetencyFrameworkService,
  HealthCheckService,
  InjectType,
  InjectTypeService,
  SystemPermission,
  SystemPermissionsService,
  Unit,
  UnitService,
  User,
  UserService,
} from 'src/app/generated/blueprint.api';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { UIDataService } from 'src/app/data/ui/ui-data.service';
import {
  ApplicationArea,
  SignalRService,
} from 'src/app/services/signalr.service';
import { HubReconnectService } from 'src/app/services/hub-reconnect.service';
import { AdminContainerComponent } from './admin-container.component';
import { ApiStub } from 'src/app/test-utils/api-stub';
import { activatedRouteStub } from 'src/app/test-utils/activated-route';
import { renderComponent } from 'src/app/test-utils/render-component';
import { permissionApiStubs } from 'src/app/test-utils/mock-permission-data.service';
import { TopbarComponent } from '../../shared/top-bar/topbar.component';
import { AdminUnitsComponent } from '../admin-units/admin-units.component';
import { AdminUsersComponent } from '../admin-users/admin-users.component';
import { AdminRolesComponent } from '../admin-roles/admin-roles.component';
import { AdminGroupsComponent } from '../admin-groups/admin-groups.component';
import { DataFieldListComponent } from '../../data-field-list/data-field-list.component';
import { AdminInjectTypesComponent } from '../admin-inject-types/admin-inject-types.component';
import { AdminCompetencyFrameworksComponent } from '../admin-competency-frameworks/admin-competency-frameworks.component';
import { AdminProficiencyScalesComponent } from '../admin-proficiency-scales/admin-proficiency-scales.component';
import { AdminCatalogListComponent } from '../admin-catalog-list/admin-catalog-list.component';
import { OrganizationListComponent } from '../../organization-list/organization-list.component';
import { CardListComponent } from '../../card-list/card-list.component';
import { CiteActionListComponent } from '../../cite-action-list/cite-action-list.component';
import { CiteDutyListComponent } from '../../cite-duty-list/cite-duty-list.component';
import { PlayerApplicationListComponent } from '../../player-application-list/player-application-list.component';
import {
  captureUnhandledRejections,
  flush,
} from 'src/app/test-utils/unhandled-rx-errors';

@Component({ selector: 'app-topbar', template: '' })
class TopbarStub {
  readonly title = input<string>(undefined);
  readonly topbarView = input<string>(undefined);
  readonly urlNavigate = output<string>();
}
@Component({ selector: 'app-admin-units', template: '' })
class AdminUnitsStub {
  readonly canManage = input<boolean>(undefined);
}
@Component({ selector: 'app-admin-users', template: '' })
class AdminUsersStub {}
@Component({ selector: 'app-admin-roles', template: '' })
class AdminRolesStub {}
@Component({ selector: 'app-admin-groups', template: '' })
class AdminGroupsStub {}
@Component({ selector: 'app-data-field-list', template: '' })
class DataFieldListStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly showTemplates = input<boolean>(undefined);
}
@Component({ selector: 'app-admin-inject-types', template: '' })
class AdminInjectTypesStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly canEdit = input<boolean>(undefined);
}
@Component({ selector: 'app-admin-competency-frameworks', template: '' })
class AdminCompetencyFrameworksStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly canEdit = input<boolean>(undefined);
}
@Component({ selector: 'app-admin-proficiency-scales', template: '' })
class AdminProficiencyScalesStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly canEdit = input<boolean>(undefined);
}
@Component({ selector: 'app-admin-catalog-list', template: '' })
class AdminCatalogListStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly canEdit = input<boolean>(undefined);
}
@Component({ selector: 'app-organization-list', template: '' })
class OrganizationListStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly canEdit = input<boolean>(undefined);
  readonly showTemplates = input<boolean>(undefined);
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
  readonly showTemplates = input<boolean>(undefined);
}
@Component({ selector: 'app-cite-duty-list', template: '' })
class CiteDutyListStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly canEdit = input<boolean>(undefined);
  readonly showTemplates = input<boolean>(undefined);
}
@Component({ selector: 'app-player-application-list', template: '' })
class PlayerApplicationListStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly canEdit = input<boolean>(undefined);
  readonly showTemplates = input<boolean>(undefined);
}

async function renderAdmin(
  overrides: {
    permissions?: SystemPermission[];
    savedTab?: string;
    logout?: ComnAuthService['logout'];
  } = {},
) {
  const { permissions = [], savedTab } = overrides;
  if (savedTab) {
    localStorage.setItem(
      'uiState',
      JSON.stringify({ selectedAdminTab: savedTab }),
    );
  }
  const health = {
    getVersion: vi.fn(() => of('2.4.0+abc123')),
  } satisfies ApiStub<HealthCheckService>;
  const users = {
    getUsers: vi.fn(() => of<User[]>([])),
  } satisfies ApiStub<UserService>;
  const units = {
    getUnits: vi.fn(() => of<Unit[]>([])),
  } satisfies ApiStub<UnitService>;
  const injectTypes = {
    getInjectTypes: vi.fn(() => of<InjectType[]>([])),
  } satisfies ApiStub<InjectTypeService>;
  const frameworks = {
    getCompetencyFrameworks: vi.fn(() => of<CompetencyFramework[]>([])),
  } satisfies ApiStub<CompetencyFrameworkService>;
  const signalR: Pick<SignalRService, 'startConnection' | 'join' | 'leave'> = {
    startConnection: vi.fn(() => Promise.resolve()),
    join: vi.fn(),
    leave: vi.fn(),
  };
  // The data services read queryParamMap; the component reads ?returnUrl
  // from the (live) snapshot.
  const { route } = activatedRouteStub();
  // AdminContainerComponent loads the permissions itself in ngOnInit, so the
  // real service is provided over the stubbed endpoint, without priming it.
  const permissionApis = permissionApiStubs({ system: permissions });
  const auth: Pick<ComnAuthService, 'user$' | 'logout'> = {
    user$: of({
      profile: { sub: 'user-1', name: 'Alice Admin' },
    }) as ComnAuthService['user$'],
    logout: overrides.logout ?? vi.fn(() => Promise.resolve()),
  };

  const rendered = await renderComponent(AdminContainerComponent, {
    imports: [
      MatSidenavModule,
      MatToolbarModule,
      MatListModule,
      MatIconModule,
      MatButtonModule,
    ],
    childStubs: [
      { replace: TopbarComponent, with: TopbarStub },
      { replace: AdminUnitsComponent, with: AdminUnitsStub },
      { replace: AdminUsersComponent, with: AdminUsersStub },
      { replace: AdminRolesComponent, with: AdminRolesStub },
      { replace: AdminGroupsComponent, with: AdminGroupsStub },
      { replace: DataFieldListComponent, with: DataFieldListStub },
      { replace: AdminInjectTypesComponent, with: AdminInjectTypesStub },
      {
        replace: AdminCompetencyFrameworksComponent,
        with: AdminCompetencyFrameworksStub,
      },
      {
        replace: AdminProficiencyScalesComponent,
        with: AdminProficiencyScalesStub,
      },
      { replace: AdminCatalogListComponent, with: AdminCatalogListStub },
      { replace: OrganizationListComponent, with: OrganizationListStub },
      { replace: CardListComponent, with: CardListStub },
      { replace: CiteActionListComponent, with: CiteActionListStub },
      { replace: CiteDutyListComponent, with: CiteDutyListStub },
      {
        replace: PlayerApplicationListComponent,
        with: PlayerApplicationListStub,
      },
    ],
    providers: [
      {
        provide: SystemPermissionsService,
        useValue: permissionApis.systemPermissions,
      },
      PermissionDataService,
      { provide: HealthCheckService, useValue: health },
      { provide: UserService, useValue: users },
      { provide: UnitService, useValue: units },
      { provide: InjectTypeService, useValue: injectTypes },
      { provide: CompetencyFrameworkService, useValue: frameworks },
      { provide: SignalRService, useValue: signalR },
      { provide: ComnAuthService, useValue: auth },
      { provide: ActivatedRoute, useValue: route },
    ],
  });
  return { ...rendered, signalR, users, units, injectTypes, permissionApis };
}

const nav = () =>
  screen.getByRole('navigation', { name: 'Administration sections' });

// The View* permissions that open an admin section. Everything else is a near
// miss for "no sections".
const SECTION_VIEWS: SystemPermission[] = [
  SystemPermission.ViewUnits,
  SystemPermission.ViewDataFields,
  SystemPermission.ViewInjectTypes,
  SystemPermission.ViewCatalogs,
  SystemPermission.ViewOrganizations,
  SystemPermission.ViewGalleryCards,
  SystemPermission.ViewCiteActions,
  SystemPermission.ViewCiteDuties,
  SystemPermission.ViewPlayerApplications,
  SystemPermission.ViewCompetencyFrameworks,
  SystemPermission.ViewUsers,
  SystemPermission.ViewRoles,
  SystemPermission.ViewGroups,
];
const ALL_PERMISSIONS = Object.values(SystemPermission);
const MANAGE_PERMISSIONS = ALL_PERMISSIONS.filter((p) =>
  p.startsWith('Manage'),
);

// The rendered instance of a child stub, to read the inputs the container bound.
function child<T>(
  fixture: ComponentFixture<unknown>,
  stub: Type<T>,
): T | undefined {
  return fixture.debugElement.query(By.directive(stub))?.componentInstance;
}

describe('AdminContainerComponent', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  /**
   * Verifies: calling logout lets its rejected promise escape (current behavior).
   * Interacts with: ComnAuthService.logout, captureUnhandledRejections.
   * Data: logout rejects with a metadata request failure; no template calls this method.
   */
  it('leaves a rejected logout unhandled', async () => {
    const failure = new Error('signout metadata request failed');
    const rejections = captureUnhandledRejections();
    const { fixture } = await renderAdmin({
      logout: () => Promise.reject(failure),
    });

    fixture.componentInstance.logout();
    await flush();

    expect(rejections).toEqual([failure]);
  });

  /**
   * Verifies: without any section View permission the navigation lists no sections and no section is rendered, even with every Manage permission.
   * Interacts with: real PermissionDataService over SystemPermissionsService.getMySystemPermissions (stub), AdminContainerComponent template.
   * Data: every system permission except the section View permissions (near miss: Manage without View, ViewMsels).
   */
  it('shows no sections without a section View permission', async () => {
    const { fixture, permissionApis } = await renderAdmin({
      permissions: ALL_PERMISSIONS.filter((p) => !SECTION_VIEWS.includes(p)),
    });

    expect(
      permissionApis.systemPermissions.getMySystemPermissions,
    ).toHaveBeenCalledTimes(1);
    for (const label of [
      'Units',
      'Data Fields',
      'Inject Types',
      'Catalogs',
      'Organizations',
      'Gallery Cards',
      'CITE Actions',
      'CITE Duties',
      'Player Apps',
      'Competencies',
      'Proficiency Scales',
      'Techniques',
      'Users',
      'Roles',
      'Groups',
    ]) {
      expect(within(nav()).queryByText(label)).not.toBeInTheDocument();
    }
    expect(child(fixture, AdminUnitsStub)).toBeUndefined();
  });

  /**
   * Verifies: each View permission adds exactly its own section to the navigation.
   * Interacts with: real PermissionDataService (grants: one permission), AdminContainerComponent nav.
   * Data: each View* permission on its own, with the section label(s) it unlocks.
   */
  it.each([
    [SystemPermission.ViewUnits, ['Units']],
    [SystemPermission.ViewDataFields, ['Data Fields']],
    [SystemPermission.ViewInjectTypes, ['Inject Types']],
    [SystemPermission.ViewCatalogs, ['Catalogs']],
    [SystemPermission.ViewOrganizations, ['Organizations']],
    [SystemPermission.ViewGalleryCards, ['Gallery Cards']],
    [SystemPermission.ViewCiteActions, ['CITE Actions']],
    [SystemPermission.ViewCiteDuties, ['CITE Duties']],
    [SystemPermission.ViewPlayerApplications, ['Player Apps']],
    [
      SystemPermission.ViewCompetencyFrameworks,
      ['Competencies', 'Proficiency Scales', 'Techniques'],
    ],
    [SystemPermission.ViewUsers, ['Users']],
    [SystemPermission.ViewRoles, ['Roles']],
    [SystemPermission.ViewGroups, ['Groups']],
  ])('%s unlocks only its sections', async (permission, labels) => {
    await renderAdmin({ permissions: [permission] });
    const all = [
      'Units',
      'Data Fields',
      'Inject Types',
      'Catalogs',
      'Organizations',
      'Gallery Cards',
      'CITE Actions',
      'CITE Duties',
      'Player Apps',
      'Competencies',
      'Proficiency Scales',
      'Techniques',
      'Users',
      'Roles',
      'Groups',
    ];

    for (const label of all) {
      if (labels.includes(label)) {
        expect(within(nav()).getByText(label)).toBeInTheDocument();
      } else {
        expect(within(nav()).queryByText(label)).not.toBeInTheDocument();
      }
    }
  });

  /**
   * Verifies: choosing a section renders it, saves it as the admin tab, and passes the matching Manage permission down as canEdit.
   * Interacts with: real PermissionDataService (stubbed grants), real UIDataService, child stubs' inputs.
   * Data: ViewOrganizations + ManageOrganizations and ViewCatalogs (no ManageCatalogs).
   */
  it('renders the chosen section with its Manage permission', async () => {
    const { fixture } = await renderAdmin({
      permissions: [
        SystemPermission.ViewUnits,
        SystemPermission.ViewOrganizations,
        SystemPermission.ManageOrganizations,
        SystemPermission.ViewCatalogs,
      ],
    });
    const user = userEvent.setup();

    await user.click(within(nav()).getByText('Organizations'));
    const orgs = child(fixture, OrganizationListStub);
    expect(orgs.canEdit()).toBe(true);
    expect(orgs.showTemplates()).toBe(true);
    expect(orgs.loggedInUserId()).toBe('user-1');
    expect(child(fixture, AdminUnitsStub)).toBeUndefined();
    expect(TestBed.inject(UIDataService).getAdminTab()).toBe('Organizations');

    await user.click(within(nav()).getByText('Catalogs'));
    expect(child(fixture, AdminCatalogListStub).canEdit()).toBe(false);
    expect(child(fixture, OrganizationListStub)).toBeUndefined();
  });

  /**
   * Verifies: the Player Apps section shows the Player application list in template mode, with ManagePlayerApplications as canEdit.
   * Interacts with: real PermissionDataService (stubbed grants), the nav item click, PlayerApplicationListStub inputs.
   * Data: ViewPlayerApplications + ManagePlayerApplications.
   */
  it('opens Player Apps as the template list', async () => {
    const { fixture } = await renderAdmin({
      permissions: [
        SystemPermission.ViewPlayerApplications,
        SystemPermission.ManagePlayerApplications,
      ],
    });
    const user = userEvent.setup();

    await user.click(within(nav()).getByText('Player Apps'));

    const list = child(fixture, PlayerApplicationListStub);
    expect(list.showTemplates()).toBe(true);
    expect(list.canEdit()).toBe(true);
    expect(list.loggedInUserId()).toBe('user-1');
  });

  // Each section that passes a Manage permission down to its child, with the
  // nav label, the permissions, and how to read the bound input off the stub.
  const MANAGED_SECTIONS = [
    {
      label: 'Units',
      view: SystemPermission.ViewUnits,
      manage: SystemPermission.ManageUnits,
      gate: (f: ComponentFixture<unknown>) =>
        child(f, AdminUnitsStub)?.canManage(),
    },
    {
      label: 'Inject Types',
      view: SystemPermission.ViewInjectTypes,
      manage: SystemPermission.ManageInjectTypes,
      gate: (f: ComponentFixture<unknown>) =>
        child(f, AdminInjectTypesStub)?.canEdit(),
    },
    {
      label: 'Competencies',
      view: SystemPermission.ViewCompetencyFrameworks,
      manage: SystemPermission.ManageCompetencyFrameworks,
      gate: (f: ComponentFixture<unknown>) =>
        child(f, AdminCompetencyFrameworksStub)?.canEdit(),
    },
    {
      label: 'Proficiency Scales',
      view: SystemPermission.ViewCompetencyFrameworks,
      manage: SystemPermission.ManageCompetencyFrameworks,
      gate: (f: ComponentFixture<unknown>) =>
        child(f, AdminProficiencyScalesStub)?.canEdit(),
    },
    {
      label: 'Catalogs',
      view: SystemPermission.ViewCatalogs,
      manage: SystemPermission.ManageCatalogs,
      gate: (f: ComponentFixture<unknown>) =>
        child(f, AdminCatalogListStub)?.canEdit(),
    },
    {
      label: 'Organizations',
      view: SystemPermission.ViewOrganizations,
      manage: SystemPermission.ManageOrganizations,
      gate: (f: ComponentFixture<unknown>) =>
        child(f, OrganizationListStub)?.canEdit(),
    },
    {
      label: 'Gallery Cards',
      view: SystemPermission.ViewGalleryCards,
      manage: SystemPermission.ManageGalleryCards,
      gate: (f: ComponentFixture<unknown>) => child(f, CardListStub)?.canEdit(),
    },
    {
      label: 'CITE Actions',
      view: SystemPermission.ViewCiteActions,
      manage: SystemPermission.ManageCiteActions,
      gate: (f: ComponentFixture<unknown>) =>
        child(f, CiteActionListStub)?.canEdit(),
    },
    {
      label: 'CITE Duties',
      view: SystemPermission.ViewCiteDuties,
      manage: SystemPermission.ManageCiteDuties,
      gate: (f: ComponentFixture<unknown>) =>
        child(f, CiteDutyListStub)?.canEdit(),
    },
    {
      label: 'Player Apps',
      view: SystemPermission.ViewPlayerApplications,
      manage: SystemPermission.ManagePlayerApplications,
      gate: (f: ComponentFixture<unknown>) =>
        child(f, PlayerApplicationListStub)?.canEdit(),
    },
  ];

  /**
   * Verifies: opening a section from the navigation passes its Manage permission to the child as true when granted, and as false when only other Manage permissions are.
   * Interacts with: real PermissionDataService (stubbed grants), the nav item click, the child stub's canEdit / canManage input.
   * Data: the section's View permission plus its own Manage permission (allowed), or plus every other Manage permission (near miss).
   */
  it.each(
    MANAGED_SECTIONS.flatMap((section) => [
      {
        ...section,
        granted: true,
        permissions: [section.view, section.manage],
      },
      {
        ...section,
        granted: false,
        permissions: [
          section.view,
          ...MANAGE_PERMISSIONS.filter((p) => p !== section.manage),
        ],
      },
    ]),
  )(
    '$label passes its Manage permission down (granted: $granted)',
    async ({ label, granted, permissions, gate }) => {
      const { fixture } = await renderAdmin({ permissions });
      const user = userEvent.setup();

      await user.click(within(nav()).getByText(label));

      expect(gate(fixture)).toBe(granted);
    },
  );

  /**
   * Verifies: the Units section opens by default and receives canManage from ManageUnits; units are loaded once the user may see any admin section.
   * Interacts with: real PermissionDataService (stubbed grants), UnitService.getUnits (stub), AdminUnitsStub input.
   * Data: ViewUnits + ManageUnits; no saved tab.
   */
  it('opens Units by default and loads units', async () => {
    const { fixture, units } = await renderAdmin({
      permissions: [SystemPermission.ViewUnits, SystemPermission.ManageUnits],
    });

    expect(child(fixture, AdminUnitsStub).canManage()).toBe(true);
    expect(units.getUnits).toHaveBeenCalledTimes(1);
  });

  /**
   * Verifies: when the hub connection is replaced, the users, units and inject types the sections share load again.
   * Interacts with: HubReconnectService.announceReconnected, UserService.getUsers, UnitService.getUnits and
   * InjectTypeService.getInjectTypes (stubs).
   * Data: ViewUnits and ViewUsers.
   */
  it('reloads the shared admin data when the hub connection is replaced', async () => {
    const { users, units, injectTypes } = await renderAdmin({
      permissions: [SystemPermission.ViewUnits, SystemPermission.ViewUsers],
    });

    TestBed.inject(HubReconnectService).announceReconnected();

    expect(users.getUsers).toHaveBeenCalledTimes(2);
    expect(units.getUnits).toHaveBeenCalledTimes(2);
    expect(injectTypes.getInjectTypes).toHaveBeenCalledTimes(2);
  });

  /**
   * Verifies: an admin who may not list users never asks for them, on load or after a reconnect, since GET
   * users would refuse them and the error would reach the user.
   * Interacts with: real PermissionDataService (grants: ViewUnits), HubReconnectService, UserService.getUsers (stub).
   * Data: ViewUnits only.
   */
  it('does not load the users for an admin who may not list them', async () => {
    const { users } = await renderAdmin({
      permissions: [SystemPermission.ViewUnits],
    });

    TestBed.inject(HubReconnectService).announceReconnected();

    expect(users.getUsers).not.toHaveBeenCalled();
  });

  /**
   * Verifies: a user whose only admin permission is ViewGalleryCards still loads the units, since that section is one the page opens.
   * Interacts with: real PermissionDataService (grants: ViewGalleryCards), UnitService.getUnits (stub).
   * Data: ViewGalleryCards only.
   */
  it('loads units for a ViewGalleryCards-only user', async () => {
    const { units } = await renderAdmin({
      permissions: [SystemPermission.ViewGalleryCards],
    });

    expect(units.getUnits).toHaveBeenCalledTimes(1);
  });

  /**
   * Verifies: a user who cannot view Units still lands on the Units tab, so the main area is empty until they pick a section.
   * Interacts with: real PermissionDataService (grants: ViewUsers only), real UIDataService.
   * Data: ViewUsers only; no saved tab.
   */
  it('defaults to the Units tab even without ViewUnits', async () => {
    const { fixture } = await renderAdmin({
      permissions: [SystemPermission.ViewUsers],
    });

    expect(TestBed.inject(UIDataService).getAdminTab()).toBe('Units');
    expect(child(fixture, AdminUsersStub)).toBeUndefined();
    expect(child(fixture, AdminUnitsStub)).toBeUndefined();
  });

  /**
   * Verifies: a saved admin tab is restored on load.
   * Interacts with: real UIDataService (localStorage), real PermissionDataService (stubbed grants).
   * Data: saved tab "Groups"; ViewGroups granted.
   */
  it('restores the saved tab', async () => {
    const { fixture } = await renderAdmin({
      permissions: [SystemPermission.ViewGroups],
      savedTab: 'Groups',
    });

    expect(child(fixture, AdminGroupsStub)).toBeDefined();
  });

  /**
   * Verifies: the container joins the admin SignalR area on init, leaves it on destroy, and shows the API version without its build suffix.
   * Interacts with: SignalRService (stub), HealthCheckService.getVersion (stub).
   * Data: API version "2.4.0+abc123".
   */
  it('joins the admin hub and shows the API version', async () => {
    const { fixture, signalR } = await renderAdmin({
      permissions: [SystemPermission.ViewUnits],
    });
    await fixture.whenStable();

    expect(signalR.startConnection).toHaveBeenCalledWith(ApplicationArea.admin);
    expect(signalR.join).toHaveBeenCalled();
    expect(screen.getByText(/API 2\.4\.0$/)).toBeInTheDocument();

    fixture.destroy();
    expect(signalR.leave).toHaveBeenCalled();
  });

  /**
   * Verifies: clicking the Exit Administration header returns to the returnUrl (the root when none is given).
   * Interacts with: Router.navigateByUrl (spy), mat-toolbar click handler.
   * Data: no returnUrl query param.
   */
  it('exits administration to the return URL', async () => {
    await renderAdmin({ permissions: [SystemPermission.ViewUnits] });
    const navigateByUrl = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);
    const user = userEvent.setup();

    await user.click(within(nav()).getByText('Administration'));

    expect(navigateByUrl).toHaveBeenCalledWith('/');
  });
});
