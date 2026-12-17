// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSelectHarness } from '@angular/material/select/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { Observable, of, throwError } from 'rxjs';
import { CrucibleDialogService } from '@cmusei/crucible-common';
import {
  Msel,
  MselItemStatus,
  MselRole,
  PlayerApplication,
  PlayerApplicationService,
  PlayerApplicationTeam,
  PlayerApplicationTeamService,
  PlayerFile,
  PlayerFileEdit,
  PlayerFileService,
  SystemPermission,
  SystemPermissionsService,
  Team,
} from 'src/app/generated/blueprint.api';
import { MselStore } from 'src/app/data/msel/msel.store';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { PlayerApplicationTeamDataService } from 'src/app/data/team/player-application-team-data.service';
import { TeamStore } from 'src/app/data/team/team.store';
import { ApiStub } from 'src/app/test-utils/api-stub';
import {
  dialogRefStub,
  dismissedDialogRefStub,
} from 'src/app/test-utils/dialog-refs';
import { permissionApiStubs } from 'src/app/test-utils/mock-permission-data.service';
import { renderComponent } from 'src/app/test-utils/render-component';
import { PlayerFileRenameDialogComponent } from '../player-file-rename-dialog/player-file-rename-dialog.component';
import { PlayerFileListComponent } from './player-file-list.component';

const ME = 'user-me';
const BLUE: Team = {
  id: 't-blue',
  mselId: 'msel-1',
  name: 'Blue Team',
  shortName: 'BLUE',
};
const RED: Team = {
  id: 't-red',
  mselId: 'msel-1',
  name: 'Red Team',
  shortName: 'RED',
};
// another MSEL's team, which the MSEL's files cannot go to
const OTHER: Team = {
  id: 't-other',
  mselId: 'msel-2',
  name: 'Other Team',
  shortName: 'OTHER',
};
const BRIEFING: PlayerFile = {
  id: 'file-1',
  mselId: 'msel-1',
  name: 'briefing.pdf',
  contentType: 'application/pdf',
  size: 2048,
  teamIds: ['t-blue'],
};
const MAP: PlayerFile = {
  id: 'file-2',
  mselId: 'msel-1',
  name: 'map.png',
  contentType: 'image/png',
  size: 3 * 1024 * 1024,
  teamIds: ['t-red', 't-blue'],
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

async function renderList(
  overrides: {
    permissions?: SystemPermission[];
    myRoles?: MselRole[];
    mselExtra?: Partial<Msel>;
    files?: () => Observable<PlayerFile[]>;
    links?: PlayerApplicationTeam[];
    renamed?: string;
  } = {},
) {
  const {
    permissions = [],
    myRoles = [MselRole.Owner],
    mselExtra = {},
    files = () => of(structuredClone([BRIEFING, MAP])),
    links = [],
    renamed,
  } = overrides;
  const fileApi = {
    getMselPlayerFiles: vi.fn(() => files()),
    // the API answers the MSEL's files after the upload
    uploadMselPlayerFiles: vi.fn(
      (_id: string, toUpload: Blob[], teamIds: string[]) =>
        of<PlayerFile[]>([
          structuredClone(BRIEFING),
          structuredClone(MAP),
          ...toUpload.map((f, i) => ({
            id: `new-${i}`,
            mselId: 'msel-1',
            name: (f as File).name,
            size: f.size,
            teamIds,
          })),
        ]),
    ),
    updatePlayerFile: vi.fn((id: string, edit: PlayerFileEdit) =>
      of<PlayerFile>({
        ...structuredClone([BRIEFING, MAP].find((f) => f.id === id)),
        ...edit,
      }),
    ),
    deletePlayerFile: vi.fn(() => of<unknown>(null)),
    downloadPlayerFile: vi.fn(() => of(new Blob(['%PDF']))),
  } satisfies ApiStub<PlayerFileService>;
  const applicationApi = {
    createPlayerApplication: vi.fn((application: PlayerApplication) =>
      of(structuredClone(application)),
    ),
  } satisfies ApiStub<PlayerApplicationService>;
  const linkApi = {
    getMselPlayerApplicationTeams: vi.fn(() => of(structuredClone(links))),
    createPlayerApplicationTeam: vi.fn((link: PlayerApplicationTeam) =>
      of<PlayerApplicationTeam>({ ...link, id: `link-${link.teamId}` }),
    ),
  } satisfies ApiStub<PlayerApplicationTeamService>;
  // The user confirms every dialog.
  const confirm = vi.fn(() => dialogRefStub<unknown, boolean>(true).dialogRef);
  const open = vi.fn(() =>
    renamed === undefined
      ? dismissedDialogRefStub<unknown, string>().dialogRef
      : dialogRefStub<unknown, string>(renamed).dialogRef,
  );
  const permissionApis = permissionApiStubs({ system: permissions });
  const rendered = await renderComponent(PlayerFileListComponent, {
    providers: [
      {
        provide: SystemPermissionsService,
        useValue: permissionApis.systemPermissions,
      },
      PermissionDataService,
      { provide: PlayerFileService, useValue: fileApi },
      { provide: PlayerApplicationService, useValue: applicationApi },
      { provide: PlayerApplicationTeamService, useValue: linkApi },
      {
        provide: CrucibleDialogService,
        useValue: { confirm } satisfies Pick<CrucibleDialogService, 'confirm'>,
      },
      {
        provide: MatDialog,
        useValue: { open } satisfies Pick<MatDialog, 'open'>,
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
          store.set([RED, OTHER, BLUE]);
          return store;
        },
      },
    ],
    inputs: { loggedInUserId: ME },
  });
  // ngModel applies [disabled] in a microtask.
  await rendered.fixture.whenStable();
  rendered.fixture.detectChanges();
  return { ...rendered, fileApi, applicationApi, linkApi, confirm, open };
}

const fileTable = () => screen.getByRole('table');
const fileRow = (name: string) =>
  within(within(fileTable()).getByText(name).closest('tr') as HTMLElement);
const fileInput = (fixture: ComponentFixture<unknown>) =>
  fixture.nativeElement.querySelector('input[type="file"]') as HTMLInputElement;
const selects = (fixture: ComponentFixture<unknown>, ancestor: string) =>
  TestbedHarnessEnvironment.loader(fixture).getAllHarnesses(
    MatSelectHarness.with({ ancestor }),
  );
const optionTexts = async (select: MatSelectHarness) =>
  Promise.all((await select.getOptions()).map((o) => o.getText()));

describe('PlayerFileListComponent', () => {
  /**
   * Verifies: the MSEL's files are listed with their sizes, and the owner can change each one's teams, chosen from the MSEL's own.
   * Interacts with: PlayerFileService.getMselPlayerFiles (stub), the per-file Teams select (MatSelectHarness), TeamStore.
   * Data: MSEL role Owner; briefing.pdf (2 KB, Blue) and map.png (3 MB, Red and Blue); teams Blue, Red and another MSEL's Other.
   */
  it("lists the MSEL's files with their sizes and teams", async () => {
    const { fixture, fileApi } = await renderList();

    expect(fileApi.getMselPlayerFiles).toHaveBeenCalledExactlyOnceWith(
      'msel-1',
    );
    expect(fileRow('briefing.pdf').getByText('2.0 KB')).toBeInTheDocument();
    expect(fileRow('map.png').getByText('3.0 MB')).toBeInTheDocument();
    const [briefingTeams, mapTeams] = await selects(fixture, '.file-teams');
    expect(await briefingTeams.getValueText()).toBe('BLUE');
    expect(await mapTeams.getValueText()).toBe('BLUE, RED');
    await briefingTeams.open();
    expect(await optionTexts(briefingTeams)).toEqual(['BLUE', 'RED']);
  });

  /**
   * Verifies: a viewer sees each file's team names and may download it, but cannot upload, rename, delete or change teams.
   * Interacts with: canEdit, teamNames.
   * Data: MSEL role Viewer; briefing.pdf (Blue) and map.png (Red and Blue).
   */
  it('shows a viewer the files without the edit controls', async () => {
    const { fixture } = await renderList({ myRoles: [MselRole.Viewer] });

    expect(fileRow('map.png').getByText('BLUE, RED')).toBeInTheDocument();
    expect(
      fileRow('map.png').getByRole('button', { name: /Download/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Rename|Delete|Create/ }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();
    expect(fileInput(fixture)).toBeNull();
  });

  /**
   * Verifies: EditMsels edits the files without a role on the MSEL.
   * Interacts with: canEdit, PermissionDataService.hasPermission.
   * Data: EditMsels; no MSEL role.
   */
  it('lets EditMsels edit the files', async () => {
    await renderList({
      permissions: [SystemPermission.EditMsels],
      myRoles: [],
    });

    expect(screen.getByRole('button', { name: 'Upload' })).toBeInTheDocument();
    expect(
      fileRow('briefing.pdf').getByRole('button', {
        name: 'Delete briefing.pdf',
      }),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: an editor, who may not change the MSEL's Player applications, may not change its files either.
   * Interacts with: canEdit.
   * Data: MSEL role Editor.
   */
  it("keeps an editor from changing the MSEL's files", async () => {
    await renderList({ myRoles: [MselRole.Editor] });

    expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull();
  });

  /**
   * Verifies: while the integrations are deployed the files can be downloaded but not changed.
   * Interacts with: integrationsLocked, canEdit.
   * Data: MSEL role Owner; a deployed MSEL with a Player view.
   */
  it('locks the files while the integrations are deployed', async () => {
    await renderList({
      mselExtra: { status: MselItemStatus.Deployed, playerViewId: 'view-1' },
    });

    expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Rename|Delete/ })).toBeNull();
    expect(
      fileRow('briefing.pdf').getByRole('button', {
        name: 'Download briefing.pdf',
      }),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: chosen files are staged and wait for a team; All teams picks every MSEL team, and Upload sends the staged files to them and lists the answer.
   * Interacts with: the hidden file input (userEvent.upload), the All teams checkbox, Upload, PlayerFileService.uploadMselPlayerFiles (stub).
   * Data: MSEL role Owner; notes.txt (5 bytes), chosen twice; teams Blue and Red.
   */
  it('uploads the chosen files to the chosen teams', async () => {
    const { fixture, fileApi } = await renderList();
    const user = userEvent.setup();
    const notes = new File(['notes'], 'notes.txt', { type: 'text/plain' });

    await user.upload(fileInput(fixture), notes);
    await user.upload(fileInput(fixture), notes);
    fixture.detectChanges();
    const staged = within(
      screen.getByRole('list', { name: 'Files to upload' }),
    );
    expect(staged.getAllByRole('listitem')).toHaveLength(1);
    expect(staged.getByText('5 B')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload' })).toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: 'All teams' }));
    fixture.detectChanges();
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    fixture.detectChanges();

    expect(fileApi.uploadMselPlayerFiles).toHaveBeenCalledExactlyOnceWith(
      'msel-1',
      [notes],
      ['t-blue', 't-red'],
    );
    expect(fileRow('notes.txt').getByText('5 B')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Files to upload' })).toBeNull();
  });

  /**
   * Verifies: a file that fails to upload stays staged to be retried.
   * Interacts with: Upload, PlayerFileService.uploadMselPlayerFiles (stub, 400).
   * Data: MSEL role Owner; notes.txt to Red.
   */
  it('keeps a file that failed to upload staged', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { fixture, fileApi } = await renderList();
    fileApi.uploadMselPlayerFiles.mockReturnValueOnce(
      throwError(() => ({ status: 400, error: { title: 'Too big' } })),
    );
    const user = userEvent.setup();

    await user.upload(fileInput(fixture), new File(['notes'], 'notes.txt'));
    const [teams] = await selects(fixture, '.team-select');
    await teams.clickOptions({ text: 'RED' });
    fixture.detectChanges();
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    fixture.detectChanges();

    expect(fileApi.uploadMselPlayerFiles).toHaveBeenCalledWith(
      'msel-1',
      [expect.objectContaining({ name: 'notes.txt' })],
      ['t-red'],
    );
    expect(
      within(screen.getByRole('list', { name: 'Files to upload' })).getByText(
        'notes.txt',
      ),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: changing a file's teams saves them with its name.
   * Interacts with: the per-file Teams select (MatSelectHarness), PlayerFileService.updatePlayerFile (stub).
   * Data: MSEL role Owner; briefing.pdf on Blue, given Red too.
   */
  it("saves a file's new teams", async () => {
    const { fixture, fileApi } = await renderList();
    const [briefingTeams] = await selects(fixture, '.file-teams');

    await briefingTeams.clickOptions({ text: 'RED' });
    fixture.detectChanges();

    expect(fileApi.updatePlayerFile).toHaveBeenCalledExactlyOnceWith('file-1', {
      name: 'briefing.pdf',
      teamIds: ['t-blue', 't-red'],
    });
    expect(await briefingTeams.getValueText()).toBe('BLUE, RED');
  });

  /**
   * Verifies: a file keeps at least one team: removing its last one saves nothing.
   * Interacts with: the per-file Teams select (MatSelectHarness), PlayerFileService.updatePlayerFile (stub).
   * Data: MSEL role Owner; briefing.pdf on Blue only.
   */
  it("keeps a file's last team", async () => {
    const { fixture, fileApi } = await renderList();
    const [briefingTeams] = await selects(fixture, '.file-teams');

    await briefingTeams.clickOptions({ text: 'BLUE' });
    fixture.detectChanges();

    expect(fileApi.updatePlayerFile).not.toHaveBeenCalled();
  });

  /**
   * Verifies: Rename opens the rename dialog with the file's name and saves the name it closes with, keeping the teams.
   * Interacts with: MatDialog.open (stub, closes with briefing-v2.pdf), PlayerFileService.updatePlayerFile (stub).
   * Data: MSEL role Owner; briefing.pdf on Blue.
   */
  it('renames a file through the rename dialog', async () => {
    const { fixture, fileApi, open } = await renderList({
      renamed: 'briefing-v2.pdf',
    });

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Rename briefing.pdf' }));
    fixture.detectChanges();

    expect(open).toHaveBeenCalledExactlyOnceWith(
      PlayerFileRenameDialogComponent,
      expect.objectContaining({
        width: '480px',
        data: { name: 'briefing.pdf' },
      }),
    );
    expect(fileApi.updatePlayerFile).toHaveBeenCalledExactlyOnceWith('file-1', {
      name: 'briefing-v2.pdf',
      teamIds: ['t-blue'],
    });
    expect(
      within(fileTable()).getByText('briefing-v2.pdf'),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: a dismissed rename saves nothing.
   * Interacts with: MatDialog.open (stub, dismissed), PlayerFileService.updatePlayerFile (stub).
   * Data: MSEL role Owner; briefing.pdf.
   */
  it('saves nothing when the rename is dismissed', async () => {
    const { fileApi } = await renderList();

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Rename briefing.pdf' }));

    expect(fileApi.updatePlayerFile).not.toHaveBeenCalled();
  });

  /**
   * Verifies: Delete asks first, then deletes the file and drops its row.
   * Interacts with: CrucibleDialogService.confirm (stub, confirms), PlayerFileService.deletePlayerFile (stub).
   * Data: MSEL role Owner; map.png.
   */
  it('deletes a file once confirmed', async () => {
    const { fixture, fileApi, confirm } = await renderList();

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Delete map.png' }));
    fixture.detectChanges();

    expect(confirm).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: 'Delete File', confirmText: 'Delete' }),
    );
    expect(fileApi.deletePlayerFile).toHaveBeenCalledExactlyOnceWith('file-2');
    expect(within(fileTable()).queryByText('map.png')).toBeNull();
  });

  /**
   * Verifies: Download saves the file under its own name.
   * Interacts with: PlayerFileService.downloadPlayerFile (stub), URL.createObjectURL (stub), HTMLAnchorElement.click (spy).
   * Data: MSEL role Viewer; briefing.pdf.
   */
  it('downloads a file under its name', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:briefing');
    URL.revokeObjectURL = vi.fn();
    let downloaded = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloaded = this.download;
    });
    const { fileApi } = await renderList({ myRoles: [MselRole.Viewer] });

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Download briefing.pdf' }));

    expect(fileApi.downloadPlayerFile).toHaveBeenCalledExactlyOnceWith(
      'file-1',
    );
    expect(downloaded).toBe('briefing.pdf');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:briefing');
  });

  /**
   * Verifies: Create application adds a Player application that shows the file, last in each of the file's teams' order.
   * Interacts with: PlayerApplicationService.createPlayerApplication (stub), PlayerApplicationTeamService.createPlayerApplicationTeam (stub), PlayerApplicationTeamDataService.
   * Data: MSEL role Owner; map.png on Red and Blue; Blue already shows two applications, at orders 1 and 4; Red shows none.
   */
  it("creates an application showing a file to the file's teams", async () => {
    const { fixture, applicationApi, linkApi } = await renderList({
      links: [
        {
          id: 'l-1',
          playerApplicationId: 'a-1',
          teamId: 't-blue',
          displayOrder: 1,
        },
        {
          id: 'l-2',
          playerApplicationId: 'a-2',
          teamId: 't-blue',
          displayOrder: 4,
        },
      ],
    });
    TestBed.inject(
      PlayerApplicationTeamDataService,
    ).getPlayerApplicationTeamsFromApi('msel-1');

    await userEvent.setup().click(
      screen.getByRole('button', {
        name: 'Create a Player application showing map.png',
      }),
    );
    fixture.detectChanges();

    expect(
      applicationApi.createPlayerApplication,
    ).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        mselId: 'msel-1',
        name: 'map.png',
        url: '{playerUrl}/file?id=file-2&name=map.png',
        embeddable: true,
      }),
    );
    const id = applicationApi.createPlayerApplication.mock.calls[0][0].id;
    expect(
      linkApi.createPlayerApplicationTeam.mock.calls.map(([link]) => link),
    ).toEqual([
      { playerApplicationId: id, teamId: 't-red', displayOrder: 1 },
      { playerApplicationId: id, teamId: 't-blue', displayOrder: 5 },
    ]);
  });

  /**
   * Verifies: files that fail to load are reported in place of the table.
   * Interacts with: PlayerFileService.getMselPlayerFiles (stub, 500), loadError.
   * Data: MSEL role Owner.
   */
  it('reports files that could not be loaded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await renderList({ files: () => throwError(() => ({ status: 500 })) });

    expect(
      screen.getByText("The MSEL's Player files could not be loaded."),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  /**
   * Verifies: storing a view template in Blueprint, which replaces the files, reloads them; other MSEL changes do not.
   * Interacts with: MselStore.update, PlayerFileService.getMselPlayerFiles (stub).
   * Data: MSEL role Owner; the MSEL renamed, then stored from a template.
   */
  it('reloads the files when a view template is stored', async () => {
    const { fileApi } = await renderList();
    const store = TestBed.inject(MselStore);

    store.update('msel-1', { name: 'Exercise Beta' });
    expect(fileApi.getMselPlayerFiles).toHaveBeenCalledTimes(1);
    store.update('msel-1', {
      playerViewStoredDate: new Date('2026-12-16T15:00:00Z'),
    });

    expect(fileApi.getMselPlayerFiles).toHaveBeenCalledTimes(2);
  });

  /**
   * Verifies: a MSEL with no teams says to add one, since every file needs a team.
   * Interacts with: mselTeams, the All teams checkbox.
   * Data: MSEL role Owner; only another MSEL's team.
   */
  it('asks for a team when the MSEL has none', async () => {
    const { fixture } = await renderList();
    TestBed.inject(TeamStore).set([OTHER]);
    fixture.detectChanges();

    expect(
      screen.getByText('Add a team on the Teams tab to give it files.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'All teams' })).toBeDisabled();
  });
});
