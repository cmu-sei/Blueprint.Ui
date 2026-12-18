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
import { MatDialog } from '@angular/material/dialog';
import { Observable, of, Subject, throwError } from 'rxjs';
import { ComnSettingsService } from '@cmusei/crucible-common';
import {
  Msel,
  MselItemStatus,
  MselPlayerViewService,
  MselRole,
  MselService,
  PlayerApplication,
  PlayerApplicationService,
  PlayerApplicationTeamService,
  PlayerFile,
  PlayerFileService,
  PlayerService,
  PlayerViewTemplate,
  PlayerViewTemplateContents,
  SystemPermission,
  SystemPermissionsService,
  TeamService,
} from 'src/app/generated/blueprint.api';
import { MselStore } from 'src/app/data/msel/msel.store';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { TeamStore } from 'src/app/data/team/team.store';
import { ApiStub } from 'src/app/test-utils/api-stub';
import { dialogRefStub } from 'src/app/test-utils/dialog-refs';
import { permissionApiStubs } from 'src/app/test-utils/mock-permission-data.service';
import { renderComponent } from 'src/app/test-utils/render-component';
import { PlayerApplicationListComponent } from '../player-application-list/player-application-list.component';
import { PlayerFileListComponent } from '../player-file-list/player-file-list.component';
import {
  PlayerUnlinkChoice,
  PlayerUnlinkData,
  PlayerUnlinkDialogComponent,
} from '../player-unlink-dialog/player-unlink-dialog.component';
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
// the Exercise Template as Player shows it: Chat then Mail on Blue, Mail on Red, nothing on Green, a briefing file on Red
const CONTENTS: PlayerViewTemplateContents = {
  templateId: 'tpl-1',
  templateName: 'Exercise Template',
  teams: [
    { id: 'pt-red', name: 'Red Team', roleName: 'Observer', mselTeamId: 't-1' },
    { id: 'pt-blue', name: 'Blue Team', roleName: null, mselTeamId: null },
    { id: 'pt-green', name: 'Green Team', roleName: null, mselTeamId: null },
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
        { teamId: 'pt-blue', teamName: 'Blue Team', displayOrder: 1 },
        { teamId: 'pt-red', teamName: 'Red Team', displayOrder: 0 },
      ],
    },
    {
      id: 'app-2',
      name: 'Chat',
      url: 'https://chat.example',
      icon: 'mdi-chat',
      embeddable: false,
      loadInBackground: true,
      teams: [{ teamId: 'pt-blue', teamName: 'Blue Team', displayOrder: 0 }],
    },
  ],
  files: [{ id: 'file-1', name: 'briefing.pdf', teamIds: ['pt-red'] }],
};
// an application the MSEL stores itself
const OWN_APP: PlayerApplication = {
  id: 'own-app',
  mselId: 'msel-1',
  name: 'Wiki',
  isTemplate: false,
};
const LINKED = {
  playerViewTemplateId: 'tpl-1',
  playerViewTemplateName: 'Exercise Template',
} satisfies Partial<Msel>;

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
    // the MSEL's own applications, files and teams
    applications?: PlayerApplication[];
    files?: PlayerFile[];
    teamCount?: number;
    // what the unlink dialog answers
    unlinkAnswer?: () => Observable<PlayerUnlinkChoice | undefined>;
  } = {},
) {
  const {
    permissions = [],
    myRoles = [MselRole.Owner],
    mselExtra = {},
    templates = () => of([EXERCISE, RANGE]),
    contents = () => of(structuredClone(CONTENTS)),
    applications = [],
    files = [],
    teamCount = 0,
    unlinkAnswer = () =>
      of<PlayerUnlinkChoice>({ applications: true, files: true, teams: false }),
  } = overrides;
  const playerApi = {
    getPlayerViewTemplates: vi.fn(() => templates()),
  } satisfies ApiStub<PlayerService>;
  const playerViewApi = {
    getMselPlayerViewTemplate: vi.fn(() => contents()),
    // the API unlinks the template and records where the stored view came from
    storeMselPlayerViewTemplate: vi.fn((_id: string, templateId?: string) =>
      of<Msel>({
        ...msel(myRoles, mselExtra),
        playerViewTemplateId: null,
        playerViewTemplateName: null,
        playerViewStoredFromName:
          templateId === 'tpl-2' ? 'Range Template' : 'Exercise Template',
        playerViewStoredDate: new Date('2026-12-16T15:00:00Z'),
        playerViewStoredBy: ME,
      }),
    ),
    // the API deletes what was chosen and forgets where the view came from
    deleteMselPlayerViewStore: vi.fn(() =>
      of<Msel>({
        ...msel(myRoles, mselExtra),
        playerViewStoredFromName: null,
        playerViewStoredDate: null,
        playerViewStoredBy: null,
      }),
    ),
  } satisfies ApiStub<MselPlayerViewService>;
  const mselApi = {
    updateMsel: vi.fn((_id: string, body: Msel) => of(structuredClone(body))),
  } satisfies ApiStub<MselService>;
  const applicationApi = {
    getApplicationsByMsel: vi.fn(() => of(structuredClone(applications))),
  } satisfies ApiStub<PlayerApplicationService>;
  const applicationTeamApi = {
    getMselPlayerApplicationTeams: vi.fn(() => of([])),
  } satisfies ApiStub<PlayerApplicationTeamService>;
  const fileApi = {
    getMselPlayerFiles: vi.fn(() => of(structuredClone(files))),
  } satisfies ApiStub<PlayerFileService>;
  const teamApi = {
    getTeamsByMsel: vi.fn(() => of([])),
  } satisfies ApiStub<TeamService>;
  const open = vi.fn(() => ({ afterClosed: unlinkAnswer }));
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
      { provide: PlayerApplicationService, useValue: applicationApi },
      { provide: PlayerApplicationTeamService, useValue: applicationTeamApi },
      { provide: PlayerFileService, useValue: fileApi },
      { provide: TeamService, useValue: teamApi },
      { provide: MatDialog, useValue: { open } },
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
      {
        provide: TeamStore,
        useFactory: () => {
          const store = new TeamStore();
          store.set(
            Array.from({ length: teamCount }, (_, i) => ({
              id: `team-${i}`,
              mselId: 'msel-1',
              name: `Team ${i}`,
            })),
          );
          return store;
        },
      },
    ],
    inputs: { loggedInUserId: ME },
  });
  // ngModel applies [disabled] in a microtask.
  await rendered.fixture.whenStable();
  rendered.fixture.detectChanges();
  return {
    ...rendered,
    playerApi,
    playerViewApi,
    mselApi,
    teamApi,
    open,
  };
}

const templateSelects = (fixture: ComponentFixture<unknown>) =>
  TestbedHarnessEnvironment.loader(fixture).getAllHarnesses(
    MatSelectHarness.with({ ancestor: '.link-select' }),
  );
const startFromSelect = (fixture: ComponentFixture<unknown>) =>
  TestbedHarnessEnvironment.loader(fixture).getHarness(
    MatSelectHarness.with({ ancestor: '.start-from' }),
  );
const optionTexts = async (select: MatSelectHarness) => {
  await select.open();
  const texts = await Promise.all(
    (await select.getOptions()).map((o) => o.getText()),
  );
  await select.close();
  return texts;
};
const button = (name: string) => screen.getByRole('button', { name });
const linkRadio = () => screen.getByRole('radio', { name: 'Link to Player' });
const storeRadio = () =>
  screen.getByRole('radio', { name: 'Store in Blueprint' });
const REMOVED_ACTIONS =
  /Save Changes|Cancel Changes|Replace Stored View|Delete and Link/;
const storedMsel = () =>
  TestBed.inject(MselStore).getValue().entities['msel-1'];
function child<T>(
  fixture: ComponentFixture<unknown>,
  stub: new (...args: never[]) => T,
): T | undefined {
  return fixture.debugElement.query(By.directive(stub))?.componentInstance;
}
const ownPanelsShown = (fixture: ComponentFixture<unknown>) =>
  !!child(fixture, PlayerApplicationListStub) &&
  !!child(fixture, PlayerFileListStub);

describe('MselPlayerTabComponent', () => {
  /**
   * Verifies: a new MSEL is stored in Blueprint: Start From begins on None with the templates Player lists, the MSEL's
   * own applications and files are open to fill in, and there are no Save Changes or Cancel Changes buttons.
   * Interacts with: the source radio group, the Start From select (MatSelectHarness), PlayerApplicationListStub and
   * PlayerFileListStub inputs, MselPlayerViewService.getMselPlayerViewTemplate (stub).
   * Data: MSEL role Owner; a pending MSEL using Player with no template and nothing stored; Exercise Template and Range Template.
   */
  it('stores a new MSEL in Blueprint, starting from None', async () => {
    const { fixture, playerViewApi } = await renderTab();
    const select = await startFromSelect(fixture);

    expect(storeRadio()).toBeChecked();
    expect(await select.getValueText()).toBe('-- None --');
    expect(await optionTexts(select)).toEqual([
      '-- None --',
      'Exercise Template',
      'Range Template',
    ]);
    expect(
      screen.getByText(
        'Nothing is copied in; add the applications and files yourself',
      ),
    ).toBeInTheDocument();
    // the panels are already open, so None has nothing to create
    expect(button('Create Stored View')).toBeDisabled();
    expect(child(fixture, PlayerApplicationListStub)?.loggedInUserId()).toBe(
      ME,
    );
    expect(child(fixture, PlayerFileListStub)?.loggedInUserId()).toBe(ME);
    expect(
      screen.getByText(
        "The push creates a Player view from the MSEL's teams and the applications and files below.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: REMOVED_ACTIONS }),
    ).not.toBeInTheDocument();
    expect(playerViewApi.getMselPlayerViewTemplate).not.toHaveBeenCalled();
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
   * Verifies: with nothing stored, Link to Player shows the templates at once, without asking; Link waits for one, and saves it as one of the MSEL's settings.
   * Interacts with: the source radio group, the View Template select (MatSelectHarness), Link, MselService.updateMsel (stub), MselStore, MatDialog.open (stub).
   * Data: MSEL role Owner; a pending MSEL with no template and nothing stored; Range Template chosen.
   */
  it('links a chosen view template', async () => {
    const { fixture, mselApi, open } = await renderTab();
    const user = userEvent.setup();
    await user.click(linkRadio());
    fixture.detectChanges();
    const [select] = await templateSelects(fixture);

    expect(open).not.toHaveBeenCalled();
    expect(button('Link')).toBeDisabled();
    expect(await optionTexts(select)).toEqual([
      '-- None --',
      'Exercise Template',
      'Range Template',
    ]);
    expect(
      screen.getByText(
        'Link a view template for the push to clone, or store a view in Blueprint.',
      ),
    ).toBeInTheDocument();
    await select.clickOptions({ text: 'Range Template' });
    fixture.detectChanges();
    expect(fixture.componentInstance.hasPendingChanges()).toBe(true);
    expect(mselApi.updateMsel).not.toHaveBeenCalled();
    await user.click(button('Link'));
    fixture.detectChanges();

    expect(mselApi.updateMsel).toHaveBeenCalledExactlyOnceWith(
      'msel-1',
      expect.objectContaining({ playerViewTemplateId: 'tpl-2' }),
    );
    expect(storedMsel().playerViewTemplateId).toBe('tpl-2');
    expect(fixture.componentInstance.hasPendingChanges()).toBe(false);
    expect(linkRadio()).toBeChecked();
    expect(button('Link')).toBeDisabled();
  });

  /**
   * Verifies: Link waits for a template other than the linked one, and None turns it into Unlink, which clears the link and leaves the MSEL stored in Blueprint.
   * Interacts with: the View Template select, Link/Unlink, MselService.updateMsel (stub).
   * Data: MSEL role Owner; a pending MSEL linked to Exercise Template; Range Template, Exercise Template, then None chosen.
   */
  it('enables Link only for another template, and unlinks with None', async () => {
    const { fixture, mselApi } = await renderTab({ mselExtra: LINKED });
    const [select] = await templateSelects(fixture);

    expect(linkRadio()).toBeChecked();
    expect(await select.getValueText()).toBe('Exercise Template');
    expect(button('Link')).toBeDisabled();
    await select.clickOptions({ text: 'Range Template' });
    fixture.detectChanges();
    expect(button('Link')).toBeEnabled();
    await select.clickOptions({ text: 'Exercise Template' });
    fixture.detectChanges();
    expect(button('Link')).toBeDisabled();
    await select.clickOptions({ text: '-- None --' });
    fixture.detectChanges();
    await userEvent.setup().click(button('Unlink'));
    fixture.detectChanges();

    expect(mselApi.updateMsel).toHaveBeenCalledExactlyOnceWith(
      'msel-1',
      expect.objectContaining({ playerViewTemplateId: null }),
    );
    expect(storeRadio()).toBeChecked();
  });

  /**
   * Verifies: a linked template's applications, its teams with their applications in display order, and its files with their teams, are shown read-only in the stored view's three panels.
   * Interacts with: MselPlayerViewService.getMselPlayerViewTemplate (stub), the three read-only tables.
   * Data: MSEL role Owner; a MSEL linked to Exercise Template: Chat (0) and Mail (1) on Blue, Mail on Red, nothing on Green, briefing.pdf on Red.
   */
  it("shows a linked template's contents read-only", async () => {
    const { fixture, playerViewApi } = await renderTab({ mselExtra: LINKED });

    expect(playerViewApi.getMselPlayerViewTemplate).toHaveBeenCalledWith(
      'msel-1',
    );
    const user = userEvent.setup();
    for (const name of [
      'Player Applications',
      'Team Application Order',
      'Player Files',
    ]) {
      await user.click(screen.getByRole('button', { name }));
    }
    fixture.detectChanges();
    const applications = within(
      screen.getByRole('table', { name: "The view template's applications" }),
    );
    expect(applications.getByText('Mail')).toBeInTheDocument();
    expect(
      applications.getByText('https://mail.example/{viewId}'),
    ).toBeInTheDocument();
    expect(applications.getByText('Chat')).toBeInTheDocument();
    const order = screen.getByRole('table', {
      name: "The view template's team application order",
    });
    const rows = within(order)
      .getAllByRole('row')
      .slice(1)
      .map((row) =>
        within(row)
          .getAllByRole('cell')
          .map(
            (cell) =>
              [...cell.querySelectorAll('li')]
                .map((li) => li.textContent.trim())
                .join(', ') || cell.textContent.trim(),
          ),
      );
    expect(rows).toEqual([
      ['Blue Team', 'Chat, Mail'],
      ['Green Team', 'No applications'],
      ['Red Team', 'Mail'],
    ]);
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
   * Verifies: choosing Store in Blueprint ends the link at once and starts Start From on the template that was linked,
   * with the stored view's panels hidden until one is created.
   * Interacts with: the source radio group, MselService.updateMsel (stub), the Start From select, storedViewOpen.
   * Data: MSEL role Owner; a pending MSEL linked to Exercise Template with nothing stored.
   */
  it('unlinks at once on Store in Blueprint, starting from the linked template', async () => {
    const { fixture, mselApi } = await renderTab({ mselExtra: LINKED });

    await userEvent.setup().click(storeRadio());
    fixture.detectChanges();

    expect(mselApi.updateMsel).toHaveBeenCalledExactlyOnceWith(
      'msel-1',
      expect.objectContaining({ playerViewTemplateId: null }),
    );
    expect(storedMsel().playerViewTemplateId).toBeNull();
    expect(storeRadio()).toBeChecked();
    expect(await (await startFromSelect(fixture)).getValueText()).toBe(
      'Exercise Template',
    );
    expect(button('Create Stored View')).toBeEnabled();
    expect(screen.getByText('No view is stored.')).toBeInTheDocument();
    expect(ownPanelsShown(fixture)).toBe(false);
    expect(
      screen.getByText("The push creates a Player view from the MSEL's teams."),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: a linked template Player does not list cannot be copied, so Store in Blueprint starts from None.
   * Interacts with: the source radio group, the Start From select.
   * Data: MSEL role Owner; a pending MSEL linked to tpl-9 (Old Template), which Player does not list.
   */
  it('starts from None when the linked template is not listed', async () => {
    const { fixture } = await renderTab({
      mselExtra: {
        playerViewTemplateId: 'tpl-9',
        playerViewTemplateName: 'Old Template',
      },
    });

    await userEvent.setup().click(storeRadio());
    fixture.detectChanges();

    expect(await (await startFromSelect(fixture)).getValueText()).toBe(
      '-- None --',
    );
  });

  /**
   * Verifies: Create Stored View copies the template from Start From without asking, and the tab then shows the stored record and the MSEL's own panels, with Start From gone.
   * Interacts with: Create Stored View, MselPlayerViewService.storeMselPlayerViewTemplate (stub), MselStore, TeamService.getTeamsByMsel (stub).
   * Data: MSEL role Owner; a MSEL linked to Exercise Template, switched to Store in Blueprint.
   */
  it('creates the stored view from Start From', async () => {
    const { fixture, playerViewApi, teamApi } = await renderTab({
      mselExtra: LINKED,
    });
    const user = userEvent.setup();
    await user.click(storeRadio());
    fixture.detectChanges();

    await user.click(button('Create Stored View'));
    fixture.detectChanges();

    expect(
      playerViewApi.storeMselPlayerViewTemplate,
    ).toHaveBeenCalledExactlyOnceWith('msel-1', 'tpl-1');
    expect(storedMsel().playerViewStoredFromName).toBe('Exercise Template');
    expect(screen.getByText('Stored From:')).toBeInTheDocument();
    expect(teamApi.getTeamsByMsel).toHaveBeenCalledWith('msel-1');
    expect(ownPanelsShown(fixture)).toBe(true);
    expect(screen.queryByText('No view is stored.')).not.toBeInTheDocument();
    expect(fixture.nativeElement.querySelector('.start-from')).toBeNull();
  });

  /**
   * Verifies: Create Stored View with None stores nothing in the API and opens the empty panels to fill in by hand.
   * Interacts with: the Start From select, Create Stored View, MselPlayerViewService.storeMselPlayerViewTemplate (stub).
   * Data: MSEL role Owner; a MSEL linked to Exercise Template, switched to Store in Blueprint, with None chosen.
   */
  it('opens empty panels when created with None', async () => {
    const { fixture, playerViewApi } = await renderTab({ mselExtra: LINKED });
    const user = userEvent.setup();
    await user.click(storeRadio());
    fixture.detectChanges();
    await (
      await startFromSelect(fixture)
    ).clickOptions({
      text: '-- None --',
    });
    fixture.detectChanges();

    await user.click(button('Create Stored View'));
    fixture.detectChanges();

    expect(playerViewApi.storeMselPlayerViewTemplate).not.toHaveBeenCalled();
    expect(ownPanelsShown(fixture)).toBe(true);
    expect(screen.queryByText('No view is stored.')).not.toBeInTheDocument();
    expect(button('Create Stored View')).toBeDisabled();
  });

  /**
   * Verifies: once a view is stored there is no Start From and nothing replaces it; to start over, the planner links, deleting it, and stores again.
   * Interacts with: hasStored, the Start From row.
   * Data: MSEL role Owner; a MSEL stored from Exercise Template.
   */
  it('offers no Start From once a view is stored', async () => {
    const { fixture } = await renderTab({
      mselExtra: { playerViewStoredFromName: 'Exercise Template' },
    });

    expect(storeRadio()).toBeChecked();
    expect(fixture.nativeElement.querySelector('.start-from')).toBeNull();
    expect(screen.queryByText('Replace With')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: /Create Stored View|Replace Stored View/,
      }),
    ).not.toBeInTheDocument();
    expect(ownPanelsShown(fixture)).toBe(true);
  });

  /**
   * Verifies: switching to Link to Player with a view stored asks what of it to delete, counting what there is, with the template list already showing behind the dialog, then deletes what was chosen.
   * Interacts with: the source radio group, MatDialog.open (stub, answers later), MselPlayerViewService.deleteMselPlayerViewStore (stub).
   * Data: MSEL role Owner; a MSEL storing one application, two files and three teams; the planner keeps the teams.
   */
  it('asks what to delete before linking, with the templates behind the dialog', async () => {
    const answer = new Subject<PlayerUnlinkChoice | undefined>();
    const { fixture, open, playerViewApi } = await renderTab({
      applications: [OWN_APP],
      files: [
        { id: 'f-1', name: 'a.pdf' },
        { id: 'f-2', name: 'b.pdf' },
      ],
      teamCount: 3,
      unlinkAnswer: () => answer.asObservable(),
    });
    expect(storeRadio()).toBeChecked();

    await userEvent.setup().click(linkRadio());
    fixture.detectChanges();

    expect(open).toHaveBeenCalledExactlyOnceWith(
      PlayerUnlinkDialogComponent,
      expect.objectContaining({
        data: {
          applicationCount: 1,
          fileCount: 2,
          teamCount: 3,
          canDeleteTeams: true,
        } satisfies PlayerUnlinkData,
      }),
    );
    expect(linkRadio()).toBeChecked();
    expect(await templateSelects(fixture)).toHaveLength(1);
    answer.next({ applications: true, files: true, teams: false });
    answer.complete();
    fixture.detectChanges();

    expect(
      playerViewApi.deleteMselPlayerViewStore,
    ).toHaveBeenCalledExactlyOnceWith('msel-1', true, true, false);
    expect(linkRadio()).toBeChecked();
  });

  /**
   * Verifies: deleting the teams as well reloads them, since the API deleted them with their Player roles and members.
   * Interacts with: MatDialog.open (stub), MselPlayerViewService.deleteMselPlayerViewStore (stub), TeamService.getTeamsByMsel (stub).
   * Data: MSEL role Owner; a MSEL storing one application and two teams; the planner deletes all three kinds.
   */
  it('reloads the teams when they are deleted too', async () => {
    const { fixture, playerViewApi, teamApi } = await renderTab({
      applications: [OWN_APP],
      teamCount: 2,
      unlinkAnswer: () => of({ applications: true, files: true, teams: true }),
    });

    await userEvent.setup().click(linkRadio());
    fixture.detectChanges();

    expect(
      playerViewApi.deleteMselPlayerViewStore,
    ).toHaveBeenCalledExactlyOnceWith('msel-1', true, true, true);
    expect(teamApi.getTeamsByMsel).toHaveBeenCalledWith('msel-1');
  });

  /**
   * Verifies: confirming with nothing checked deletes nothing and links with the stored view kept.
   * Interacts with: MatDialog.open (stub), MselPlayerViewService.deleteMselPlayerViewStore (stub).
   * Data: MSEL role Owner; a MSEL storing one application; the planner unchecks everything.
   */
  it('deletes nothing when nothing is checked', async () => {
    const { fixture, playerViewApi } = await renderTab({
      applications: [OWN_APP],
      unlinkAnswer: () =>
        of({ applications: false, files: false, teams: false }),
    });

    await userEvent.setup().click(linkRadio());
    fixture.detectChanges();

    expect(playerViewApi.deleteMselPlayerViewStore).not.toHaveBeenCalled();
    expect(linkRadio()).toBeChecked();
    expect(await templateSelects(fixture)).toHaveLength(1);
  });

  /**
   * Verifies: cancelling the dialog goes back to Store in Blueprint with the stored view as it was.
   * Interacts with: MatDialog.open (stub, closes with nothing), keepStoreSource.
   * Data: MSEL role Owner; a MSEL storing one application; the planner cancels.
   */
  it('goes back to Store in Blueprint on Cancel', async () => {
    // a dialog closes after the click that opened it
    const answer = new Subject<PlayerUnlinkChoice | undefined>();
    const { fixture, playerViewApi } = await renderTab({
      applications: [OWN_APP],
      unlinkAnswer: () => answer.asObservable(),
    });

    await userEvent.setup().click(linkRadio());
    fixture.detectChanges();
    answer.next(undefined);
    answer.complete();
    fixture.detectChanges();

    expect(playerViewApi.deleteMselPlayerViewStore).not.toHaveBeenCalled();
    expect(storeRadio()).toBeChecked();
    expect(await templateSelects(fixture)).toEqual([]);
    expect(ownPanelsShown(fixture)).toBe(true);
  });

  /**
   * Verifies: an editor may switch the source and store, as the API allows, but not change the template, which is one of the MSEL's settings.
   * Interacts with: canEditTemplate, canStore.
   * Data: MSEL role Editor; a MSEL linked to Exercise Template.
   */
  it('lets an editor store the view but not change the template', async () => {
    await renderTab({ myRoles: [MselRole.Editor], mselExtra: LINKED });

    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^(Link|Unlink)$/ }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByText('Exercise Template').length).toBeGreaterThan(0);
    expect(storeRadio()).toBeEnabled();
  });

  /**
   * Verifies: the unlink dialog does not offer an editor the teams, which, like the template, only the MSEL's owner or EditMsels changes.
   * Interacts with: canEditTemplate, MatDialog.open (stub).
   * Data: MSEL role Editor; a MSEL storing one application and one team, switched to Link to Player.
   */
  it("doesn't let an editor delete the teams", async () => {
    const { fixture, open } = await renderTab({
      myRoles: [MselRole.Editor],
      applications: [OWN_APP],
      teamCount: 1,
    });

    await userEvent.setup().click(linkRadio());
    fixture.detectChanges();

    expect(open).toHaveBeenCalledExactlyOnceWith(
      PlayerUnlinkDialogComponent,
      expect.objectContaining({
        data: expect.objectContaining({ canDeleteTeams: false }),
      }),
    );
  });

  /**
   * Verifies: a viewer sees the linked template but can neither change the source nor the template.
   * Interacts with: canEditTemplate, canStore.
   * Data: MSEL role Viewer; a MSEL linked to Exercise Template.
   */
  it('shows a viewer the template without the controls', async () => {
    await renderTab({ myRoles: [MselRole.Viewer], mselExtra: LINKED });

    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(linkRadio()).toBeDisabled();
    expect(storeRadio()).toBeDisabled();
  });

  /**
   * Verifies: EditMsels changes the template and the source without a role on the MSEL.
   * Interacts with: canEditTemplate, canStore, hasPermission.
   * Data: EditMsels; no MSEL role; a MSEL linked to Exercise Template.
   */
  it('lets EditMsels change the template and the source', async () => {
    const { fixture } = await renderTab({
      permissions: [SystemPermission.EditMsels],
      myRoles: [],
      mselExtra: LINKED,
    });

    expect(await templateSelects(fixture)).toHaveLength(1);
    expect(storeRadio()).toBeEnabled();
  });

  /**
   * Verifies: while the integrations are deployed the template and the source are locked, and the tab says how to unlock them.
   * Interacts with: integrationsLocked, canEditTemplate, canStore.
   * Data: MSEL role Owner; a deployed MSEL with a Player view, linked to Exercise Template.
   */
  it('locks the template while the integrations are deployed', async () => {
    await renderTab({
      mselExtra: {
        ...LINKED,
        status: MselItemStatus.Deployed,
        playerViewId: 'view-1',
      },
    });

    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(linkRadio()).toBeDisabled();
    expect(storeRadio()).toBeDisabled();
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

    expect(await optionTexts(select)).toEqual([
      '-- None --',
      'Old Template (not listed by Player)',
    ]);
    expect(
      screen.getByText(/Player view templates could not be loaded/),
    ).toBeInTheDocument();
    expect(
      screen.getByTitle('Open view template in Player').getAttribute('href'),
    ).toBe('http://player.example/view/tpl-9');
  });
});
