// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ComponentFixture } from '@angular/core/testing';
import { MatSelectHarness } from '@angular/material/select/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { NEVER, Observable, of, Subject, throwError } from 'rxjs';
import {
  ComnSettingsService,
  CrucibleDialogService,
} from '@cmusei/crucible-common';
import {
  CasterDirectory,
  CasterService,
  Msel,
  MselCasterExport,
  MselCasterExportService,
  MselCasterImportResult,
  MselItemStatus,
  MselRole,
  MselService,
  SystemPermission,
  SystemPermissionsService,
} from 'src/app/generated/blueprint.api';
import { MselStore } from 'src/app/data/msel/msel.store';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { ApiStub } from 'src/app/test-utils/api-stub';
import { dialogRefStub } from 'src/app/test-utils/dialog-refs';
import { permissionApiStubs } from 'src/app/test-utils/mock-permission-data.service';
import { renderComponent } from 'src/app/test-utils/render-component';
import { MselCasterTabComponent } from './msel-caster-tab.component';

const ME = 'user-me';
const BASE: CasterDirectory = {
  id: 'dir-1',
  name: 'Base',
  projectId: 'proj-1',
  projectName: 'Range',
};
const EXTENDED: CasterDirectory = {
  id: 'dir-2',
  name: 'Extended',
  projectId: 'proj-1',
  projectName: 'Range',
};
// a copy of Topology's directory Range, below its root directory Root
const COPY: MselCasterExport = {
  mselId: 'msel-1',
  projectName: 'Topology',
  sourceDirectoryId: 'src-dir',
  dateExported: new Date('2026-11-01T12:00:00Z'),
  exportedByName: 'Pat Planner',
  directories: [
    {
      level: 0,
      name: 'Root',
      files: [{ name: 'providers.tf', content: 'terraform {}' }],
    },
    { level: 1, name: 'Range', files: [] },
  ],
  entries: [
    { path: 'main.tf', workspace: null, content: 'variable "blue" {}' },
    {
      path: '__Workspaces__/topology/topology.auto.tfvars',
      workspace: 'topology',
      content: 'blue = "x"',
    },
  ],
  warnings: [],
  contentsIncluded: true,
};
// the linked directory Base, as Caster has it now
const LINKED: MselCasterExport = {
  mselId: 'msel-1',
  projectName: 'Range',
  sourceDirectoryId: 'dir-1',
  directories: [
    {
      level: 0,
      name: 'Shared',
      files: [{ name: 'versions.tf', content: 'terraform {}' }],
    },
    { level: 1, name: 'Base', files: [] },
  ],
  entries: [{ path: 'base.tf', workspace: null, content: 'resource "x" {}' }],
  warnings: [],
  contentsIncluded: true,
};

function msel(myRoles: MselRole[] = [], extra: Partial<Msel> = {}): Msel {
  return {
    id: 'msel-1',
    name: 'Exercise Alpha',
    status: MselItemStatus.Pending,
    usePlayer: true,
    useCaster: true,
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
    copy?: MselCasterExport | null;
    copyAnswer?: () => Observable<MselCasterExport | null>;
    directories?: CasterDirectory[];
    // what reading the linked directory answers
    linkedAnswer?: () => Observable<MselCasterExport | null>;
    // what Create Caster Directory answers
    importAnswer?: () => Observable<MselCasterImportResult>;
    // whether the user confirms every dialog
    confirms?: boolean;
  } = {},
) {
  const {
    permissions = [],
    myRoles = [MselRole.Owner],
    mselExtra = {},
    copy = null,
    copyAnswer = () => of(structuredClone(copy)),
    directories = [BASE, EXTENDED],
    linkedAnswer = () => of(structuredClone(LINKED)),
    importAnswer = () =>
      of<MselCasterImportResult>({
        casterDirectoryId: 'dir-new',
        lockedFiles: [],
        warnings: [],
        msel: { ...msel(myRoles, mselExtra), casterDirectoryId: 'dir-new' },
      }),
    confirms = true,
  } = overrides;
  const casterApi = {
    getCasterDirectories: vi.fn(() => of(structuredClone(directories))),
  } satisfies ApiStub<CasterService>;
  const copyApi = {
    getMselCasterExport: vi.fn<
      (id: string) => Observable<MselCasterExport | null>
    >(() => copyAnswer()),
    captureMselCasterExport: vi.fn(() =>
      of<MselCasterExport>({
        ...structuredClone(COPY),
        projectName: 'Range Project',
      }),
    ),
    deleteMselCasterExport: vi.fn(() => of<unknown>(null)),
    getMselCasterDirectory: vi.fn<
      (id: string) => Observable<MselCasterExport | null>
    >(() => linkedAnswer()),
    importMselCasterExport: vi.fn<
      (id: string) => Observable<MselCasterImportResult>
    >(() => importAnswer()),
  } satisfies ApiStub<MselCasterExportService>;
  const mselApi = {
    updateMsel: vi.fn((_id: string, body: Msel) => of(structuredClone(body))),
    // after a copy is stored the API has unlinked the MSEL's directory
    getMsel: vi.fn(() =>
      of({ ...msel(myRoles, mselExtra), casterDirectoryId: null }),
    ),
  } satisfies ApiStub<MselService>;
  // The user confirms every dialog, unless told not to.
  const confirm = vi.fn(
    () => dialogRefStub<unknown, boolean>(confirms).dialogRef,
  );
  const permissionApis = permissionApiStubs({ system: permissions });
  const rendered = await renderComponent(MselCasterTabComponent, {
    providers: [
      {
        provide: SystemPermissionsService,
        useValue: permissionApis.systemPermissions,
      },
      PermissionDataService,
      { provide: CasterService, useValue: casterApi },
      { provide: MselCasterExportService, useValue: copyApi },
      { provide: MselService, useValue: mselApi },
      {
        provide: CrucibleDialogService,
        useValue: { confirm } satisfies Pick<CrucibleDialogService, 'confirm'>,
      },
      {
        provide: ComnSettingsService,
        useValue: {
          settings: { CasterUrl: 'http://caster.example' },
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
  return { ...rendered, casterApi, copyApi, mselApi, confirm };
}

const directorySelects = (fixture: ComponentFixture<unknown>) =>
  TestbedHarnessEnvironment.loader(fixture).getAllHarnesses(
    MatSelectHarness.with({ ancestor: '.link-select' }),
  );
const startFromSelect = (fixture: ComponentFixture<unknown>) =>
  TestbedHarnessEnvironment.loader(fixture).getHarness(
    MatSelectHarness.with({ ancestor: '.start-from' }),
  );
const button = (name: string) => screen.getByRole('button', { name });
const linkRadio = () => screen.getByRole('radio', { name: 'Link to Caster' });
const storeRadio = () =>
  screen.getByRole('radio', { name: 'Store in Blueprint' });
const REMOVED_ACTIONS =
  /Store a Copy Now|Import into Caster|Create Caster Directory|Delete the Copy|Replace Stored Copy|Save Changes|Cancel Changes/;
const fileHeaders = () =>
  screen
    .getAllByRole('button', { expanded: false })
    .map((b) => b.textContent.trim());
const storedDirectoryId = () =>
  TestBed.inject(MselStore).getValue().entities['msel-1'].casterDirectoryId;

describe('MselCasterTabComponent', () => {
  /**
   * Verifies: a MSEL with no directory, a new one included, is stored in Blueprint: Start From begins on None with the
   * directories Caster lists, Create waits for one, and none of the removed copy actions are offered.
   * Interacts with: CasterService.getCasterDirectories (stub), the source radio group, the Start From select (MatSelectHarness).
   * Data: MSEL role Owner; a pending MSEL using Player and Caster with no directory and no copy; Range / Base and Range / Extended.
   */
  it('stores a MSEL with no directory in Blueprint, starting from None', async () => {
    const { fixture, copyApi } = await renderTab();

    expect(storeRadio()).toBeChecked();
    const select = await startFromSelect(fixture);
    expect(await select.getValueText()).toBe('-- None --');
    await select.open();
    expect(
      await Promise.all((await select.getOptions()).map((o) => o.getText())),
    ).toEqual(['-- None --', 'Range / Base', 'Range / Extended']);
    await select.close();
    expect(button('Create Stored Copy')).toBeDisabled();
    expect(screen.getByText('No copy is stored.')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: REMOVED_ACTIONS }),
    ).not.toBeInTheDocument();
    expect(copyApi.getMselCasterDirectory).not.toHaveBeenCalled();
  });

  /**
   * Verifies: Store a copy from Start From copies the chosen directory into the MSEL without asking, and shows the copy.
   * Interacts with: the Start From select, Create Stored Copy, MselCasterExportService.captureMselCasterExport (stub),
   * CrucibleDialogService.confirm (stub).
   * Data: MSEL role Owner; a pending MSEL with no directory and no copy; Range / Extended chosen.
   */
  it('creates a stored copy from Start From', async () => {
    const { fixture, copyApi, confirm } = await renderTab();

    await (
      await startFromSelect(fixture)
    ).clickOptions({
      text: 'Range / Extended',
    });
    fixture.detectChanges();
    await userEvent.setup().click(button('Create Stored Copy'));
    fixture.detectChanges();

    expect(copyApi.captureMselCasterExport).toHaveBeenCalledExactlyOnceWith(
      'msel-1',
      'dir-2',
    );
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByText('Range Project')).toBeInTheDocument();
    expect(fixture.nativeElement.querySelector('.start-from')).toBeNull();
  });

  /**
   * Verifies: Start From waits until the copy is known to be absent, so it is never offered over a copy still loading.
   * Interacts with: copyLoaded, the Start From row.
   * Data: MSEL role Owner; a pending MSEL with no directory whose copy request never answers.
   */
  it('offers Start From only once the copy is known to be absent', async () => {
    const { fixture } = await renderTab({ copyAnswer: () => NEVER });

    expect(storeRadio()).toBeChecked();
    expect(fixture.nativeElement.querySelector('.start-from')).toBeNull();
  });

  /**
   * Verifies: Link to Caster offers the directories behind a Link button that waits for one, holds the choice until Link, and
   * Link saves it as one of the MSEL's settings.
   * Interacts with: the source radio group, the Caster Directory select (MatSelectHarness), Link, MselService.updateMsel (stub), MselStore.
   * Data: MSEL role Owner; a pending MSEL with no directory and no copy; Range / Extended chosen.
   */
  it('links a chosen Caster directory', async () => {
    const { fixture, mselApi } = await renderTab();
    const user = userEvent.setup();
    await user.click(linkRadio());
    fixture.detectChanges();
    const [select] = await directorySelects(fixture);

    expect(button('Link')).toBeDisabled();
    await select.open();
    expect(
      await Promise.all((await select.getOptions()).map((o) => o.getText())),
    ).toEqual(['-- None --', 'Range / Base', 'Range / Extended']);
    await select.clickOptions({ text: 'Range / Extended' });
    fixture.detectChanges();
    expect(fixture.componentInstance.hasPendingChanges()).toBe(true);
    expect(mselApi.updateMsel).not.toHaveBeenCalled();
    await user.click(button('Link'));
    fixture.detectChanges();

    expect(mselApi.updateMsel).toHaveBeenCalledExactlyOnceWith(
      'msel-1',
      expect.objectContaining({ casterDirectoryId: 'dir-2' }),
    );
    expect(storedDirectoryId()).toBe('dir-2');
    expect(fixture.componentInstance.hasPendingChanges()).toBe(false);
    expect(linkRadio()).toBeChecked();
    expect(button('Link')).toBeDisabled();
  });

  /**
   * Verifies: Link waits for a directory other than the linked one, and there are no Save Changes or Cancel Changes buttons.
   * Interacts with: the Caster Directory select, Link.
   * Data: MSEL role Owner; a pending MSEL linked to dir-1; Range / Extended chosen, then Range / Base again.
   */
  it('enables Link only for another directory', async () => {
    const { fixture } = await renderTab({
      mselExtra: { casterDirectoryId: 'dir-1' },
    });
    const [select] = await directorySelects(fixture);

    expect(linkRadio()).toBeChecked();
    expect(await select.getValueText()).toBe('Range / Base');
    expect(button('Link')).toBeDisabled();
    await select.clickOptions({ text: 'Range / Extended' });
    fixture.detectChanges();
    expect(button('Link')).toBeEnabled();
    await select.clickOptions({ text: 'Range / Base' });
    fixture.detectChanges();

    expect(button('Link')).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: REMOVED_ACTIONS }),
    ).not.toBeInTheDocument();
  });

  /**
   * Verifies: linking another directory while a copy is stored asks first, since the API deletes the copy of the old one, and the tab drops it once saved.
   * Interacts with: the Caster Directory select, Link, CrucibleDialogService.confirm (stub, confirms), MselService.updateMsel (stub).
   * Data: MSEL role Owner; a pending MSEL linked to dir-1 with a copy; Range / Extended chosen.
   */
  it('asks before linking another directory replaces the copy', async () => {
    const { fixture, mselApi, confirm } = await renderTab({
      copy: COPY,
      mselExtra: { casterDirectoryId: 'dir-1' },
    });
    const [select] = await directorySelects(fixture);

    await select.clickOptions({ text: 'Range / Extended' });
    fixture.detectChanges();
    await userEvent.setup().click(button('Link'));
    fixture.detectChanges();

    expect(confirm).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'Link Another Directory',
        confirmText: 'Link',
      }),
    );
    expect(mselApi.updateMsel).toHaveBeenCalledExactlyOnceWith(
      'msel-1',
      expect.objectContaining({ casterDirectoryId: 'dir-2' }),
    );
    expect(fixture.componentInstance.copy).toBeNull();
  });

  /**
   * Verifies: a copy that could not be loaded still makes linking another directory ask first, since the API deletes any stored copy.
   * Interacts with: copyError, Link, CrucibleDialogService.confirm (stub, confirms), MselService.updateMsel (stub).
   * Data: MSEL role Owner; a pending MSEL linked to dir-1 whose copy fails to load with a 502; Range / Extended chosen.
   */
  it('asks before linking another directory over a copy it could not load', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { fixture, confirm, mselApi } = await renderTab({
      mselExtra: { casterDirectoryId: 'dir-1' },
      copyAnswer: () => throwError(() => ({ status: 502 })),
    });

    const [select] = await directorySelects(fixture);
    await select.clickOptions({ text: 'Range / Extended' });
    fixture.detectChanges();
    await userEvent.setup().click(button('Link'));

    expect(confirm).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: 'Link Another Directory' }),
    );
    expect(mselApi.updateMsel).toHaveBeenCalledTimes(1);
    // the API deleted whatever copy there was
    expect(fixture.componentInstance.copyError).toBe(false);
  });

  /**
   * Verifies: until the copy has loaded, a chosen directory cannot be linked, so the deletion question is never skipped.
   * Interacts with: copyLoaded, Link.
   * Data: MSEL role Owner; a pending MSEL whose copy request never answers; Range / Extended chosen.
   */
  it('holds Link until the copy has loaded', async () => {
    const { fixture } = await renderTab({ copyAnswer: () => NEVER });
    await userEvent.setup().click(linkRadio());
    fixture.detectChanges();

    const [select] = await directorySelects(fixture);
    await select.clickOptions({ text: 'Range / Extended' });
    fixture.detectChanges();

    expect(button('Link')).toBeDisabled();
  });

  /**
   * Verifies: a linked directory Caster no longer lists can still be cleared: None turns Link into Unlink, which clears it, and
   * the MSEL is then stored in Blueprint.
   * Interacts with: unlistedDirectoryId, the Caster Directory select, Unlink, MselService.updateMsel (stub).
   * Data: MSEL role Owner; a pending MSEL linked to dir-gone with no copy; Caster lists no directories.
   */
  it('unlinks a directory Caster no longer lists', async () => {
    const { fixture, mselApi } = await renderTab({
      mselExtra: { casterDirectoryId: 'dir-gone' },
      directories: [],
    });
    const [select] = await directorySelects(fixture);

    expect(await select.getValueText()).toBe('dir-gone (not listed by Caster)');
    await select.clickOptions({ text: '-- None --' });
    fixture.detectChanges();
    await userEvent.setup().click(button('Unlink'));
    fixture.detectChanges();

    expect(mselApi.updateMsel).toHaveBeenCalledExactlyOnceWith(
      'msel-1',
      expect.objectContaining({ casterDirectoryId: null }),
    );
    expect(storeRadio()).toBeChecked();
  });

  /**
   * Verifies: choosing Store in Blueprint ends the link at once and starts Start From on the directory that was linked, ready to copy.
   * Interacts with: the source radio group, MselService.updateMsel (stub), the Start From select, Create Stored Copy.
   * Data: MSEL role Owner; a pending MSEL linked to dir-1 (Range / Base) with no copy.
   */
  it('unlinks at once on Store in Blueprint, starting from the linked directory', async () => {
    const { fixture, mselApi } = await renderTab({
      mselExtra: { casterDirectoryId: 'dir-1' },
    });

    await userEvent.setup().click(storeRadio());
    fixture.detectChanges();

    expect(mselApi.updateMsel).toHaveBeenCalledExactlyOnceWith(
      'msel-1',
      expect.objectContaining({ casterDirectoryId: null }),
    );
    expect(storedDirectoryId()).toBeNull();
    expect(await (await startFromSelect(fixture)).getValueText()).toBe(
      'Range / Base',
    );
    expect(button('Create Stored Copy')).toBeEnabled();
  });

  /**
   * Verifies: a MSEL with only a copy, template or not, says the copy must be created in Caster before a push or a launch, since neither imports a copy.
   * Interacts with: pushPlan.
   * Data: MSEL role Owner; a MSEL, then a template, with no directory and a copy.
   */
  it.each([false, true])(
    'says a copy must be created in Caster before a push or a launch (template: %s)',
    async (isTemplate) => {
      await renderTab({ copy: COPY, mselExtra: { isTemplate } });

      expect(
        screen.getByText(
          /so create the Caster directory from this copy before pushing or launching/,
        ),
      ).toBeInTheDocument();
    },
  );

  /**
   * Verifies: Create Caster Directory, offered for a stored copy with no directory, asks first, imports the copy as the user, reloads the directory list, and moves the tab to the new link and its files.
   * Interacts with: Create Caster Directory, CrucibleDialogService.confirm (stub, confirms), MselCasterExportService.importMselCasterExport (stub), CasterService.getCasterDirectories (stub), MselStore.
   * Data: MSEL role Owner; a pending MSEL with no directory and the copy of Topology / Root / Range; the import links dir-new.
   */
  it('creates the Caster directory from the copy and links it', async () => {
    const { fixture, copyApi, casterApi, confirm } = await renderTab({
      copy: COPY,
    });

    await userEvent.setup().click(button('Create Caster Directory'));
    fixture.detectChanges();

    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Create Caster Directory',
        message: expect.stringMatching(
          /^Create the project "Topology" with the directory "Root \/ Range" in Caster, as you, and link the MSEL to it\? You need Caster's Create Projects permission\./,
        ),
      }),
    );
    expect(copyApi.importMselCasterExport).toHaveBeenCalledExactlyOnceWith(
      'msel-1',
    );
    expect(casterApi.getCasterDirectories).toHaveBeenCalledTimes(2);
    expect(TestBed.inject(MselStore).getValue().entities?.['msel-1']).toEqual(
      expect.objectContaining({ casterDirectoryId: 'dir-new' }),
    );
    expect(linkRadio()).toBeChecked();
    expect(copyApi.getMselCasterDirectory).toHaveBeenCalledWith('msel-1');
    expect(screen.getByText('Caster Files')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Create Caster Directory' }),
    ).not.toBeInTheDocument();
  });

  /**
   * Verifies: cancelling the Create Caster Directory dialog imports nothing and keeps the stored copy.
   * Interacts with: Create Caster Directory, CrucibleDialogService.confirm (stub, cancels), MselCasterExportService.importMselCasterExport (stub).
   * Data: MSEL role Owner; a pending MSEL with no directory and a copy.
   */
  it('imports nothing when Create Caster Directory is cancelled', async () => {
    const { copyApi } = await renderTab({ copy: COPY, confirms: false });

    await userEvent.setup().click(button('Create Caster Directory'));

    expect(copyApi.importMselCasterExport).not.toHaveBeenCalled();
    expect(storeRadio()).toBeChecked();
    expect(button('Create Caster Directory')).toBeEnabled();
  });

  /**
   * Verifies: what the import changed to fit Caster, and the locked files Caster held back, are shown after it in one message.
   * Interacts with: Create Caster Directory, MselCasterExportService.importMselCasterExport (stub, with a warning and a locked file), CrucibleDialogService.confirm (stub).
   * Data: MSEL role Owner; a pending MSEL with no directory and a copy.
   */
  it('shows what the import changed and the files Caster locked', async () => {
    const { confirm } = await renderTab({
      copy: COPY,
      importAnswer: () =>
        of<MselCasterImportResult>({
          casterDirectoryId: 'dir-new',
          lockedFiles: ['state.tf'],
          warnings: ['A directory was renamed.'],
          msel: { ...msel([MselRole.Owner]), casterDirectoryId: 'dir-new' },
        }),
    });

    await userEvent.setup().click(button('Create Caster Directory'));

    expect(confirm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: 'Created With Changes',
        message:
          'A directory was renamed. Caster did not import these locked files: state.tf.',
      }),
    );
  });

  /**
   * Verifies: a refused import, such as a 403 from Caster for a user without Create Projects, keeps the copy and the button for a retry.
   * Interacts with: Create Caster Directory, MselCasterExportService.importMselCasterExport (stub, fails).
   * Data: MSEL role Owner; a pending MSEL with no directory and a copy.
   */
  it('keeps the copy when Caster refuses the import', async () => {
    const { fixture } = await renderTab({
      copy: COPY,
      importAnswer: () => throwError(() => ({ status: 403 })),
    });

    await userEvent.setup().click(button('Create Caster Directory'));
    fixture.detectChanges();

    expect(storeRadio()).toBeChecked();
    expect(screen.getByText('Topology')).toBeInTheDocument();
    expect(button('Create Caster Directory')).toBeEnabled();
  });

  /**
   * Verifies: an Editor may not change the directory, a MSEL setting only its owner or EditMsels saves, so it is shown read-only.
   * Interacts with: canUpdateMsel, real PermissionDataService (stubbed grants).
   * Data: MSEL role Editor, no permission; a pending MSEL linked to dir-1 (Range / Base) with no copy.
   */
  it('shows the directory read-only to an Editor', async () => {
    const { fixture } = await renderTab({
      myRoles: [MselRole.Editor],
      mselExtra: { casterDirectoryId: 'dir-1' },
    });

    expect(await directorySelects(fixture)).toEqual([]);
    expect(
      screen.queryByRole('button', { name: /^(Link|Unlink)$/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByTitle('dir-1')).toHaveTextContent('dir-1');
    expect(screen.getByText('Range / Base')).toBeInTheDocument();
    expect(screen.getByTitle('Open directory in Caster')).toHaveAttribute(
      'href',
      'http://caster.example/projects/proj-1?directory=dir-1',
    );
  });

  /**
   * Verifies: a Viewer sees the copy but cannot change the source or start a copy.
   * Interacts with: canEditCasterCopy, the source radio group.
   * Data: MSEL role Viewer; a pending MSEL with a copy.
   */
  it('offers a Viewer no actions on the copy', async () => {
    const { fixture } = await renderTab({
      myRoles: [MselRole.Viewer],
      copy: COPY,
    });

    expect(screen.getByText('Topology')).toBeInTheDocument();
    expect(storeRadio()).toBeDisabled();
    expect(linkRadio()).toBeDisabled();
    expect(fixture.nativeElement.querySelector('.start-from')).toBeNull();
    expect(
      screen.queryByRole('button', { name: REMOVED_ACTIONS }),
    ).not.toBeInTheDocument();
  });

  /**
   * Verifies: the copy shows its project, the chain down to the directory, when and by whom it was taken, and its files from the root down, each file's content when opened.
   * Interacts with: MselCasterExportService.getMselCasterExport (stub), copyPath, copyFiles, the file expansion panels.
   * Data: MSEL role Owner; a pending MSEL with no directory and the copy of Topology / Root / Range.
   */
  it('shows the stored copy and its files', async () => {
    const { copyApi } = await renderTab({ copy: COPY });

    expect(copyApi.getMselCasterExport).toHaveBeenCalledWith('msel-1');
    expect(storeRadio()).toBeChecked();
    expect(screen.getByText('Topology')).toBeInTheDocument();
    expect(screen.getByText('Root / Range')).toBeInTheDocument();
    expect(screen.getByText(/by Pat Planner/)).toBeInTheDocument();
    expect(
      screen.getByText(
        /create the Caster directory from this copy before pushing/,
      ),
    ).toBeInTheDocument();
    expect(fileHeaders()).toEqual([
      'Root/providers.tfshared from above',
      'Range/main.tf',
      'Range/__Workspaces__/topology/topology.auto.tfvarsworkspace topology',
    ]);

    await userEvent.setup().click(screen.getByText('Range/main.tf'));

    expect(screen.getByText('variable "blue" {}')).toBeInTheDocument();
  });

  /**
   * Verifies: without the file contents, which the API keeps for owners and editors, the files are listed but cannot be opened, and the tab says who sees them.
   * Interacts with: contentsIncluded, the file expansion panels.
   * Data: MSEL role Viewer; a pending MSEL with a copy answered without contents.
   */
  it('lists the files without their contents for a contributor who may not change the copy', async () => {
    await renderTab({
      myRoles: [MselRole.Viewer],
      copy: { ...COPY, contentsIncluded: false },
    });

    expect(
      screen.getByText(
        /File contents are shown only to the MSEL's owners and editors/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Range\/main\.tf/ }),
    ).toHaveAttribute('aria-disabled', 'true');
  });

  /**
   * Verifies: once a copy is stored there is no Start From and nothing replaces it: to start over, the planner links a
   * directory, deleting the copy, and stores again.
   * Interacts with: the Start From row.
   * Data: MSEL role Owner; a pending MSEL with a copy and no directory.
   */
  it('offers no Start From once a copy is stored', async () => {
    const { fixture } = await renderTab({ copy: COPY });

    expect(fixture.nativeElement.querySelector('.start-from')).toBeNull();
    expect(screen.queryByText('Replace With')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: /Create Stored Copy|Replace Stored Copy/,
      }),
    ).not.toBeInTheDocument();
  });

  /**
   * Verifies: switching to Link to Caster with a copy asks before deleting it, then deletes it and links.
   * Interacts with: the source radio group, CrucibleDialogService.confirm (stub, confirms), MselCasterExportService.deleteMselCasterExport (stub).
   * Data: MSEL role Owner; a pending MSEL with no directory and the copy of Topology / Root / Range.
   */
  it('deletes the copy when the planner links instead', async () => {
    const { fixture, copyApi, confirm } = await renderTab({ copy: COPY });

    await userEvent.setup().click(linkRadio());
    fixture.detectChanges();

    expect(confirm).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'Link to Caster',
        message:
          'Linking a Caster directory deletes the stored copy of "Root / Range" from Topology. Delete it?',
        confirmText: 'Delete',
      }),
    );
    expect(copyApi.deleteMselCasterExport).toHaveBeenCalledExactlyOnceWith(
      'msel-1',
    );
    expect(fixture.componentInstance.copy).toBeNull();
    expect(linkRadio()).toBeChecked();
    expect(await directorySelects(fixture)).toHaveLength(1);
  });

  /**
   * Verifies: while the planner decides, the directory list shows behind the dialog, and declining keeps the copy and Store in Blueprint.
   * Interacts with: the source radio group, CrucibleDialogService.confirm (stub, answers later), MselCasterExportService.deleteMselCasterExport (stub).
   * Data: MSEL role Owner; a pending MSEL with no directory and a copy; the planner declines.
   */
  it('shows the directory list behind the dialog and keeps the copy on Cancel', async () => {
    const { fixture, copyApi, confirm } = await renderTab({ copy: COPY });
    const answer = new Subject<boolean>();
    confirm.mockReturnValueOnce({
      afterClosed: () => answer.asObservable(),
    } as ReturnType<typeof confirm>);

    await userEvent.setup().click(linkRadio());
    fixture.detectChanges();
    expect(await directorySelects(fixture)).toHaveLength(1);
    expect(screen.queryByText('Topology')).not.toBeInTheDocument();
    answer.next(false);
    fixture.detectChanges();

    expect(copyApi.deleteMselCasterExport).not.toHaveBeenCalled();
    expect(storeRadio()).toBeChecked();
    expect(screen.getByText('Topology')).toBeInTheDocument();
    expect(await directorySelects(fixture)).toEqual([]);
  });

  /**
   * Verifies: a delete that answers after the user has moved to another MSEL leaves that MSEL's copy as it is, and does not cancel its read.
   * Interacts with: Link to Caster, MselCasterExportService.deleteMselCasterExport (stub, answers late), MselStore.setActive, copyKnown.
   * Data: MSEL role Owner; msel-1 with a copy is deleted, then msel-2, which also has a copy, becomes active before the delete answers.
   */
  it('keeps the next MSEL copy when a delete answers after a MSEL switch', async () => {
    const { fixture, copyApi } = await renderTab({ copy: COPY });
    const deleted = new Subject<unknown>();
    copyApi.deleteMselCasterExport.mockReturnValue(deleted);
    // msel-2's read is still open when msel-1's delete answers
    const nextRead = new Subject<MselCasterExport | null>();
    copyApi.getMselCasterExport.mockImplementation((id: string) =>
      id === 'msel-2' ? nextRead : of(structuredClone(COPY)),
    );

    await userEvent.setup().click(linkRadio());
    const store = TestBed.inject(MselStore);
    store.add({ ...msel([MselRole.Owner]), id: 'msel-2' });
    store.setActive('msel-2');
    fixture.detectChanges();
    deleted.next(null);
    deleted.complete();
    nextRead.next({ ...structuredClone(COPY), projectName: 'Second Topology' });
    fixture.detectChanges();

    expect(copyApi.getMselCasterExport).toHaveBeenLastCalledWith('msel-2');
    expect(screen.getByText('Second Topology')).toBeInTheDocument();
    expect(screen.queryByText('No copy is stored.')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a linked directory's files are read from Caster and shown read-only under Caster Files, shared files first, each
   * file's content when opened.
   * Interacts with: MselCasterExportService.getMselCasterDirectory (stub), copyFiles, the file expansion panels.
   * Data: MSEL role Owner; a pending MSEL linked to dir-1, which reads as Range / Shared / Base.
   */
  it("shows the linked directory's files", async () => {
    const { copyApi } = await renderTab({
      mselExtra: { casterDirectoryId: 'dir-1' },
    });

    expect(copyApi.getMselCasterDirectory).toHaveBeenCalledWith('msel-1');
    expect(
      screen.getByRole('heading', { name: 'Caster Files' }),
    ).toBeInTheDocument();
    expect(fileHeaders()).toEqual([
      'Shared/versions.tfshared from above',
      'Base/base.tf',
    ]);
    await userEvent.setup().click(screen.getByText('Base/base.tf'));

    expect(screen.getByText('resource "x" {}')).toBeInTheDocument();
  });

  /**
   * Verifies: without the contents, which the API keeps for owners and editors, the linked directory's files are listed but
   * cannot be opened.
   * Interacts with: contentsIncluded, the file expansion panels.
   * Data: MSEL role Viewer; a pending MSEL linked to dir-1 read without contents.
   */
  it("lists the linked directory's files without contents for a Viewer", async () => {
    await renderTab({
      myRoles: [MselRole.Viewer],
      mselExtra: { casterDirectoryId: 'dir-1' },
      linkedAnswer: () =>
        of({ ...structuredClone(LINKED), contentsIncluded: false }),
    });

    expect(
      screen.getByText(
        /File contents are shown only to the MSEL's owners and editors/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Base\/base\.tf/ }),
    ).toHaveAttribute('aria-disabled', 'true');
  });

  /**
   * Verifies: when Caster will not answer the linked directory, the tab says why in place of its files.
   * Interacts with: MselCasterExportService.getMselCasterDirectory (stub, 403 with a detail).
   * Data: MSEL role Owner; a pending MSEL linked to dir-1 that the user cannot view in Caster.
   */
  it('says why the linked directory cannot be shown', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await renderTab({
      mselExtra: { casterDirectoryId: 'dir-1' },
      linkedAnswer: () =>
        throwError(() => ({
          status: 403,
          error: { detail: 'You cannot view this directory in Caster.' },
        })),
    });

    expect(
      screen.getByText('You cannot view this directory in Caster.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /base\.tf/ }),
    ).not.toBeInTheDocument();
  });

  /**
   * Verifies: while the integrations are deployed the directory and the copy are locked, even with EditMsels.
   * Interacts with: integrationsLocked.
   * Data: EditMsels; a deployed MSEL linked to dir-1, with workspace ws-1 and a copy.
   */
  it('locks the directory and the copy while deployed', async () => {
    const { fixture } = await renderTab({
      permissions: [SystemPermission.EditMsels],
      copy: COPY,
      mselExtra: {
        status: MselItemStatus.Deployed,
        casterDirectoryId: 'dir-1',
        casterWorkspaceId: 'ws-1',
      },
    });

    expect(await directorySelects(fixture)).toEqual([]);
    expect(
      screen.getByText(/locked while the integrations are deployed/),
    ).toBeInTheDocument();
    expect(linkRadio()).toBeDisabled();
    expect(storeRadio()).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: /^(Link|Unlink)$/ }),
    ).not.toBeInTheDocument();
  });
});
