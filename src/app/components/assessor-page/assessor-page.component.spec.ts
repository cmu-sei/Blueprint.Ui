// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect } from 'vitest';
import { Component, input, output } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Params } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { screen } from '@testing-library/angular';
import { of } from 'rxjs';
import { ComnAuthService, Theme } from '@cmusei/crucible-common';
import {
  Msel,
  MselRole,
  SystemPermission,
  SystemPermissionsService,
  UserMselRole,
} from 'src/app/generated/blueprint.api';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { AssessorPageComponent } from './assessor-page.component';
import { MselStore } from 'src/app/data/msel/msel.store';
import { activatedRouteStub } from 'src/app/test-utils/activated-route';
import { renderComponent } from 'src/app/test-utils/render-component';
import { permissionApiStubs } from 'src/app/test-utils/mock-permission-data.service';
import {
  mselLoadApiProviders,
  mselLoadApiStubs,
} from 'src/app/test-utils/msel-load-api-stubs';
import { TopbarComponent } from '../shared/top-bar/topbar.component';
import { AssessorViewComponent } from '../assessor-view/assessor-view.component';
import { AssessComponent } from '../landing/assess/assess.component';

@Component({ selector: 'app-assess', template: '' })
class AssessStub {}

@Component({ selector: 'app-topbar', template: '' })
class TopbarStub {
  readonly title = input<string>(undefined);
  readonly topbarView = input<unknown>(undefined);
  readonly imageFilePath = input<string>(undefined);
  readonly urlNavigate = output<string>();
}
@Component({ selector: 'app-assessor-view', template: '' })
class AssessorViewStub {
  readonly loggedInUserId = input<string>(undefined);
  readonly userTheme = input<Theme>(undefined);
  readonly canEditCheckboxes = input<boolean>(undefined);
  readonly standalone = input<boolean>(undefined);
  readonly canChooseFields = input<boolean>(undefined);
}

const ME = 'user-me';
const ALL_BUT_VIEW_MSELS = Object.values(SystemPermission).filter(
  (p) => p !== SystemPermission.ViewMsels,
);

function roles(...list: MselRole[]): UserMselRole[] {
  return list.map((role, i) => ({
    id: `umr-${i}`,
    userId: ME,
    mselId: 'msel-1',
    role,
  }));
}

async function renderAssessorPage(
  overrides: {
    permissions?: SystemPermission[];
    myRoles?: UserMselRole[];
    createdBy?: string;
    queryParams?: Params;
    isTemplate?: boolean;
  } = {},
) {
  const {
    permissions = [],
    myRoles = [],
    createdBy = 'someone-else',
    queryParams = { msel: 'msel-1' },
  } = overrides;
  const msel: Msel = {
    id: 'msel-1',
    name: 'Exercise Alpha',
    createdBy,
    userMselRoles: myRoles,
    isTemplate: overrides.isTemplate ?? false,
  };
  const apis = mselLoadApiStubs({ msel, userMselRoles: myRoles });
  // AssessorPageComponent loads the permissions itself in ngOnInit, so the
  // real service is provided over the stubbed endpoint, without priming it.
  const permissionApis = permissionApiStubs({ system: permissions });
  const { route, setQueryParams } = activatedRouteStub(queryParams);
  const rendered = await renderComponent(AssessorPageComponent, {
    imports: [MatIconModule],
    childStubs: [
      { replace: TopbarComponent, with: TopbarStub },
      { replace: AssessorViewComponent, with: AssessorViewStub },
      { replace: AssessComponent, with: AssessStub },
    ],
    providers: [
      ...mselLoadApiProviders(apis),
      {
        provide: SystemPermissionsService,
        useValue: permissionApis.systemPermissions,
      },
      PermissionDataService,
      { provide: ActivatedRoute, useValue: route },
      {
        provide: ComnAuthService,
        useValue: { user$: of({ profile: { sub: ME, name: 'Me' } }) } as Pick<
          ComnAuthService,
          'user$'
        >,
      },
    ],
  });
  rendered.fixture.detectChanges();
  return { ...rendered, apis, setQueryParams };
}

function assessorView(
  fixture: ComponentFixture<unknown>,
): AssessorViewStub | undefined {
  return fixture.debugElement.query(By.directive(AssessorViewStub))
    ?.componentInstance;
}

describe('AssessorPageComponent', () => {
  /**
   * Verifies: the page loads the MSEL and its user roles, and with ViewMsels and EditMsels shows the assessor view with checkbox editing.
   * Interacts with: the MSEL endpoints (stubs), real PermissionDataService over SystemPermissionsService (stub), AssessorViewStub input.
   * Data: msel=msel-1; ViewMsels and EditMsels; no MSEL role.
   */
  it('lets ViewMsels and EditMsels edit the assessor checkboxes', async () => {
    const { fixture, apis } = await renderAssessorPage({
      permissions: [SystemPermission.ViewMsels, SystemPermission.EditMsels],
    });

    expect(apis.msel.getMsel).toHaveBeenCalledWith('msel-1');
    expect(apis.userMselRole.getUserMselRolesByMsel).toHaveBeenCalledWith(
      'msel-1',
    );
    expect(assessorView(fixture)?.canEditCheckboxes()).toBe(true);
    expect(assessorView(fixture)?.loggedInUserId()).toBe(ME);
  });

  /**
   * Verifies: with ViewMsels but not EditMsels the assessor view opens read-only.
   * Interacts with: AssessorPageComponent.updateRolePermissions, AssessorViewStub input.
   * Data: every permission but EditMsels (near miss, CreateMsels included); no MSEL role.
   */
  it('opens read-only with ViewMsels but not EditMsels', async () => {
    const { fixture } = await renderAssessorPage({
      permissions: Object.values(SystemPermission).filter(
        (p) => p !== SystemPermission.EditMsels,
      ),
    });

    expect(screen.queryByText('Access Denied')).not.toBeInTheDocument();
    expect(assessorView(fixture)?.canEditCheckboxes()).toBe(false);
  });

  /**
   * Verifies: the MSEL role decides access: Owner and Evaluator may view and edit, Editor and Approver may only view.
   * Interacts with: AssessorPageComponent.updateRolePermissions, real UserMselRoleQuery, AssessorViewStub input.
   * Data: no system permission; one MSEL role per row.
   */
  it.each([
    { role: MselRole.Owner, canEditCheckboxes: true },
    { role: MselRole.Evaluator, canEditCheckboxes: true },
    { role: MselRole.Editor, canEditCheckboxes: false },
    { role: MselRole.Approver, canEditCheckboxes: false },
  ])(
    'shows the assessor view to a $role with canEditCheckboxes $canEditCheckboxes',
    async ({ role, canEditCheckboxes }) => {
      const { fixture } = await renderAssessorPage({ myRoles: roles(role) });

      expect(screen.queryByText('Access Denied')).not.toBeInTheDocument();
      expect(assessorView(fixture)?.canEditCheckboxes()).toBe(
        canEditCheckboxes,
      );
    },
  );

  /**
   * Verifies: the page shows the view standalone, and offers choosing its data fields only to those the API lets change them:
   * EditMsels, the MSEL's creator, or an Owner or Editor. ViewMsels alone, an Approver and an Evaluator are near misses.
   * Interacts with: AssessorPageComponent.updateRolePermissions, AssessorViewStub inputs.
   * Data: one row per case; the MSEL is created by someone else unless the row says so.
   */
  it.each([
    {
      label: 'an Owner',
      myRoles: roles(MselRole.Owner),
      permissions: [],
      createdBy: 'someone-else',
      canChooseFields: true,
    },
    {
      label: 'an Editor',
      myRoles: roles(MselRole.Editor),
      permissions: [],
      createdBy: 'someone-else',
      canChooseFields: true,
    },
    {
      label: 'an Approver',
      myRoles: roles(MselRole.Approver),
      permissions: [],
      createdBy: 'someone-else',
      canChooseFields: false,
    },
    {
      label: 'an Evaluator',
      myRoles: roles(MselRole.Evaluator),
      permissions: [],
      createdBy: 'someone-else',
      canChooseFields: false,
    },
    {
      label: 'an Evaluator with EditMsels',
      myRoles: roles(MselRole.Evaluator),
      permissions: [SystemPermission.EditMsels],
      createdBy: 'someone-else',
      canChooseFields: true,
    },
    {
      label: 'an Evaluator who created the MSEL',
      myRoles: roles(MselRole.Evaluator),
      permissions: [],
      createdBy: ME,
      canChooseFields: true,
    },
    {
      label: 'a ViewMsels holder with no role',
      myRoles: [],
      permissions: [SystemPermission.ViewMsels],
      createdBy: 'someone-else',
      canChooseFields: false,
    },
  ])(
    'lets $label choose the assessor fields: $canChooseFields',
    async ({ myRoles, permissions, createdBy, canChooseFields }) => {
      const { fixture } = await renderAssessorPage({
        myRoles,
        permissions,
        createdBy,
      });

      expect(assessorView(fixture)?.standalone()).toBe(true);
      expect(assessorView(fixture)?.canChooseFields()).toBe(canChooseFields);
    },
  );

  /**
   * Verifies: a Viewer or Move Editor without ViewMsels is denied the assessor page.
   * Interacts with: AssessorPageComponent.updateRolePermissions, AssessorPageComponent template.
   * Data: every permission but ViewMsels (near miss, CreateMsels included); MSEL role Viewer, or MoveEditor.
   */
  it.each([MselRole.Viewer, MselRole.MoveEditor])(
    'denies the assessor page to a %s without ViewMsels',
    async (role) => {
      const { fixture } = await renderAssessorPage({
        permissions: ALL_BUT_VIEW_MSELS,
        myRoles: roles(role),
      });

      expect(
        screen.getByRole('heading', { name: 'Access Denied' }),
      ).toBeInTheDocument();
      expect(assessorView(fixture)).toBeUndefined();
    },
  );

  /**
   * Verifies: a user holding several roles on the MSEL gets the access of the strongest one, so a Viewer who is also an Evaluator can assess.
   * Interacts with: AssessorPageComponent.updateRolePermissions (every role row counts).
   * Data: no system permission; Viewer then Evaluator rows for the user.
   */
  it('lets a Viewer who is also an Evaluator assess', async () => {
    const { fixture } = await renderAssessorPage({
      myRoles: roles(MselRole.Viewer, MselRole.Evaluator),
      createdBy: 'someone-else',
    });

    expect(screen.queryByText('Access Denied')).not.toBeInTheDocument();
    expect(assessorView(fixture)?.canEditCheckboxes()).toBe(true);
  });

  /**
   * Verifies: a template is not an event to assess, so its Owner can view its assessor page but not check its Checkbox fields,
   * the same rule the Assess list uses to leave templates out.
   * Interacts with: AssessorPageComponent.updateRolePermissions, canAssess and canViewAssessor.
   * Data: no system permission; the Owner role on a template.
   */
  it('makes a template read-only for its Owner', async () => {
    const { fixture } = await renderAssessorPage({
      myRoles: roles(MselRole.Owner),
      isTemplate: true,
    });

    expect(screen.queryByText('Access Denied')).not.toBeInTheDocument();
    expect(assessorView(fixture)?.canEditCheckboxes()).toBe(false);
  });

  /**
   * Verifies: the MSEL's creator without a role row is its Owner, as the Assess list and the MSEL endpoints count
   * them, so they can view and assess; the roles endpoint lists only stored rows, which leave the creator out.
   * Interacts with: AssessorPageComponent.updateRolePermissions.
   * Data: no system permission; createdBy the user with no role row.
   */
  it('lets the MSEL creator without a role row assess', async () => {
    const { fixture } = await renderAssessorPage({
      myRoles: [],
      createdBy: ME,
    });

    expect(screen.queryByText('Access Denied')).not.toBeInTheDocument();
    expect(assessorView(fixture)?.canEditCheckboxes()).toBe(true);
  });

  /**
   * Verifies: without an msel query parameter the page offers the Assess list instead of a blank page, and loads no MSEL.
   * Interacts with: AssessStub (in place of AssessComponent), the MSEL endpoints (stubs, not called).
   * Data: no query parameters; ViewMsels.
   */
  it('offers the Assess list when no event is chosen', async () => {
    const { fixture, apis } = await renderAssessorPage({
      permissions: [SystemPermission.ViewMsels],
      queryParams: {},
    });

    expect(fixture.debugElement.query(By.directive(AssessStub))).not.toBeNull();
    expect(assessorView(fixture)).toBeUndefined();
    expect(apis.msel.getMsel).not.toHaveBeenCalled();
  });

  /**
   * Verifies: the list's browser tab is titled Assess Events, like the dashboard card, so it can be told from the other
   * pages' tabs; an open MSEL's tab names the MSEL, and going back to the list titles the tab Assess Events again.
   * Interacts with: Title (document.title), ActivatedRoute query parameters (stub), the MSEL endpoints (stubs).
   * Data: msel=msel-1 (Exercise Alpha), then no msel parameter; ViewMsels.
   */
  it('titles the tab for the list and for the open event', async () => {
    const { fixture, setQueryParams } = await renderAssessorPage({
      permissions: [SystemPermission.ViewMsels],
    });
    await fixture.whenStable();
    // the test settings have no AppTitle, so the page's fallback prefixes the name
    expect(document.title).toBe('Set AppTitle in Settings - Exercise Alpha');

    setQueryParams({});
    fixture.detectChanges();
    expect(document.title).toBe('Assess Events');
  });

  /**
   * Verifies: opened with no event chosen, the tab is titled Assess Events.
   * Interacts with: Title (document.title).
   * Data: no query parameters.
   */
  it('titles the list tab Assess Events', async () => {
    await renderAssessorPage({ queryParams: {} });
    expect(document.title).toBe('Assess Events');
  });

  /**
   * Verifies: opening an MSEL the store already holds titles the tab with it straight away, without waiting for another
   * emission.
   * Interacts with: Title (document.title), the real MselStore, ActivatedRoute query parameters (stub).
   * Data: the list, then msel=msel-1, which the store already holds.
   */
  it('titles the tab for an MSEL the store already has', async () => {
    const { fixture, setQueryParams } = await renderAssessorPage({
      permissions: [SystemPermission.ViewMsels],
      queryParams: {},
    });
    TestBed.inject(MselStore).add({ id: 'msel-1', name: 'Exercise Alpha' });

    setQueryParams({ msel: 'msel-1' });
    fixture.detectChanges();

    expect(document.title).toBe('Set AppTitle in Settings - Exercise Alpha');
  });

  /**
   * Verifies: on the list, an MSEL that becomes active (one left active by another page, or one whose load finishes after
   * going back) does not replace the list's tab title.
   * Interacts with: Title (document.title), the real MselStore.
   * Data: no query parameters; Exercise Bravo (msel-9) becomes active.
   */
  it('keeps the list tab title when another MSEL becomes active', async () => {
    const { fixture } = await renderAssessorPage({ queryParams: {} });
    const store = TestBed.inject(MselStore);

    store.add({ id: 'msel-9', name: 'Exercise Bravo' });
    store.setActive('msel-9');
    fixture.detectChanges();

    expect(document.title).toBe('Assess Events');
  });
});
