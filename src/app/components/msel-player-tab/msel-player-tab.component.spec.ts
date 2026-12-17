// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi } from 'vitest';
import { Component, input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MatSelectHarness } from '@angular/material/select/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { Observable, of, throwError } from 'rxjs';
import {
  ComnSettingsService,
  CrucibleDialogService,
} from '@cmusei/crucible-common';
import {
  Msel,
  MselItemStatus,
  MselPlayerViewService,
  MselRole,
  MselService,
  PlayerService,
  PlayerViewTemplate,
  PlayerViewTemplateContents,
  SystemPermission,
  SystemPermissionsService,
} from 'src/app/generated/blueprint.api';
import { MselStore } from 'src/app/data/msel/msel.store';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { PlayerApplicationDataService } from 'src/app/data/player-application/player-application-data.service';
import { PlayerApplicationTeamDataService } from 'src/app/data/team/player-application-team-data.service';
import { TeamDataService } from 'src/app/data/team/team-data.service';
import { ApiStub } from 'src/app/test-utils/api-stub';
import { dialogRefStub } from 'src/app/test-utils/dialog-refs';
import { permissionApiStubs } from 'src/app/test-utils/mock-permission-data.service';
import { renderComponent } from 'src/app/test-utils/render-component';
import { PlayerApplicationListComponent } from '../player-application-list/player-application-list.component';
import { PlayerFileListComponent } from '../player-file-list/player-file-list.component';
import { MselPlayerTabComponent } from './msel-player-tab.component';

@Component({ selector: 'app-player-application-list', template: '' })
class PlayerApplicationListStub {
  readonly loggedInUserId = input<string>(undefined);
}

@Component({ selector: 'app-player-file-list', template: '' })
class PlayerFileListStub {
  readonly loggedInUserId = input<string>(undefined);
}

const ME = 'user-me';
const EXERCISE: PlayerViewTemplate = { id: 'tpl-1', name: 'Exercise Template' };
const RANGE: PlayerViewTemplate = { id: 'tpl-2', name: 'Range Template' };
// the Exercise Template as Player shows it: Mail on both teams, a briefing file on Red
const CONTENTS: PlayerViewTemplateContents = {
  templateId: 'tpl-1',
  templateName: 'Exercise Template',
  teams: [
    { id: 'pt-blue', name: 'Blue Team', roleName: null, mselTeamId: null },
    { id: 'pt-red', name: 'Red Team', roleName: 'Observer', mselTeamId: 't-1' },
  ],
  applications: [
    {
      id: 'app-1',
      name: 'Mail',
      url: 'https://mail.example/{viewId}',
      icon: 'mdi-email',
      embeddable: true,
      loadInBackground: false,
      teams: [
        { teamId: 'pt-blue', teamName: 'Blue Team', displayOrder: 0 },
        { teamId: 'pt-red', teamName: 'Red Team', displayOrder: 1 },
      ],
    },
  ],
  files: [{ id: 'file-1', name: 'briefing.pdf', teamIds: ['pt-red'] }],
};

function msel(myRoles: MselRole[] = [], extra: Partial<Msel> = {}): Msel {
  return {
    id: 'msel-1',
    name: 'Exercise Alpha',
    status: MselItemStatus.Pending,
    usePlayer: true,
    createdBy: 'user-creator',
    teams: [],
    units: [],
    userMselRoles: myRoles.map((role, i) => ({
      id: `umr-${i}`,
      userId: ME,
      mselId: 'msel-1',
      role,
    })),
    ...extra,
  };
}

async function renderTab(
  overrides: {
    permissions?: SystemPermission[];
    myRoles?: MselRole[];
    mselExtra?: Partial<Msel>;
    templates?: () => Observable<PlayerViewTemplate[]>;
    contents?: () => Observable<PlayerViewTemplateContents | null>;
  } = {},
) {
  const {
    permissions = [],
    myRoles = [MselRole.Owner],
    mselExtra = {},
    templates = () => of([EXERCISE, RANGE]),
    contents = () => of(structuredClone(CONTENTS)),
  } = overrides;
  const playerApi = {
    getPlayerViewTemplates: vi.fn(() => templates()),
  } satisfies ApiStub<PlayerService>;
  const playerViewApi = {
    getMselPlayerViewTemplate: vi.fn(() => contents()),
    // the API unlinks the template and records where the stored view came from
    storeMselPlayerViewTemplate: vi.fn(() =>
      of<Msel>({
        ...msel(myRoles, mselExtra),
        playerViewTemplateId: null,
        playerViewTemplateName: null,
        playerViewStoredFromName: 'Exercise Template',
        playerViewStoredDate: new Date('2026-12-16T15:00:00Z'),
        playerViewStoredBy: ME,
      }),
    ),
  } satisfies ApiStub<MselPlayerViewService>;
  const mselApi = {
    updateMsel: vi.fn((_id: string, body: Msel) => of(structuredClone(body))),
  } satisfies ApiStub<MselService>;
  // The user confirms every dialog.
  const confirm = vi.fn(() => dialogRefStub<unknown, boolean>(true).dialogRef);
  const permissionApis = permissionApiStubs({ system: permissions });
  const rendered = await renderComponent(MselPlayerTabComponent, {
    childStubs: [
      {
        replace: PlayerApplicationListComponent,
        with: PlayerApplicationListStub,
      },
      { replace: PlayerFileListComponent, with: PlayerFileListStub },
    ],
    providers: [
      {
        provide: SystemPermissionsService,
        useValue: permissionApis.systemPermissions,
      },
      PermissionDataService,
      { provide: PlayerService, useValue: playerApi },
      { provide: MselPlayerViewService, useValue: playerViewApi },
      { provide: MselService, useValue: mselApi },
      {
        provide: CrucibleDialogService,
        useValue: { confirm } satisfies Pick<CrucibleDialogService, 'confirm'>,
      },
      {
        provide: ComnSettingsService,
        useValue: {
          settings: { PlayerUrl: 'http://player.example' },
        } satisfies Pick<ComnSettingsService, 'settings'>,
      },
      {
        provide: MselStore,
        useFactory: () => {
          const store = new MselStore();
          store.set([msel(myRoles, mselExtra)]);
          store.setActive('msel-1');
          return store;
        },
      },
    ],
    inputs: { loggedInUserId: ME },
  });
  // ngModel applies [disabled] in a microtask.
  await rendered.fixture.whenStable();
  rendered.fixture.detectChanges();
  return { ...rendered, playerApi, playerViewApi, mselApi, confirm };
}

const templateSelects = (fixture: ComponentFixture<unknown>) =>
  TestbedHarnessEnvironment.loader(fixture).getAllHarnesses(
    MatSelectHarness.with({ ancestor: '.link-select' }),
  );
const button = (name: string) => screen.getByRole('button', { name });
const storedMsel = () =>
  TestBed.inject(MselStore).getValue().entities['msel-1'];
function child<T>(
  fixture: ComponentFixture<unknown>,
  stub: new (...args: never[]) => T,
): T | undefined {
  return fixture.debugElement.query(By.directive(stub))?.componentInstance;
}

describe('MselPlayerTabComponent', () => {
  /**
   * Verifies: the owner chooses a view template from those Player lists, held until Save Changes, which saves it as one of the MSEL's settings.
   * Interacts with: PlayerService.getPlayerViewTemplates (stub), the View Template select (MatSelectHarness), Save Changes, MselService.updateMsel (stub), MselStore.
   * Data: MSEL role Owner; a pending MSEL using Player with no template; Exercise Template and Range Template.
   */
  it('saves the chosen view template', async () => {
    const { fixture, mselApi } = await renderTab();
    const [select] = await templateSelects(fixture);

    await select.open();
    expect(
      await Promise.all((await select.getOptions()).map((o) => o.getText())),
    ).toEqual(['-- None --', 'Exercise Template', 'Range Template']);
    await select.clickOptions({ text: 'Range Template' });
    fixture.detectChanges();
    expect(
      screen.getByText('Changes have not been saved!'),
    ).toBeInTheDocument();
    expect(fixture.componentInstance.hasPendingChanges()).toBe(true);
    await userEvent.setup().click(button('Save Changes'));
    fixture.detectChanges();

    expect(mselApi.updateMsel).toHaveBeenCalledExactlyOnceWith(
      'msel-1',
      expect.objectContaining({ playerViewTemplateId: 'tpl-2' }),
    );
    expect(storedMsel().playerViewTemplateId).toBe('tpl-2');
    expect(fixture.componentInstance.hasPendingChanges()).toBe(false);
  });

  /**
   * Verifies: with no template the MSEL's own Player applications and files are shown, editable by their own rules, and Player is not asked for a template's contents.
   * Interacts with: PlayerApplicationListStub and PlayerFileListStub inputs, MselPlayerViewService.getMselPlayerViewTemplate (stub).
   * Data: MSEL role Owner; a MSEL with no template.
   */
  it("shows the MSEL's own applications and files when no template is linked", async () => {
    const { fixture, playerViewApi } = await renderTab();

    expect(child(fixture, PlayerApplicationListStub)?.loggedInUserId()).toBe(
      ME,
    );
    expect(child(fixture, PlayerFileListStub)?.loggedInUserId()).toBe(ME);
    expect(playerViewApi.getMselPlayerViewTemplate).not.toHaveBeenCalled();
    expect(
      screen.getByText(/No view template is linked, so the push creates/),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: the MSEL's Player files are in a collapsed panel, like the application list's Player Applications and Team Application Order, which opens on a click.
   * Interacts with: the Player Files mat-expansion-panel header.
   * Data: MSEL role Owner; a MSEL with no template.
   */
  it('keeps the Player files in a collapsed panel that opens', async () => {
    const { fixture } = await renderTab();
    const header = screen.getByRole('button', { name: 'Player Files' });

    expect(header).toHaveAttribute('aria-expanded', 'false');
    await userEvent.setup().click(header);
    fixture.detectChanges();

    expect(header).toHaveAttribute('aria-expanded', 'true');
  });

  /**
   * Verifies: a linked template's applications, with each team's display order, and its files, with their teams, are shown read-only in place of the MSEL's own.
   * Interacts with: MselPlayerViewService.getMselPlayerViewTemplate (stub), the two read-only tables.
   * Data: MSEL role Owner; a MSEL linked to Exercise Template, which has Mail on Blue (0) and Red (1) and briefing.pdf on Red.
   */
  it("shows a linked template's applications and files read-only", async () => {
    const { fixture, playerViewApi } = await renderTab({
      mselExtra: {
        playerViewTemplateId: 'tpl-1',
        playerViewTemplateName: 'Exercise Template',
      },
    });

    expect(playerViewApi.getMselPlayerViewTemplate).toHaveBeenCalledWith(
      'msel-1',
    );
    const applications = within(
      screen.getByRole('table', { name: "The view template's applications" }),
    );
    expect(applications.getByText('Mail')).toBeInTheDocument();
    expect(
      applications.getByText('https://mail.example/{viewId}'),
    ).toBeInTheDocument();
    expect(
      applications.getByText('Blue Team (0), Red Team (1)'),
    ).toBeInTheDocument();
    const files = within(
      screen.getByRole('table', { name: "The view template's files" }),
    );
    expect(files.getByText('briefing.pdf')).toBeInTheDocument();
    expect(files.getByText('Red Team')).toBeInTheDocument();
    expect(child(fixture, PlayerApplicationListStub)).toBeUndefined();
    expect(child(fixture, PlayerFileListStub)).toBeUndefined();
    expect(screen.queryByRole('button', { name: /Edit|Delete/ })).toBeNull();
  });

  /**
   * Verifies: a template Player will not show is reported with the API's reason.
   * Interacts with: MselPlayerViewService.getMselPlayerViewTemplate (stub, 403), contentsError.
   * Data: MSEL role Owner; a MSEL linked to tpl-1, refused with the API's title.
   */
  it("reports why a linked template's contents could not be read", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await renderTab({
      mselExtra: { playerViewTemplateId: 'tpl-1' },
      contents: () =>
        throwError(() => ({
          status: 403,
          error: {
            title:
              'Player does not let you read all of view template Exercise Template.',
          },
        })),
    });

    expect(
      screen.getByText(
        'Player does not let you read all of view template Exercise Template.',
      ),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: Store in Blueprint asks first, stores the template, and the tab then shows the stored record and the MSEL's own lists, reloading the teams and applications it changed.
   * Interacts with: Store in Blueprint, CrucibleDialogService.confirm (stub, confirms), MselPlayerViewService.storeMselPlayerViewTemplate (stub), MselStore, TeamDataService.loadByMsel and PlayerApplicationDataService.loadByMsel (spies).
   * Data: MSEL role Owner; a MSEL linked to Exercise Template; the API answers the MSEL with the template unlinked and stored by the user.
   */
  it('stores the template in Blueprint and shows the stored record', async () => {
    const { fixture, confirm, playerViewApi } = await renderTab({
      mselExtra: {
        playerViewTemplateId: 'tpl-1',
        playerViewTemplateName: 'Exercise Template',
      },
    });
    const teams = vi
      .spyOn(TestBed.inject(TeamDataService), 'loadByMsel')
      .mockImplementation(() => undefined);
    const applications = vi
      .spyOn(TestBed.inject(PlayerApplicationDataService), 'loadByMsel')
      .mockImplementation(() => undefined);
    vi.spyOn(
      TestBed.inject(PlayerApplicationTeamDataService),
      'getPlayerApplicationTeamsFromApi',
    ).mockImplementation(() => undefined);

    await userEvent.setup().click(button('Store in Blueprint'));
    fixture.detectChanges();

    expect(confirm).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'Store in Blueprint',
        confirmText: 'Store',
      }),
    );
    expect(playerViewApi.storeMselPlayerViewTemplate).toHaveBeenCalledWith(
      'msel-1',
    );
    expect(storedMsel().playerViewTemplateId).toBeNull();
    expect(storedMsel().playerViewStoredFromName).toBe('Exercise Template');
    expect(screen.getByText('Stored From:')).toBeInTheDocument();
    expect(teams).toHaveBeenCalledWith('msel-1');
    expect(applications).toHaveBeenCalledWith('msel-1');
    expect(child(fixture, PlayerApplicationListStub)).toBeDefined();
  });

  /**
   * Verifies: Store in Blueprint has nothing to store while no template is linked.
   * Interacts with: the Store in Blueprint button.
   * Data: MSEL role Owner; a MSEL with no template.
   */
  it('disables Store in Blueprint with no template linked', async () => {
    await renderTab();

    expect(button('Store in Blueprint')).toBeDisabled();
  });

  /**
   * Verifies: Store in Blueprint waits while another template choice is unsaved, since it stores the saved one.
   * Interacts with: the View Template select, the Store in Blueprint button.
   * Data: MSEL role Owner; a MSEL linked to tpl-1, with Range Template then chosen.
   */
  it('holds Store in Blueprint while a template choice is unsaved', async () => {
    const { fixture } = await renderTab({
      mselExtra: { playerViewTemplateId: 'tpl-1' },
    });
    expect(button('Store in Blueprint')).toBeEnabled();
    const [select] = await templateSelects(fixture);
    await select.clickOptions({ text: 'Range Template' });
    fixture.detectChanges();

    expect(button('Store in Blueprint')).toBeDisabled();
  });

  /**
   * Verifies: an editor may store the template, as the API allows, but not change it, which is one of the MSEL's settings.
   * Interacts with: canEditTemplate, canStore.
   * Data: MSEL role Editor; a MSEL linked to Exercise Template.
   */
  it('lets an editor store the template but not change it', async () => {
    await renderTab({
      myRoles: [MselRole.Editor],
      mselExtra: {
        playerViewTemplateId: 'tpl-1',
        playerViewTemplateName: 'Exercise Template',
      },
    });

    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Save Changes')).not.toBeInTheDocument();
    expect(screen.getAllByText('Exercise Template').length).toBeGreaterThan(0);
    expect(button('Store in Blueprint')).toBeEnabled();
  });

  /**
   * Verifies: a viewer sees the linked template but can neither change nor store it.
   * Interacts with: canEditTemplate, canStore.
   * Data: MSEL role Viewer; a MSEL linked to Exercise Template.
   */
  it('shows a viewer the template without the controls', async () => {
    await renderTab({
      myRoles: [MselRole.Viewer],
      mselExtra: {
        playerViewTemplateId: 'tpl-1',
        playerViewTemplateName: 'Exercise Template',
      },
    });

    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Store in Blueprint' }),
    ).not.toBeInTheDocument();
  });

  /**
   * Verifies: EditMsels changes and stores the template without a role on the MSEL.
   * Interacts with: canEditTemplate, canStore, hasPermission.
   * Data: EditMsels; no MSEL role; a MSEL linked to Exercise Template.
   */
  it('lets EditMsels change and store the template', async () => {
    const { fixture } = await renderTab({
      permissions: [SystemPermission.EditMsels],
      myRoles: [],
      mselExtra: { playerViewTemplateId: 'tpl-1' },
    });

    expect(await templateSelects(fixture)).toHaveLength(1);
    expect(button('Store in Blueprint')).toBeEnabled();
  });

  /**
   * Verifies: while the integrations are deployed the template can be neither changed nor stored, and the tab says how to unlock it.
   * Interacts with: integrationsLocked, canEditTemplate, canStore.
   * Data: MSEL role Owner; a deployed MSEL with a Player view, linked to Exercise Template.
   */
  it('locks the template while the integrations are deployed', async () => {
    await renderTab({
      mselExtra: {
        status: MselItemStatus.Deployed,
        playerViewId: 'view-1',
        playerViewTemplateId: 'tpl-1',
        playerViewTemplateName: 'Exercise Template',
      },
    });

    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Store in Blueprint' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Remove\s+Integrations/)).toBeInTheDocument();
  });

  /**
   * Verifies: a linked template Player does not list stays selectable, so it can be cleared, and templates that fail to load are reported.
   * Interacts with: unlistedTemplateId, PlayerService.getPlayerViewTemplates (stub, 502), templateError.
   * Data: MSEL role Owner; a MSEL linked to tpl-9, named Old Template; Player's list fails.
   */
  it('keeps an unlisted template selectable and reports a failed list', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { fixture } = await renderTab({
      mselExtra: {
        playerViewTemplateId: 'tpl-9',
        playerViewTemplateName: 'Old Template',
      },
      templates: () => throwError(() => ({ status: 502 })),
    });
    const [select] = await templateSelects(fixture);

    await select.open();
    expect(
      await Promise.all((await select.getOptions()).map((o) => o.getText())),
    ).toEqual(['-- None --', 'Old Template (not listed by Player)']);
    expect(
      screen.getByText(/Player view templates could not be loaded/),
    ).toBeInTheDocument();
    expect(
      screen.getByTitle('Open view template in Player').getAttribute('href'),
    ).toBe('http://player.example/view/tpl-9');
  });
});
