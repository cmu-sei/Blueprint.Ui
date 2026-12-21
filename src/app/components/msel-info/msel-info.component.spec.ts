// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Component, input, output } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { outputToObservable } from '@angular/core/rxjs-interop';
import { CdkTextareaAutosize } from '@angular/cdk/text-field';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatNativeDateModule } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatDialog } from '@angular/material/dialog';
import { MselImageDialogComponent } from '../msel-image-dialog/msel-image-dialog.component';
import { MselPageDraftDialogComponent } from '../msel-page-draft-dialog/msel-page-draft-dialog.component';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatTabsModule } from '@angular/material/tabs';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatSelectHarness } from '@angular/material/select/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { Observable, of, throwError } from 'rxjs';
import { AngularEditorModule } from '@kolkov/angular-editor';
import { ClipboardModule } from 'ngx-clipboard';
import {
  NgxMatDatepickerActions,
  NgxMatDatepickerApply,
  NgxMatDatepickerCancel,
  NgxMatDatepickerInput,
  NgxMatDatetimepicker,
} from '@ngxmc/datetime-picker';
import {
  ComnSettingsService,
  CrucibleDialogService,
} from '@cmusei/crucible-common';
import {
  CasterDirectory,
  CasterService,
  CiteService,
  CompetencyFramework,
  CompetencyFrameworkService,
  Msel,
  MselCasterExport,
  MselCasterExportService,
  MselCompetency,
  MselCompetencyService,
  MselEdit,
  MselImageService,
  MselItemStatus,
  MselPage,
  MselIntegrationNames,
  MselPageService,
  MselRole,
  MselScoringModel,
  MselScoringModelService,
  MselService,
  PlayerApplication,
  PlayerApplicationService,
  ScoringModel,
  SystemPermission,
  SystemPermissionsService,
  User,
  UserService,
} from 'src/app/generated/blueprint.api';
import { MselStore } from 'src/app/data/msel/msel.store';
import { MoveStore } from 'src/app/data/move/move.store';
import { UserStore } from 'src/app/data/user/user.store';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { SystemMessageService } from 'src/app/services/system-message/system-message.service';
import { AiUsageComponent } from '../ai-usage/ai-usage.component';
import { MselInfoComponent } from './msel-info.component';
import { ApiStub } from 'src/app/test-utils/api-stub';
import { dialogRefStub } from 'src/app/test-utils/dialog-refs';
import { TimezoneAbbrPipe } from 'src/app/utilities/timezone-abbr';
import { recordEmissions } from 'src/app/test-utils/record-emissions';
import { renderComponent } from 'src/app/test-utils/render-component';
import { permissionApiStubs } from 'src/app/test-utils/mock-permission-data.service';
import { unstubbed } from 'src/app/test-utils/unstubbed';
import { IntegrationStatusComponent } from '../integration-status/integration-status.component';
import { DurationEditComponent } from '../shared/duration-edit/duration-edit.component';
import { HubReconnectService } from 'src/app/services/hub-reconnect.service';

@Component({ selector: 'app-integration-status', template: '' })
class IntegrationStatusStub {
  readonly msel = input<Msel>(undefined);
  readonly casterWorkspaceUrl = input<string>(undefined);
  readonly closed = output<void>();
}
@Component({ selector: 'app-ai-usage', template: '' })
class AiUsageStub {
  readonly mselId = input<string>(undefined);
}
@Component({ selector: 'app-duration-edit', template: '' })
class DurationEditStub {
  readonly startTime = input<Date>(undefined);
  readonly canEdit = input<boolean>(undefined);
  readonly durationSeconds = input<number>(undefined);
  readonly durationSecondsChange = output<number>();
  readonly timeName = input<string>(undefined);
  readonly postScript = input<string>(undefined);
  readonly change = output<number>();
}

const ME = 'user-me';
const AUTHORED: MselScoringModel = {
  mselId: 'msel-1',
  description: 'Harbor Questions',
  categories: [
    {
      id: 'cat-1',
      displayOrder: '1' as unknown as number,
      description: 'Move 1',
      moveNumberFirstDisplay: 1,
      moveNumberLastDisplay: 1,
      options: [],
    },
  ],
};
const PAGE: MselPage = {
  id: 'page-1',
  mselId: 'msel-1',
  name: 'Read Ahead',
  content: '<p>Welcome</p>',
  allCanView: true,
};
const ALL = Object.values(SystemPermission);
const allBut = (...missing: SystemPermission[]) =>
  ALL.filter((p) => !missing.includes(p));

// Caster directories the user can deploy from, labelled "<project> / <directory>".
const BASE: CasterDirectory = {
  id: 'dir-1',
  name: 'Base',
  projectId: 'proj-1',
  projectName: 'Range',
};
const EXTENDED: CasterDirectory = {
  id: 'dir-2',
  name: 'Extended',
  projectId: 'proj-2',
  projectName: 'Range',
};
// a copy of a Caster directory from another Caster: its project, and the chain from the root down to it
const COPY: MselCasterExport = {
  mselId: 'msel-1',
  projectName: 'Topology',
  directories: [
    { level: 0, name: 'Root', files: [] },
    { level: 1, name: 'Range', files: [] },
  ],
  entries: [],
};
const VM_APP_WARNING =
  'No Player application opens the VM UI, so participants will not be able to reach the Caster VMs. Add one using {vmUrl}, for example {vmUrl}/views/{playerViewId}.';

function msel(
  myRoles: MselRole[] = [],
  startTime?: Date,
  extra: Partial<Msel> = {},
): Msel {
  return {
    ...(startTime ? { startTime } : {}),
    id: 'msel-1',
    name: 'Exercise Alpha',
    description: 'Alpha',
    status: MselItemStatus.Pending,
    isTemplate: false,
    usePlayer: true,
    createdBy: 'user-creator',
    durationSeconds: 3600,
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

async function renderInfo(
  overrides: {
    permissions?: SystemPermission[];
    myRoles?: MselRole[];
    startTime?: Date;
    mselExtra?: Partial<Msel>;
    directories?: () => Observable<CasterDirectory[]>;
    apps?: PlayerApplication[];
    names?: MselIntegrationNames;
    casterUrl?: string;
    authored?: MselScoringModel | null;
    casterCopy?: MselCasterExport | null;
    citeModels?: ScoringModel[];
    confirms?: boolean;
    moves?: { moveNumber: number; deltaSeconds: number }[];
    updateMsel?: (id: string, edit: MselEdit) => Observable<Msel>;
  } = {},
) {
  const {
    permissions = [],
    myRoles = [],
    startTime,
    mselExtra = {},
    directories = () => of([BASE, EXTENDED]),
    apps = [],
    names = {},
    casterUrl = 'http://caster.example/',
    authored = null,
    casterCopy = null,
    citeModels = [],
    confirms = true,
    moves = [],
    // the API answers with the saved MSEL, which always has its created and modified dates
    updateMsel = (id: string, edit: MselEdit) =>
      of<Msel>({
        ...msel(myRoles, startTime, mselExtra),
        ...edit,
        id,
        dateCreated: new Date('2026-10-01T12:00:00Z'),
        dateModified: new Date(),
      }),
  } = overrides;
  const pageApi = {
    getMselPages: vi.fn(() => of(structuredClone([PAGE]))),
    deleteMselPage: vi.fn(() => of<unknown>(null)),
  } satisfies ApiStub<MselPageService>;
  const competencyApi = {
    getMselCompetencies: vi.fn(() => of<MselCompetency[]>([])),
  } satisfies ApiStub<MselCompetencyService>;
  const frameworkApi = {
    getCompetencyFrameworks: vi.fn(() => of<CompetencyFramework[]>([])),
  } satisfies ApiStub<CompetencyFrameworkService>;
  const citeApi = {
    getScoringModels: vi.fn(() => of(structuredClone(citeModels))),
  } satisfies ApiStub<CiteService>;
  const userApi = {
    getUser: vi.fn(() =>
      of<User>({ id: 'user-creator', name: 'Casey Creator' }),
    ),
  } satisfies ApiStub<UserService>;
  const appApi = {
    getApplicationsByMsel: vi.fn(() => of(structuredClone(apps))),
  } satisfies ApiStub<PlayerApplicationService>;
  const casterApi = {
    getCasterDirectories: vi.fn(() => directories()),
  } satisfies ApiStub<CasterService>;
  const casterCopyApi = {
    getMselCasterExport: vi.fn(() => of(structuredClone(casterCopy))),
  } satisfies ApiStub<MselCasterExportService>;
  const mselApi = {
    getMselIntegrationNames: vi.fn(() => of(structuredClone(names))),
    updateMsel: vi.fn(updateMsel),
    pushIntegrations: vi.fn((id: string) =>
      of<Msel>({
        ...msel(myRoles, startTime, mselExtra),
        id,
        status: MselItemStatus.Pushing,
      }),
    ),
  } satisfies ApiStub<MselService>;
  const imageApi = {
    getMselImage: vi.fn(() => of(new Blob(['image'], { type: 'image/png' }))),
    setMselImage: vi.fn((id: string) =>
      of<Msel>({
        ...msel(myRoles, startTime, mselExtra),
        id,
        imageDateModified: new Date('2026-10-23T12:00:00Z'),
      }),
    ),
    deleteMselImage: vi.fn((id: string) =>
      of<Msel>({
        ...msel(myRoles, startTime, mselExtra),
        id,
        imageDateModified: null,
      }),
    ),
    generateMselImage: vi.fn((id: string) =>
      of<Msel>({
        ...msel(myRoles, startTime, mselExtra),
        id,
        imageDateModified: new Date('2026-10-23T13:00:00Z'),
      }),
    ),
  } satisfies ApiStub<MselImageService>;
  const scoringModelApi = {
    getMselScoringModel: vi.fn(() => of(structuredClone(authored))),
    deleteMselScoringModel: vi.fn(() => of<unknown>(null)),
  } satisfies ApiStub<MselScoringModelService>;
  const systemMessage = { displayMessage: vi.fn() } satisfies Pick<
    SystemMessageService,
    'displayMessage'
  >;
  // The user confirms every dialog, unless the test says otherwise.
  const confirm = vi.fn(
    () => dialogRefStub<unknown, boolean>(confirms).dialogRef,
  );
  const dialog = { confirm } satisfies Pick<CrucibleDialogService, 'confirm'>;
  // MselInfoComponent loads the permissions itself in ngOnInit, so the real
  // service is provided over the stubbed endpoint, without priming it.
  const permissionApis = permissionApiStubs({ system: permissions });
  const rendered = await renderComponent(MselInfoComponent, {
    imports: [
      AngularEditorModule,
      ClipboardModule,
      MatButtonModule,
      MatCheckboxModule,
      MatDatepickerModule,
      MatExpansionModule,
      MatFormFieldModule,
      MatIconModule,
      MatInputModule,
      MatMenuModule,
      MatNativeDateModule,
      MatSelectModule,
      MatTabsModule,
      MatTooltipModule,
      NgxMatDatepickerActions,
      NgxMatDatepickerApply,
      NgxMatDatepickerCancel,
      NgxMatDatepickerInput,
      NgxMatDatetimepicker,
    ],
    childStubs: [
      { replace: IntegrationStatusComponent, with: IntegrationStatusStub },
      { replace: AiUsageComponent, with: AiUsageStub },
      { replace: DurationEditComponent, with: DurationEditStub },
    ],
    providers: [
      {
        provide: SystemPermissionsService,
        useValue: permissionApis.systemPermissions,
      },
      PermissionDataService,
      { provide: MselPageService, useValue: pageApi },
      { provide: MselCompetencyService, useValue: competencyApi },
      { provide: CompetencyFrameworkService, useValue: frameworkApi },
      { provide: CiteService, useValue: citeApi },
      { provide: UserService, useValue: userApi },
      { provide: PlayerApplicationService, useValue: appApi },
      { provide: CasterService, useValue: casterApi },
      { provide: MselCasterExportService, useValue: casterCopyApi },
      { provide: MselService, useValue: mselApi },
      { provide: MselImageService, useValue: imageApi },
      { provide: MselScoringModelService, useValue: scoringModelApi },
      { provide: SystemMessageService, useValue: systemMessage },
      {
        provide: ComnSettingsService,
        useValue: {
          settings: {
            CasterUrl: casterUrl,
            VmUrl: 'http://vm.example',
            PlayerUrl: 'http://player.example',
          },
        } satisfies Pick<ComnSettingsService, 'settings'>,
      },
      { provide: CrucibleDialogService, useValue: dialog },
      unstubbed(MatDialog),
      // angular-editor injects HttpClient for its image upload.
      provideHttpClient(),
      provideHttpClientTesting(),
      {
        provide: MoveStore,
        useFactory: () => {
          const store = new MoveStore();
          store.set(
            moves.map((m) => ({
              id: `move-${m.moveNumber}`,
              mselId: 'msel-1',
              ...m,
            })),
          );
          return store;
        },
      },
      // The MSEL page loads the MSEL; the store is seeded instead.
      {
        provide: MselStore,
        useFactory: () => {
          const store = new MselStore();
          store.set([msel(myRoles, startTime, mselExtra)]);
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
  return {
    ...rendered,
    pageApi,
    confirm,
    appApi,
    casterApi,
    casterCopyApi,
    mselApi,
    userApi,
    imageApi,
    scoringModelApi,
    systemMessage,
  };
}

// The settings page is large, so queries go by label, title or text: whole-page
// role queries are slow enough to time out under coverage.
const nameInput = () => screen.getByLabelText('Name');
const descriptionInput = () => screen.getByLabelText('Description');
function durationEdit(fixture: ComponentFixture<unknown>): DurationEditStub {
  return fixture.debugElement.query(By.directive(DurationEditStub))
    .componentInstance;
}
async function openPage() {
  const user = userEvent.setup();
  await user.click(screen.getByText('Read Ahead'));
  return user;
}

describe('MselInfoComponent', () => {
  // A test that sets TZ runs in a zone with daylight saving time; this restores the host's.
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    sessionStorage.clear();
  });

  /**
   * Verifies: with EditMsels, or as an MSEL Editor, the MSEL's settings are editable and the duration editor is told so.
   * Interacts with: real PermissionDataService over SystemPermissionsService (stub), MselPlus.hasRole, DurationEditStub input.
   * Data: EditMsels with no role; or the Editor role with no permission.
   */
  it.each([
    {
      label: 'with EditMsels',
      permissions: [SystemPermission.EditMsels],
      myRoles: [],
    },
    { label: 'as an MSEL Editor', permissions: [], myRoles: [MselRole.Editor] },
  ])('edits the MSEL settings $label', async ({ permissions, myRoles }) => {
    const { fixture } = await renderInfo({ permissions, myRoles });

    expect(nameInput()).toBeEnabled();
    expect(descriptionInput()).toBeEnabled();
    expect(screen.getByLabelText('Player')).toBeEnabled();
    expect(durationEdit(fixture).canEdit()).toBe(true);
  });

  /**
   * Verifies: what building the MSEL with AI cost shows for its owner and ViewMsels holders, as the API allows, and not for an editor or a ManageMsels holder.
   * Interacts with: MselInfoComponent.canSeeAiUsage, the AI usage panel (stub).
   * Data: the Owner role; ViewMsels; the Editor role; ManageMsels.
   */
  it.each([
    {
      label: 'the owner',
      permissions: [],
      myRoles: [MselRole.Owner],
      shown: true,
    },
    {
      label: 'a ViewMsels holder',
      permissions: [SystemPermission.ViewMsels],
      myRoles: [],
      shown: true,
    },
    {
      label: 'an editor',
      permissions: [],
      myRoles: [MselRole.Editor],
      shown: false,
    },
    {
      label: 'a ManageMsels holder',
      permissions: [SystemPermission.ManageMsels],
      myRoles: [],
      shown: false,
    },
  ])(
    'shows the AI usage to $label: $shown',
    async ({ permissions, myRoles, shown }) => {
      const { fixture } = await renderInfo({ permissions, myRoles });

      const panel = fixture.debugElement.query(By.directive(AiUsageStub));
      expect(!!panel).toBe(shown);
      if (shown) {
        expect((panel.componentInstance as AiUsageStub).mselId()).toBe(
          'msel-1',
        );
      }
    },
  );

  /**
   * Verifies: the description is a field that grows to show all of its 600 characters, and Enter adds no line break to it.
   * Interacts with: the Description textarea and its CdkTextareaAutosize.
   * Data: a 600-character description; EditMsels.
   */
  it('shows the whole description in a field that grows with it', async () => {
    const description = 'The port is closed. '.repeat(30);
    const { fixture } = await renderInfo({
      permissions: [SystemPermission.EditMsels],
      mselExtra: { description },
    });
    const field = descriptionInput() as HTMLTextAreaElement;

    expect(field.tagName).toBe('TEXTAREA');
    expect(field.value).toBe(description);
    expect(
      fixture.debugElement.query(By.directive(CdkTextareaAutosize)),
    ).not.toBeNull();
    const user = userEvent.setup();
    await user.clear(field);
    await user.type(field, 'One{Enter}line');
    expect(field.value).toBe('Oneline');
  });

  /**
   * Verifies: without EditMsels and the Editor role the settings are read-only, even with ManageMsels.
   * Interacts with: real PermissionDataService (stubbed grants), MselInfoComponent.canEditMsel, DurationEditStub input.
   * Data: every permission but EditMsels (near miss: ManageMsels); MSEL roles Viewer and Evaluator.
   */
  it('makes the MSEL settings read-only without EditMsels or the Editor role', async () => {
    const { fixture } = await renderInfo({
      permissions: allBut(SystemPermission.EditMsels),
      myRoles: [MselRole.Viewer, MselRole.Evaluator],
    });

    expect(nameInput()).toBeDisabled();
    expect(descriptionInput()).toBeDisabled();
    expect(screen.getByLabelText('Player')).toBeDisabled();
    expect(durationEdit(fixture).canEdit()).toBe(false);
  });

  /**
   * Verifies: with ManageMsels, or as the owner, the MSEL can be deleted and pushed, its header metadata set, its pages edited and new pages added.
   * Interacts with: MselInfoComponent.canManageMsel, mat-tab-group.
   * Data: ManageMsels with no role; or the Owner role. A pending MSEL using Player with one page.
   */
  it.each([
    {
      label: 'with ManageMsels',
      permissions: [SystemPermission.ManageMsels],
      myRoles: [],
    },
    { label: 'as the MSEL owner', permissions: [], myRoles: [MselRole.Owner] },
  ])('offers the managing actions $label', async ({ permissions, myRoles }) => {
    await renderInfo({ permissions, myRoles });

    expect(
      screen.getByTitle('Delete this MSEL').querySelector('button'),
    ).toBeEnabled();
    expect(screen.getByTitle('Push Integrations')).toBeEnabled();
    expect(
      screen.getByLabelText('Header Row Metadata (Height)'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Add Page/)).toBeInTheDocument();
    await openPage();
    expect(screen.getByTitle('Edit Page')).toBeInTheDocument();
  });

  /**
   * Verifies: while a page is edited, Write with AI opens the page writer with the unsaved page, and the page it hands back goes
   * into the edit, which the planner still saves.
   * Interacts with: Edit Page, the harness's empty MatDialog given an open stub.
   * Data: page Read Ahead; the writer answers "<p>Rewritten</p>".
   */
  it('writes the page being edited with AI', async () => {
    const { fixture } = await renderInfo({
      permissions: [SystemPermission.UseAi],
      myRoles: [MselRole.Owner],
    });
    const info = fixture.componentInstance as unknown as {
      dialog: Pick<MatDialog, 'open'>;
      changedMselPage: MselPage;
    };
    const open = vi.fn(
      () =>
        ({
          afterClosed: () => of('<p>Rewritten</p>'),
        }) as unknown as ReturnType<MatDialog['open']>,
    );
    info.dialog.open = open;
    const user = await openPage();

    await user.click(screen.getByTitle('Edit Page'));
    await user.click(
      screen.getByRole('button', { name: 'Write Read Ahead with AI' }),
    );

    expect(open).toHaveBeenCalledWith(
      MselPageDraftDialogComponent,
      expect.objectContaining({
        data: {
          mselId: 'msel-1',
          pageId: 'page-1',
          name: 'Read Ahead',
          content: '<p>Welcome</p>',
        },
      }),
    );
    expect(info.changedMselPage.content).toBe('<p>Rewritten</p>');
  });

  /**
   * Verifies: Write with AI shows beside Edit Page too: it opens the page for editing and the writer at once, so the page can be
   * written without finding the editor first.
   * Interacts with: the harness's empty MatDialog given an open stub.
   * Data: page Read Ahead, not being edited.
   */
  it('writes a page with AI from its tab', async () => {
    const { fixture } = await renderInfo({
      permissions: [SystemPermission.UseAi],
      myRoles: [MselRole.Owner],
    });
    const info = fixture.componentInstance as unknown as {
      dialog: Pick<MatDialog, 'open'>;
      changedMselPage: MselPage;
      editingPageId: string;
    };
    const open = vi.fn(
      () =>
        ({
          afterClosed: () => of('<p>Rewritten</p>'),
        }) as unknown as ReturnType<MatDialog['open']>,
    );
    info.dialog.open = open;
    const user = await openPage();

    await user.click(
      screen.getByRole('button', { name: 'Write Read Ahead with AI' }),
    );

    expect(info.editingPageId).toBe('page-1');
    expect(open).toHaveBeenCalledWith(
      MselPageDraftDialogComponent,
      expect.objectContaining({
        data: expect.objectContaining({
          pageId: 'page-1',
          content: '<p>Welcome</p>',
        }) as unknown,
      }),
    );
    expect(info.changedMselPage.content).toBe('<p>Rewritten</p>');
    expect(screen.getByTitle('Save Changes')).toBeInTheDocument();
  });

  /**
   * Verifies: Push Integrations is disabled while the MSEL's moves share a start time or are out of order, and the tab says
   * which; moves in order leave it enabled with no warning.
   * Interacts with: MselInfoComponent.moveProblems, real MoveStore (seeded), the Push Integrations button.
   * Data: an owner; Move 0 and Move 1 both at +0s, or Move 1 at +600s.
   */
  it.each([
    {
      label: 'share a start time',
      moves: [
        { moveNumber: 0, deltaSeconds: 0 },
        { moveNumber: 1, deltaSeconds: 0 },
      ],
      warning: '** Move 0 and Move 1 start at the same time.',
    },
    {
      label: 'are in order',
      moves: [
        { moveNumber: 0, deltaSeconds: 0 },
        { moveNumber: 1, deltaSeconds: 600 },
      ],
      warning: '',
    },
  ])(
    'blocks Push Integrations when the moves $label',
    async ({ moves, warning }) => {
      await renderInfo({ myRoles: [MselRole.Owner], moves });

      if (warning) {
        expect(screen.getByTitle('Push Integrations')).toBeDisabled();
        expect(screen.getByText(warning)).toBeInTheDocument();
      } else {
        expect(screen.getByTitle('Push Integrations')).toBeEnabled();
        expect(
          screen.queryByRole('status', { name: 'Moves to fix before pushing' }),
        ).not.toBeInTheDocument();
      }
    },
  );

  /**
   * Verifies: a template, which has no Push Integrations button, still lists the moves to fix, because launching by
   * invitation pushes and the API refuses an invalid template.
   * Interacts with: MselInfoComponent.moveProblems, real MoveStore (seeded).
   * Data: a template whose Move 0 and Move 1 both start at +0s.
   */
  it('lists the moves to fix on a template', async () => {
    await renderInfo({
      myRoles: [MselRole.Owner],
      mselExtra: { isTemplate: true },
      moves: [
        { moveNumber: 0, deltaSeconds: 0 },
        { moveNumber: 1, deltaSeconds: 0 },
      ],
    });

    expect(screen.queryByTitle('Push Integrations')).not.toBeInTheDocument();
    expect(
      screen.getByText('** Move 0 and Move 1 start at the same time.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/before anyone launches this template/),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: without ManageMsels and not the owner there is no Delete, Add Page, Edit Page or header metadata, and Push Integrations is disabled, even with EditMsels as an Editor.
   * Interacts with: real PermissionDataService (stubbed grants), MselInfoComponent.canManageMsel.
   * Data: every permission but ManageMsels (near miss: EditMsels); MSEL roles Editor and Approver.
   */
  it('hides the managing actions without ManageMsels or ownership', async () => {
    await renderInfo({
      permissions: allBut(SystemPermission.ManageMsels),
      myRoles: [MselRole.Editor, MselRole.Approver],
    });

    expect(screen.queryByTitle('Delete this MSEL')).not.toBeInTheDocument();
    expect(
      screen.queryByTitle('You do not have permission to delete this MSEL'),
    ).not.toBeInTheDocument();
    expect(screen.getByTitle('Push Integrations')).toBeDisabled();
    expect(
      screen.queryByLabelText('Header Row Metadata (Height)'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Add Page/)).not.toBeInTheDocument();
    await openPage();
    expect(screen.queryByTitle('Edit Page')).not.toBeInTheDocument();
  });

  /**
   * Verifies: Push Integrations and Remove Integrations are Material stroked buttons like Upload Image, not browser-default buttons.
   * Interacts with: the mat-stroked-button directive's host classes.
   * Data: MSEL role Owner; a pending MSEL using Player; or one deployed to Caster with workspace ws-1.
   */
  it.each([
    { title: 'Push Integrations', mselExtra: {} },
    {
      title: 'Remove Integrations',
      mselExtra: {
        status: MselItemStatus.Deployed,
        useCaster: true,
        casterDirectoryId: 'dir-1',
        casterWorkspaceId: 'ws-1',
      },
    },
  ])(
    'styles $title like the other stroked buttons',
    async ({ title, mselExtra }) => {
      await renderInfo({ myRoles: [MselRole.Owner], mselExtra });

      const stroked = Array.from(
        screen.getByRole('button', { name: 'Upload Image' }).classList,
      ).filter((c) => c.startsWith('mat-mdc-'));
      expect(stroked).toContain('mat-mdc-outlined-button');
      expect(screen.getByTitle(title)).toHaveClass(...stroked);
    },
  );

  /**
   * Verifies: a page shown on its tab carries the MSEL's marking above and below it, as the page's own view does, and
   * a MSEL with no marking shows none.
   * Interacts with: pageBanner, markingBanner, MarkingBannerComponent.
   * Data: page Read Ahead of a MSEL marked TLP:AMBER, then of one with no marking.
   */
  it.each([
    {
      label: 'TLP:AMBER',
      mselExtra: { articleMarking: 'Tlp', articleMarkingText: 'AMBER' },
      banners: 2,
    },
    { label: 'no marking', mselExtra: {}, banners: 0 },
  ])('shows a page with $label', async ({ mselExtra, banners }) => {
    await renderInfo({ mselExtra });

    await openPage();

    // by selector: naming a role reads computed styles, which jsdom cannot compute for the editor's stylesheet
    const marks = document.querySelectorAll(
      '[role="note"][aria-label="Marking"]',
    );
    expect(marks).toHaveLength(banners);
    if (banners) {
      expect(marks[0]).toHaveTextContent('TLP:AMBER');
    }
  });

  /**
   * Verifies: a page's Delete button is offered and works without any MSEL permission or role (current behavior).
   * Interacts with: CrucibleDialogService.confirm (stub, confirms), MselPageService.deleteMselPage (stub).
   * Data: no system permission; MSEL role Viewer; page Read Ahead.
   */
  it('lets a viewer delete a page', async () => {
    const { pageApi, confirm } = await renderInfo({
      permissions: [],
      myRoles: [MselRole.Viewer],
    });

    const user = await openPage();
    await user.click(screen.getByTitle('Delete Read Ahead'));

    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Delete Page',
        confirmText: 'Delete',
        cancelText: 'Cancel',
      }),
    );
    // Current behavior; see agent-docs/ui-test-bugs/blueprint.ui.md.
    expect(pageApi.deleteMselPage).toHaveBeenCalledWith('page-1');
  });

  /**
   * Verifies: the creator's name is looked up when the creator is not among the loaded users.
   * Interacts with: UserService.getUser (stub), real UserDataService.
   * Data: createdBy user-creator, not in the user store.
   */
  /**
   * Verifies: the Config tab offers the direct links to the Facilitator View and the participants' Tasks page, beside the Assessor View's.
   * Interacts with: the URLs set when the MSEL loads.
   * Data: the MSEL msel-1.
   */
  it('links the Facilitator View and the Tasks page', async () => {
    await renderInfo({ permissions: [SystemPermission.EditMsels] });

    expect(
      screen.getByRole('link', { name: /facilitate\/\?msel=msel-1$/ }),
    ).toHaveAttribute(
      'href',
      expect.stringMatching(/facilitate\/\?msel=msel-1$/),
    );
    expect(
      screen.getByRole('link', { name: /msel\/msel-1\/tasks$/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Copy Facilitator View URL/ }),
    ).toBeInTheDocument();
  });

  it('shows the creator name', async () => {
    await renderInfo({ permissions: [SystemPermission.EditMsels] });

    expect(screen.getByLabelText('Created By')).toHaveValue('Casey Creator');
  });

  /**
   * Verifies: the creator is fetched once, although each reload of the MSEL's users replaces the user store and drops them again.
   * Interacts with: UserService.getUser (stub), real UserDataService and UserStore.
   * Data: createdBy user-creator; the store is replaced twice with a list that leaves the creator out.
   */
  it('looks the creator up once while the MSEL users reload', async () => {
    const { fixture, userApi } = await renderInfo({
      permissions: [SystemPermission.EditMsels],
    });
    const userStore = fixture.debugElement.injector.get(UserStore);

    userStore.set([{ id: 'user-other', name: 'Other User' }]);
    userStore.set([
      { id: 'user-other', name: 'Other User' },
      { id: 'user-third', name: 'Third User' },
    ]);
    fixture.detectChanges();

    expect(userApi.getUser).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Created By')).toHaveValue('Casey Creator');
  });

  /**
   * Verifies: the MSEL start time is labelled with the zone in effect on that date.
   * Interacts with: MselInfoComponent.hasStartTime, DatePipe, TimezoneAbbrPipe.
   * Data: TZ America/New_York; start time 20 Oct 2026 16:00 UTC (EDT) or 20 Nov 2026 17:00 UTC (EST, after DST ends); EditMsels.
   */
  it.each([
    { date: '2026-10-20T16:00:00Z', label: '20 Oct 2026 12:00 EDT' },
    { date: '2026-11-20T17:00:00Z', label: '20 Nov 2026 12:00 EST' },
  ])(
    'labels the start time with the zone in effect on that date ($label)',
    async ({ date, label }) => {
      vi.stubEnv('TZ', 'America/New_York');

      await renderInfo({
        permissions: [SystemPermission.EditMsels],
        startTime: new Date(date),
      });

      expect(screen.getByText(label)).toBeInTheDocument();
    },
  );

  describe('Player', () => {
    const openTabs = (fixture: ComponentFixture<MselInfoComponent>) =>
      recordEmissions(outputToObservable(fixture.componentInstance.openTab));

    /**
     * Verifies: a MSEL linked to a Player view template says the push clones it, with a link to it in Player.
     * Interacts with: playerSummary, getPlayerViewTemplateUrl.
     * Data: MSEL role Owner; a pending MSEL using Player, linked to template tpl-1 named Exercise Template.
     */
    it('summarizes the linked view template', async () => {
      await renderInfo({
        myRoles: [MselRole.Owner],
        mselExtra: {
          usePlayer: true,
          playerViewTemplateId: 'tpl-1',
          playerViewTemplateName: 'Exercise Template',
        },
      });

      expect(
        screen.getByText('Exercise Template, which the push clones'),
      ).toBeInTheDocument();
      expect(screen.getByTitle('Open view template in Player')).toHaveAttribute(
        'href',
        'http://player.example/view/tpl-1',
      );
    });

    /**
     * Verifies: with no template, the summary says where the push's view comes from: a stored template, or the MSEL's own applications and files.
     * Interacts with: playerSummary, getPlayerViewTemplateUrl.
     * Data: MSEL role Owner; a pending MSEL using Player with no template, stored from Exercise Template or never stored.
     */
    it.each([
      [
        { playerViewStoredFromName: 'Exercise Template' },
        'none; stored in Blueprint from Exercise Template',
      ],
      [
        {},
        "none; the push builds the view from the MSEL's own applications and files",
      ],
    ])(
      'summarizes a MSEL with no view template (%o)',
      async (extra: Partial<Msel>, summary: string) => {
        await renderInfo({
          myRoles: [MselRole.Owner],
          mselExtra: { usePlayer: true, ...extra },
        });

        expect(screen.getByText(summary)).toBeInTheDocument();
        expect(
          screen.queryByTitle('Open view template in Player'),
        ).not.toBeInTheDocument();
      },
    );

    /**
     * Verifies: the deployed view's GUID shows under the Player row, and a MSEL not using Player shows no Player details.
     * Interacts with: the integration-details block, getPlayerViewUrl.
     * Data: MSEL role Owner; a deployed MSEL using Player with view view-1; then one not using Player.
     */
    it('shows the deployed view under the Player row', async () => {
      await renderInfo({
        myRoles: [MselRole.Owner],
        mselExtra: {
          usePlayer: true,
          status: MselItemStatus.Deployed,
          playerViewId: 'view-1',
        },
      });

      expect(screen.getByTitle('view-1')).toHaveTextContent('view-1');
      expect(screen.getByTitle('Open in Player')).toBeInTheDocument();
    });

    /**
     * Verifies: a MSEL not using Player shows neither the template summary nor the Player tab button.
     * Interacts with: the integration-details block.
     * Data: MSEL role Owner; a pending MSEL not using Player, though linked to a template.
     */
    it('shows no Player details for a MSEL not using Player', async () => {
      await renderInfo({
        myRoles: [MselRole.Owner],
        mselExtra: { usePlayer: false, playerViewTemplateId: 'tpl-1' },
      });

      expect(screen.queryByText('View Template:')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Open the Player tab' }),
      ).not.toBeInTheDocument();
    });

    /**
     * Verifies: Open the Player tab asks the MSEL page to open that rail tab.
     * Interacts with: openTab.
     * Data: MSEL role Owner; a pending MSEL using Player.
     */
    it('opens the Player tab', async () => {
      const { fixture } = await renderInfo({
        myRoles: [MselRole.Owner],
        mselExtra: { usePlayer: true },
      });
      const opened = openTabs(fixture);

      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'Open the Player tab' }));

      expect(opened).toEqual(['Player']);
    });
  });

  describe('Caster', () => {
    // The directory is chosen on the Caster tab, so the integration section has no mat-select while CITE is off.
    const directorySelects = (fixture: ComponentFixture<unknown>) =>
      TestbedHarnessEnvironment.loader(fixture).getAllHarnesses(
        MatSelectHarness.with({ ancestor: '.integration-div' }),
      );
    const openTabs = (fixture: ComponentFixture<MselInfoComponent>) =>
      recordEmissions(outputToObservable(fixture.componentInstance.openTab));
    const casterBox = () => screen.getByLabelText('Caster');
    const pushButton = () => screen.getByTitle('Push Integrations');

    /**
     * Verifies: the Config tab summarizes the linked directory by project and name, with no select: the directory is chosen on the Caster tab.
     * Interacts with: casterSummary, selectedCasterDirectory, CasterService.getCasterDirectories (stub), MatSelectHarness.
     * Data: EditMsels; a pending MSEL using Player and Caster with directory dir-1 (Range / Base).
     */
    it('summarizes the linked Caster directory', async () => {
      const { fixture, casterApi } = await renderInfo({
        permissions: [SystemPermission.EditMsels],
        mselExtra: {
          usePlayer: true,
          useCaster: true,
          casterDirectoryId: 'dir-1',
        },
      });

      expect(casterBox()).toBeEnabled();
      expect(casterApi.getCasterDirectories).toHaveBeenCalledTimes(1);
      expect(await directorySelects(fixture)).toEqual([]);
      expect(screen.getByText('Range / Base')).toBeInTheDocument();
      expect(screen.getByTitle('Open directory in Caster')).toHaveAttribute(
        'href',
        'http://caster.example/projects/proj-1?directory=dir-1',
      );
    });

    /**
     * Verifies: a MSEL with no directory but a copy of one says the copy is not yet in Caster, and Push Integrations is disabled with the reason, since a push deploys only a linked directory.
     * Interacts with: casterSummary, casterWarningMessage, MselCasterExportService.getMselCasterExport (stub), the Push Integrations button.
     * Data: ManageMsels; a pending MSEL using Player and Caster with no directory, carrying a copy of Topology / Root / Range.
     */
    it('disables Push Integrations for a MSEL that carries only a copy of a directory', async () => {
      await renderInfo({
        permissions: [SystemPermission.ManageMsels],
        mselExtra: { usePlayer: true, useCaster: true },
        casterCopy: COPY,
      });

      expect(
        screen.getByText(
          'a copy of Topology / Root / Range, not yet created in Caster',
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          'Use Create Caster Directory on the Caster tab to create the stored copy in Caster before pushing.',
        ),
      ).toBeInTheDocument();
      expect(pushButton()).toBeDisabled();
    });

    /**
     * Verifies: a template with only a copy of a directory gets the same warning, since a launch deploys only a linked directory too.
     * Interacts with: casterSummary, casterWarningMessage, MselCasterExportService.getMselCasterExport (stub).
     * Data: MSEL role Owner; a template using Player and Caster with no directory, carrying a copy of Topology / Root / Range.
     */
    it('warns that a template with only a copy needs its Caster directory created', async () => {
      await renderInfo({
        myRoles: [MselRole.Owner],
        mselExtra: { isTemplate: true, usePlayer: true, useCaster: true },
        casterCopy: COPY,
      });

      expect(
        screen.getByText(
          'a copy of Topology / Root / Range, not yet created in Caster',
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          'Use Create Caster Directory on the Caster tab to create the stored copy in Caster before pushing.',
        ),
      ).toBeInTheDocument();
    });

    /**
     * Verifies: Open the Caster tab asks the MSEL page to open that rail tab.
     * Interacts with: openTab.
     * Data: MSEL role Owner; a pending MSEL using Caster.
     */
    it('opens the Caster tab', async () => {
      const { fixture } = await renderInfo({
        myRoles: [MselRole.Owner],
        mselExtra: { useCaster: true },
      });
      const opened = openTabs(fixture);

      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'Open the Caster tab' }));

      expect(opened).toEqual(['Caster']);
    });

    /**
     * Verifies: without EditMsels or an editing role the Caster box is disabled and the chosen directory is still summarized.
     * Interacts with: real PermissionDataService (stubbed grants), MselInfoComponent.canEditMsel, selectedCasterDirectory.
     * Data: every permission but EditMsels (near miss: ManageMsels); MSEL roles Viewer, Evaluator and MoveEditor. A pending MSEL using Caster with directory dir-1 (Range / Base).
     */
    it('shows the Caster directory read-only without EditMsels or an editing role', async () => {
      const { fixture } = await renderInfo({
        permissions: allBut(SystemPermission.EditMsels),
        myRoles: [MselRole.Viewer, MselRole.Evaluator, MselRole.MoveEditor],
        mselExtra: { useCaster: true, casterDirectoryId: 'dir-1' },
      });

      expect(casterBox()).toBeDisabled();
      expect(await directorySelects(fixture)).toEqual([]);
      expect(screen.getByText('Range / Base')).toBeInTheDocument();
    });

    /**
     * Verifies: while a push or pull is under way, or integrations it made are left, the integration boxes are disabled and the Caster directory is read-only, even with EditMsels.
     * Interacts with: MselInfoComponent.integrationsLocked, the integration status's closed output, real PermissionDataService (stubbed grants).
     * Data: EditMsels; a MSEL using Player and Caster with directory dir-1: Pushing after a failed Caster plan, Pulling, and Approved with a workspace a failed pull left.
     */
    it.each([
      {
        label: 'a push failed at Caster',
        status: MselItemStatus.Pushing,
        integrationStatus: 'ERROR: Caster - planning failed - boom',
        casterWorkspaceId: 'ws-1',
      },
      {
        label: 'a pull is under way',
        status: MselItemStatus.Pulling,
        integrationStatus: 'Pulling Integrations',
        casterWorkspaceId: 'ws-1',
      },
      {
        label: 'a workspace is left over',
        status: MselItemStatus.Approved,
        integrationStatus: null,
        casterWorkspaceId: 'ws-1',
      },
    ])(
      'locks the integration settings when $label',
      async ({ status, integrationStatus, casterWorkspaceId }) => {
        const { fixture } = await renderInfo({
          permissions: [SystemPermission.EditMsels],
          mselExtra: {
            status,
            integrationStatus,
            usePlayer: true,
            useCaster: true,
            casterDirectoryId: 'dir-1',
            casterWorkspaceId,
          },
        });
        // the status covers the settings until it is closed
        fixture.debugElement
          .query(By.directive(IntegrationStatusStub))
          ?.componentInstance.closed.emit();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(casterBox()).toBeDisabled();
        expect(screen.getByLabelText('Player')).toBeDisabled();
        expect(screen.getByLabelText('Gallery')).toBeDisabled();
        expect(await directorySelects(fixture)).toEqual([]);
        expect(screen.getByText('Range / Base')).toBeInTheDocument();
      },
    );

    /**
     * Verifies: a deployed MSEL shows its Caster directory and workspace read-only, with the workspace name and links that open the workspace and the directory in their Caster project (a slash added to CasterUrl when missing), even with EditMsels.
     * Interacts with: MselService.getMselIntegrationNames (stub), getCasterWorkspaceUrl, ComnSettingsService (stub, CasterUrl).
     * Data: EditMsels; a deployed MSEL using Player and Caster with directory dir-1 (project proj-1) and workspace ws-1 named blueprint-msel-1; CasterUrl with and without a trailing slash.
     */
    it.each(['http://caster.example/', 'http://caster.example'])(
      'shows the deployed Caster workspace with CasterUrl %s',
      async (casterUrl) => {
        const { fixture, mselApi } = await renderInfo({
          permissions: [SystemPermission.EditMsels],
          mselExtra: {
            status: MselItemStatus.Deployed,
            usePlayer: true,
            useCaster: true,
            casterDirectoryId: 'dir-1',
            casterWorkspaceId: 'ws-1',
          },
          names: {
            casterDirectoryName: 'Range / Base',
            casterWorkspaceName: 'blueprint-msel-1',
          },
          casterUrl,
        });

        expect(mselApi.getMselIntegrationNames).toHaveBeenCalledWith('msel-1');
        expect(casterBox()).toBeDisabled();
        expect(await directorySelects(fixture)).toEqual([]);
        expect(screen.getByText('Range / Base')).toBeInTheDocument();
        expect(screen.getByTitle('ws-1')).toHaveTextContent('ws-1');
        expect(screen.getByText('blueprint-msel-1')).toBeInTheDocument();
        expect(screen.getByTitle('Open workspace in Caster')).toHaveAttribute(
          'href',
          'http://caster.example/projects/proj-1?workspace=ws-1',
        );
        expect(screen.getByTitle('Open directory in Caster')).toHaveAttribute(
          'href',
          'http://caster.example/projects/proj-1?directory=dir-1',
        );
      },
    );

    /**
     * Verifies: when Caster does not list the deployed directory to this user, its name comes from Blueprint and there are no links to Caster.
     * Interacts with: MselService.getMselIntegrationNames (stub), CasterService.getCasterDirectories (stub, empty), getCasterWorkspaceUrl.
     * Data: EditMsels; a deployed MSEL using Caster with directory dir-1 and workspace ws-1; Caster lists no directory; Blueprint names the directory Range / Base.
     */
    it('names a directory Caster does not list from Blueprint, without a Caster link', async () => {
      await renderInfo({
        permissions: [SystemPermission.EditMsels],
        mselExtra: {
          status: MselItemStatus.Deployed,
          usePlayer: true,
          useCaster: true,
          casterDirectoryId: 'dir-1',
          casterWorkspaceId: 'ws-1',
        },
        directories: () => of<CasterDirectory[]>([]),
        names: {
          casterDirectoryName: 'Range / Base',
          casterWorkspaceName: 'blueprint-msel-1',
        },
      });

      expect(screen.getByText('Range / Base')).toBeInTheDocument();
      expect(screen.getByText('blueprint-msel-1')).toBeInTheDocument();
      expect(
        screen.queryByTitle('Open workspace in Caster'),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTitle('Open directory in Caster'),
      ).not.toBeInTheDocument();
    });

    /**
     * Verifies: the Caster directories, and the MSEL's copy of one, are loaded only once Caster is ticked, and only once however often it is ticked again.
     * Interacts with: the Caster checkbox change handler, loadCasterDirectories, loadCasterCopy, CasterService.getCasterDirectories and MselCasterExportService.getMselCasterExport (stubs).
     * Data: EditMsels; a pending MSEL that does not use Caster.
     */
    it('loads the Caster directories once, when Caster is ticked', async () => {
      const { casterApi, casterCopyApi } = await renderInfo({
        permissions: [SystemPermission.EditMsels],
      });
      const user = userEvent.setup();

      expect(casterApi.getCasterDirectories).not.toHaveBeenCalled();
      expect(casterCopyApi.getMselCasterExport).not.toHaveBeenCalled();
      await user.click(casterBox());
      expect(casterApi.getCasterDirectories).toHaveBeenCalledTimes(1);
      expect(casterCopyApi.getMselCasterExport).toHaveBeenCalledWith('msel-1');
      expect(screen.getByText('not set')).toBeInTheDocument();

      await user.click(casterBox());
      await user.click(casterBox());

      expect(casterApi.getCasterDirectories).toHaveBeenCalledTimes(1);
      expect(casterCopyApi.getMselCasterExport).toHaveBeenCalledTimes(1);
    });

    /**
     * Verifies: a failed directory load is logged and explained, and ticking Caster again retries it.
     * Interacts with: CasterService.getCasterDirectories (fails once, then answers), console.error (spied), loadCasterDirectories.
     * Data: EditMsels; a pending MSEL that does not use Caster; the first load fails with a 403.
     */
    it('explains a failed directory load and retries when Caster is ticked again', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const failure = { status: 403 };
      const answers = [throwError(() => failure), of([BASE])];
      const { casterApi } = await renderInfo({
        permissions: [SystemPermission.EditMsels],
        directories: () => answers.shift(),
      });
      const user = userEvent.setup();
      const error =
        'Caster directories could not be loaded. You need access to Caster to choose one.';

      await user.click(casterBox());

      expect(screen.getByText(error)).toBeInTheDocument();
      expect(logged.mock.calls).toEqual([
        ['Failed to load Caster directories:', failure],
      ]);

      await user.click(casterBox());
      expect(screen.queryByText(error)).not.toBeInTheDocument();
      await user.click(casterBox());

      expect(casterApi.getCasterDirectories).toHaveBeenCalledTimes(2);
      expect(screen.queryByText(error)).not.toBeInTheDocument();
    });

    /**
     * Verifies: a MSEL using Caster offers Push Integrations, which stays disabled while Caster lacks Player or a directory, with a warning saying which.
     * Interacts with: casterWarningMessage, the Push Integrations button.
     * Data: ManageMsels; a pending MSEL using only Caster, with directory dir-1; then one using Player and Caster with no directory.
     */
    it.each([
      {
        label: 'Player',
        mselExtra: {
          usePlayer: false,
          useCaster: true,
          casterDirectoryId: 'dir-1',
        },
        warning:
          'Caster requires Player: the VMs are added to the Player view and its teams.',
      },
      {
        label: 'a directory',
        mselExtra: { usePlayer: true, useCaster: true },
        warning: 'Select the Caster directory to deploy on the Caster tab.',
      },
    ])(
      'blocks Push Integrations until Caster has $label',
      async ({ mselExtra, warning }) => {
        await renderInfo({
          permissions: [SystemPermission.ManageMsels],
          mselExtra,
        });

        expect(screen.getByText(warning)).toBeInTheDocument();
        expect(pushButton()).toBeDisabled();
      },
    );

    /**
     * Verifies: with Player and a directory, Push Integrations is enabled and only an informational warning says no Player application opens the VM UI.
     * Interacts with: casterWarningMessage, casterVmAppWarning, PlayerApplicationService.getApplicationsByMsel (stub), real PlayerApplicationQuery.
     * Data: ManageMsels; a pending MSEL using Player and Caster with directory dir-1; its only application is Mail.
     */
    it('enables Push Integrations for a Caster set up with Player and a directory', async () => {
      const { appApi } = await renderInfo({
        permissions: [SystemPermission.ManageMsels],
        mselExtra: {
          usePlayer: true,
          useCaster: true,
          casterDirectoryId: 'dir-1',
        },
        apps: [
          {
            id: 'app-1',
            mselId: 'msel-1',
            name: 'Mail',
            url: 'https://mail.example.com',
          },
        ],
      });

      expect(appApi.getApplicationsByMsel).toHaveBeenCalledWith('msel-1');
      expect(pushButton()).toBeEnabled();
      expect(
        screen.queryByText(
          /Caster requires Player|Select the Caster directory/,
        ),
      ).not.toBeInTheDocument();
      expect(screen.getByText(VM_APP_WARNING)).toBeInTheDocument();
    });

    /**
     * Verifies: there is no VM UI warning once an application of the MSEL opens the VM UI, or once the MSEL is deployed.
     * Interacts with: casterVmAppWarning, the template's Deployed check.
     * Data: ManageMsels; a MSEL using Player and Caster with directory dir-1, pending with a {vmUrl} application, or deployed with only Mail.
     */
    it.each([
      {
        label: 'an application opens the VM UI',
        status: MselItemStatus.Pending,
        url: '{vmUrl}/views/{playerViewId}',
      },
      {
        label: 'the MSEL is deployed',
        status: MselItemStatus.Deployed,
        url: 'https://mail.example.com',
      },
    ])('gives no VM UI warning when $label', async ({ status, url }) => {
      await renderInfo({
        permissions: [SystemPermission.ManageMsels],
        mselExtra: {
          status,
          usePlayer: true,
          useCaster: true,
          casterDirectoryId: 'dir-1',
        },
        apps: [{ id: 'app-1', mselId: 'msel-1', name: 'App', url }],
      });

      expect(casterBox()).toBeInTheDocument();
      expect(screen.queryByText(VM_APP_WARNING)).not.toBeInTheDocument();
    });

    /**
     * Verifies: a MSEL deployed only to Caster offers Remove Integrations instead of Push, enabled with ManageMsels or as the owner.
     * Interacts with: real PermissionDataService (stubbed grants), MselInfoComponent.canManageMsel.
     * Data: ManageMsels with no role; or the Owner role. A deployed MSEL using only Caster, with directory dir-1 and workspace ws-1.
     */
    it.each([
      {
        label: 'with ManageMsels',
        permissions: [SystemPermission.ManageMsels],
        myRoles: [],
      },
      {
        label: 'as the MSEL owner',
        permissions: [],
        myRoles: [MselRole.Owner],
      },
    ])(
      'lets a Caster deployment be removed $label',
      async ({ permissions, myRoles }) => {
        await renderInfo({
          permissions,
          myRoles,
          mselExtra: {
            status: MselItemStatus.Deployed,
            useCaster: true,
            casterDirectoryId: 'dir-1',
            casterWorkspaceId: 'ws-1',
          },
        });

        expect(screen.getByTitle('Remove Integrations')).toBeEnabled();
        expect(
          screen.queryByTitle('Push Integrations'),
        ).not.toBeInTheDocument();
      },
    );

    /**
     * Verifies: without ManageMsels and not the owner, Remove Integrations of a Caster deployment is disabled, even with EditMsels as an Editor.
     * Interacts with: real PermissionDataService (stubbed grants), MselInfoComponent.canManageMsel.
     * Data: every permission but ManageMsels (near miss: EditMsels); MSEL roles Editor and Approver. A deployed MSEL using only Caster, with workspace ws-1.
     */
    it('disables removing a Caster deployment without ManageMsels or ownership', async () => {
      await renderInfo({
        permissions: allBut(SystemPermission.ManageMsels),
        myRoles: [MselRole.Editor, MselRole.Approver],
        mselExtra: {
          status: MselItemStatus.Deployed,
          useCaster: true,
          casterDirectoryId: 'dir-1',
          casterWorkspaceId: 'ws-1',
        },
      });

      expect(screen.getByTitle('Remove Integrations')).toBeDisabled();
    });
  });

  describe('Hide individual names from assessors', () => {
    const box = () =>
      screen.getByLabelText('Hide individual names from assessors');

    /**
     * Verifies: ticking the box marks the MSEL changed, and Save sends hideNamesOnAssessorView.
     * Interacts with: MselService.updateMsel (stub), saveChanges, real PermissionDataService (stubbed grants).
     * Data: EditMsels; a pending MSEL that shows names.
     */
    it('saves hiding names from assessors', async () => {
      const { mselApi } = await renderInfo({
        permissions: [SystemPermission.EditMsels],
      });
      const user = userEvent.setup();

      expect(box()).not.toBeChecked();
      await user.click(box());
      expect(
        screen.getByText('Changes have not been saved!'),
      ).toBeInTheDocument();
      await user.click(screen.getAllByTitle('Save Changes')[0]);

      expect(mselApi.updateMsel).toHaveBeenCalledTimes(1);
      expect(mselApi.updateMsel.mock.calls[0][1].hideNamesOnAssessorView).toBe(
        true,
      );
    });

    /**
     * Verifies: the box stays editable on a pushed MSEL, since it changes only what the Assessor View lists.
     * Interacts with: canEditMsel, integrationsLocked.
     * Data: EditMsels; a deployed MSEL that hides names.
     */
    it('keeps hiding names editable on a pushed MSEL', async () => {
      await renderInfo({
        permissions: [SystemPermission.EditMsels],
        mselExtra: {
          status: MselItemStatus.Deployed,
          hideNamesOnAssessorView: true,
        },
      });

      expect(box()).toBeChecked();
      expect(box()).toBeEnabled();
    });

    /**
     * Verifies: the MSEL's owner can change the box without EditMsels, as the API's MSEL update allows.
     * Interacts with: canUpdateMsel, real PermissionDataService (stubbed grants).
     * Data: every permission but EditMsels; the Owner role; a MSEL that hides names.
     */
    it('lets the MSEL owner change hiding names', async () => {
      await renderInfo({
        permissions: allBut(SystemPermission.EditMsels),
        myRoles: [MselRole.Owner],
        mselExtra: { hideNamesOnAssessorView: true },
      });

      expect(box()).toBeEnabled();
    });

    /**
     * Verifies: without EditMsels the box is read-only to everyone but the owner, including an Editor, whom it hides names from
     * and whose save the API's MSEL update refuses.
     * Interacts with: canUpdateMsel, real PermissionDataService (stubbed grants).
     * Data: every permission but EditMsels; the Viewer role, then the Editor role; a MSEL that hides names.
     */
    it.each([
      { label: 'a Viewer', role: MselRole.Viewer },
      { label: 'an Editor', role: MselRole.Editor },
    ])(
      'shows hiding names read-only to $label without EditMsels',
      async ({ role }) => {
        await renderInfo({
          permissions: allBut(SystemPermission.EditMsels),
          myRoles: [role],
          mselExtra: { hideNamesOnAssessorView: true },
        });

        expect(box()).toBeChecked();
        expect(box()).toBeDisabled();
      },
    );
  });

  describe('Push Integrations start time', () => {
    const HOUR = 60 * 60 * 1000;
    const pushButton = () => screen.getByTitle('Push Integrations');
    const push = async (fixture: ComponentFixture<unknown>) => {
      await userEvent.click(pushButton());
      await fixture.whenStable();
    };

    /**
     * Verifies: a push of a MSEL whose start time is past, or that has none, first says the start time will be set to now, and on Continue saves the current time as the start time and only then pushes.
     * Interacts with: CrucibleDialogService.confirm (stub, confirms), MselService.updateMsel and pushIntegrations (stubs), MselDataService.
     * Data: the Owner role; a pending MSEL using Player, starting an hour ago, or with no start time (near miss: the year-1 date the Set a Start Time box clears to).
     */
    it.each([
      {
        label: 'a start time in the past',
        startTime: () => new Date(Date.now() - HOUR),
        reason: /^The MSEL start time, .+, is in the past\. /,
      },
      {
        label: 'no start time',
        startTime: () => undefined,
        reason: /^This MSEL has no start time\. /,
      },
      {
        label: 'the cleared start time',
        startTime: () => new Date('0001-01-02T08:00:00'),
        reason: /^This MSEL has no start time\. /,
      },
    ])(
      'sets the start time to now before pushing a MSEL with $label',
      async ({ startTime, reason }) => {
        const { fixture, confirm, mselApi } = await renderInfo({
          myRoles: [MselRole.Owner],
          startTime: startTime(),
        });

        const before = Date.now();
        await push(fixture);
        const after = Date.now();

        expect(confirm).toHaveBeenCalledTimes(1);
        expect(confirm).toHaveBeenCalledWith(
          expect.objectContaining({
            title: 'Push Integrations',
            message: expect.stringMatching(
              new RegExp(
                `${reason.source}The start time will be set to the current date and time before pushing\\.$`,
              ),
            ),
            confirmText: 'Continue',
            cancelText: 'Cancel',
          }),
        );
        expect(mselApi.updateMsel).toHaveBeenCalledTimes(1);
        const [id, edit] = mselApi.updateMsel.mock.calls[0];
        expect(id).toBe('msel-1');
        expect(edit.startTime.valueOf()).toBeGreaterThanOrEqual(before);
        expect(edit.startTime.valueOf()).toBeLessThanOrEqual(after);
        expect(edit.durationSeconds).toBe(3600);
        expect(mselApi.pushIntegrations).toHaveBeenCalledWith('msel-1');
        expect(mselApi.updateMsel.mock.invocationCallOrder[0]).toBeLessThan(
          mselApi.pushIntegrations.mock.invocationCallOrder[0],
        );
      },
    );

    /**
     * Verifies: a start time still to come is kept, and the push is confirmed as before.
     * Interacts with: CrucibleDialogService.confirm (stub, confirms), MselService.updateMsel and pushIntegrations (stubs).
     * Data: the Owner role; a pending MSEL using Player, starting in an hour.
     */
    it('pushes a MSEL whose start time is still to come without changing it', async () => {
      const { fixture, confirm, mselApi } = await renderInfo({
        myRoles: [MselRole.Owner],
        startTime: new Date(Date.now() + HOUR),
      });

      await push(fixture);

      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Push Integrations',
          message:
            'Are you sure that you want to push MSEL data to the selected applications?',
        }),
      );
      expect(mselApi.updateMsel).not.toHaveBeenCalled();
      expect(mselApi.pushIntegrations).toHaveBeenCalledWith('msel-1');
    });

    /**
     * Verifies: Cancel leaves the start time alone and pushes nothing.
     * Interacts with: CrucibleDialogService.confirm (stub, cancels), MselService.updateMsel and pushIntegrations (stubs).
     * Data: the Owner role; a pending MSEL using Player, starting an hour ago.
     */
    it('neither saves nor pushes when the start time dialog is cancelled', async () => {
      const { fixture, confirm, mselApi } = await renderInfo({
        myRoles: [MselRole.Owner],
        startTime: new Date(Date.now() - HOUR),
        confirms: false,
      });

      await push(fixture);

      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({
          confirmText: 'Continue',
          cancelText: 'Cancel',
        }),
      );
      expect(mselApi.updateMsel).not.toHaveBeenCalled();
      expect(mselApi.pushIntegrations).not.toHaveBeenCalled();
    });

    /**
     * Verifies: a start time that cannot be saved is not pushed with, so the push never runs on a start time the MSEL does not have.
     * Interacts with: CrucibleDialogService.confirm (stub, confirms), MselService.updateMsel (stub, fails), MselService.pushIntegrations (stub).
     * Data: the Owner role; a pending MSEL using Player with no start time; the save answers 403.
     */
    it('does not push when the new start time cannot be saved', async () => {
      const { fixture, mselApi } = await renderInfo({
        myRoles: [MselRole.Owner],
        updateMsel: () => throwError(() => ({ status: 403 })),
      });

      await push(fixture);

      expect(mselApi.updateMsel).toHaveBeenCalledTimes(1);
      expect(mselApi.pushIntegrations).not.toHaveBeenCalled();
    });
  });

  describe('card image', () => {
    // jsdom has no object URLs.
    beforeEach(() => {
      URL.createObjectURL = vi.fn(() => 'blob:card');
      URL.revokeObjectURL = vi.fn();
    });
    const fileInput = (fixture: ComponentFixture<unknown>) =>
      fixture.nativeElement.querySelector(
        'input[type="file"]',
      ) as HTMLInputElement;

    /**
     * Verifies: the owner, or a user with EditMsels, can upload a card image; an Editor without EditMsels sees only the no-image note.
     * Interacts with: MselInfoComponent.canSetMselImage, real PermissionDataService (stubbed grants).
     * Data: MSEL role Owner; EditMsels with no role; MSEL role Editor with no permission (near miss).
     */
    it.each([
      {
        label: 'the owner',
        permissions: [] as SystemPermission[],
        myRoles: [MselRole.Owner],
        allowed: true,
      },
      {
        label: 'EditMsels',
        permissions: [SystemPermission.EditMsels],
        myRoles: [] as MselRole[],
        allowed: true,
      },
      {
        label: 'an Editor',
        permissions: [] as SystemPermission[],
        myRoles: [MselRole.Editor],
        allowed: false,
      },
    ])(
      'offers Upload Image to $label: $allowed',
      async ({ permissions, myRoles, allowed }) => {
        await renderInfo({ permissions, myRoles });

        expect(
          screen.getByText(
            "No image. The event's cards show a generated pattern.",
          ),
        ).toBeInTheDocument();
        expect(!!screen.queryByRole('button', { name: 'Upload Image' })).toBe(
          allowed,
        );
        expect(
          !!screen.queryByText('PNG, JPEG, GIF or WebP, up to 2 MB.'),
        ).toBe(allowed);
      },
    );

    /**
     * Verifies: an uploaded image is sent to the API and then shown as the preview, with Replace Image and Remove Image offered.
     * Interacts with: MselImageService.setMselImage (stub, answers ImageDateModified), MselImageService.getMselImage (stub), the MSEL store.
     * Data: MSEL role Owner; a 1 KB PNG.
     */
    it('uploads an image and shows it', async () => {
      const { fixture, imageApi } = await renderInfo({
        myRoles: [MselRole.Owner],
      });
      const file = new File([new Uint8Array(1024)], 'card.png', {
        type: 'image/png',
      });

      await userEvent.setup().upload(fileInput(fixture), file);
      fixture.detectChanges();

      expect(imageApi.setMselImage.mock.calls).toEqual([['msel-1', file]]);
      expect(imageApi.getMselImage.mock.calls).toEqual([
        ['msel-1', '2026-10-23T12:00:00.000Z'],
      ]);
      expect(
        screen.getByAltText('Card image for Exercise Alpha'),
      ).toHaveAttribute('src', 'blob:card');
      expect(
        screen.getByRole('button', { name: 'Replace Image' }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Remove Image' }),
      ).toBeInTheDocument();
    });

    /**
     * Verifies: Generate Image opens the picture dialog for the MSEL, which makes, shows and saves a new picture itself, so the
     * Info page asks the API for nothing; the preview opens the same dialog with the picture.
     * Interacts with: the harness's empty MatDialog given an open stub, MselImageService.generateMselImage (not called).
     * Data: MSEL role Owner; no image, then the one the store has.
     */
    it('opens the picture dialog for the MSEL', async () => {
      const { fixture, imageApi } = await renderInfo({
        permissions: [SystemPermission.UseAi],
        myRoles: [MselRole.Owner],
      });
      // the harness gives the component an empty MatDialog, so the real dialog, its focus trap and its animations stay out of the test
      const info = fixture.componentInstance as unknown as {
        dialog: Pick<MatDialog, 'open'>;
      };
      const open = vi.fn(
        () =>
          ({ afterClosed: () => of(undefined) }) as unknown as ReturnType<
            MatDialog['open']
          >,
      );
      info.dialog.open = open;
      const user = userEvent.setup();

      await user.click(screen.getByRole('button', { name: 'Generate Image' }));
      fixture.detectChanges();

      expect(open).toHaveBeenCalledWith(
        MselImageDialogComponent,
        expect.objectContaining({
          data: {
            mselId: 'msel-1',
            url: null,
            name: 'Exercise Alpha',
            canGenerate: true,
          },
        }),
      );
      expect(imageApi.generateMselImage).not.toHaveBeenCalled();
    });

    /**
     * Verifies: an owner without UseAi who opens the card image at full size is not offered a new generated one, since
     * making a picture is an AI call.
     */
    it('opens the image without Generate for an owner without UseAi', async () => {
      const { fixture } = await renderInfo({ myRoles: [MselRole.Owner] });
      const info = fixture.componentInstance as unknown as {
        dialog: Pick<MatDialog, 'open'>;
        mselImageUrl: string | null;
      };
      info.mselImageUrl = 'blob:card-image';
      const open = vi.fn(
        () =>
          ({ afterClosed: () => of(undefined) }) as unknown as ReturnType<
            MatDialog['open']
          >,
      );
      info.dialog.open = open;
      fixture.componentRef.changeDetectorRef.markForCheck();
      fixture.detectChanges();
      const user = userEvent.setup();

      await user.click(screen.getByTitle('View the image at full size'));

      expect(open).toHaveBeenCalledWith(
        MselImageDialogComponent,
        expect.objectContaining({
          data: {
            mselId: 'msel-1',
            url: 'blob:card-image',
            name: 'Exercise Alpha',
            canGenerate: false,
          },
        }),
      );
    });

    /**
     * Verifies: an image over 2 MB is refused with a message, without calling the API.
     * Interacts with: SystemMessageService.displayMessage (spy), MselImageService.setMselImage (stub, not called).
     * Data: MSEL role Owner; a PNG of 2 MB plus one byte.
     */
    it('refuses an image over 2 MB', async () => {
      const { fixture, imageApi, systemMessage } = await renderInfo({
        myRoles: [MselRole.Owner],
      });
      const file = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.png', {
        type: 'image/png',
      });

      await userEvent.setup().upload(fileInput(fixture), file);

      expect(systemMessage.displayMessage).toHaveBeenCalledWith(
        'Image Too Large',
        'Choose an image of 2 MB or less.',
      );
      expect(imageApi.setMselImage).not.toHaveBeenCalled();
    });

    /**
     * Verifies: Remove Image deletes the image through the API and returns to the no-image note.
     * Interacts with: MselImageService.deleteMselImage (stub, answers no ImageDateModified), the MSEL store.
     * Data: MSEL role Owner; the MSEL has ImageDateModified set.
     */
    it('removes the image', async () => {
      const { fixture, imageApi } = await renderInfo({
        myRoles: [MselRole.Owner],
        mselExtra: { imageDateModified: new Date('2026-10-22T12:00:00Z') },
      });
      expect(
        screen.getByAltText('Card image for Exercise Alpha'),
      ).toBeInTheDocument();

      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'Remove Image' }));
      fixture.detectChanges();

      expect(imageApi.deleteMselImage.mock.calls).toEqual([['msel-1']]);
      expect(
        screen.queryByAltText('Card image for Exercise Alpha'),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Upload Image' }),
      ).toBeInTheDocument();
    });
  });

  /**
   * Verifies: the MSEL's language, one of its IEEE 2881 catalog fields, shows and can be edited.
   * Interacts with: the Language field.
   * Data: a MSEL in en-US; the editor changes it to fr-CA.
   */
  it('shows and edits the MSEL language', async () => {
    const { fixture } = await renderInfo({
      permissions: [SystemPermission.EditMsels],
      mselExtra: { language: 'en-US' },
    });
    const user = userEvent.setup();
    const language = screen.getByRole('textbox', { name: 'Language' });
    await fixture.whenStable();
    expect(language).toHaveValue('en-US');

    await user.clear(language);
    await user.type(language, 'fr-CA');

    expect(fixture.componentInstance.msel.language).toBe('fr-CA');
    expect(fixture.componentInstance.isChanged).toBe(true);
  });

  describe('Marking', () => {
    const markingSelect = (fixture: ComponentFixture<unknown>) =>
      TestbedHarnessEnvironment.loader(fixture).getHarnessOrNull(
        MatSelectHarness.with({ selector: '[aria-label="Marking"]' }),
      );
    const levelSelect = (fixture: ComponentFixture<unknown>) =>
      TestbedHarnessEnvironment.loader(fixture).getHarnessOrNull(
        MatSelectHarness.with({ selector: '[aria-label="TLP level"]' }),
      );
    const save = async () => {
      await userEvent.setup().click(screen.getAllByTitle('Save Changes')[0]);
    };

    /**
     * Verifies: a MSEL whose marking was never set shows None, offers the four markings, and asks for neither a TLP level nor a classification.
     * Interacts with: markings, MatSelectHarness.
     * Data: EditMsels; a MSEL with no marking, not using Gallery.
     */
    it('shows None for a MSEL with no marking set', async () => {
      const { fixture } = await renderInfo({
        permissions: [SystemPermission.EditMsels],
      });

      const select = await markingSelect(fixture);
      expect(await select.getValueText()).toBe('None');
      await select.open();
      expect(
        await Promise.all(
          (await select.getOptions()).map((option) => option.getText()),
        ),
      ).toEqual(['None', 'Exercise banner', 'TLP', 'Classification banner']);
      await select.close();
      expect(await levelSelect(fixture)).toBeNull();
      expect(
        screen.queryByLabelText('Classification banner'),
      ).not.toBeInTheDocument();
    });

    /**
     * Verifies: choosing TLP offers its levels, starting at CLEAR, and Save sends the marking and the level chosen.
     * Interacts with: setMarking, saveChanges, MselService.updateMsel (stub).
     * Data: EditMsels; a MSEL with no marking; the editor picks TLP, then TLP:AMBER, then saves.
     */
    it('saves a TLP marking with its level', async () => {
      const { fixture, mselApi } = await renderInfo({
        permissions: [SystemPermission.EditMsels],
      });

      await (await markingSelect(fixture)).clickOptions({ text: 'TLP' });
      const level = await levelSelect(fixture);
      expect(await level.getValueText()).toBe('TLP:CLEAR');
      await level.clickOptions({ text: 'TLP:AMBER' });
      expect(
        screen.getByText('Changes have not been saved!'),
      ).toBeInTheDocument();
      await save();

      expect(mselApi.updateMsel).toHaveBeenCalledTimes(1);
      const [id, edit] = mselApi.updateMsel.mock.calls[0];
      expect(id).toBe('msel-1');
      expect(edit).toEqual(
        expect.objectContaining({
          articleMarking: 'Tlp',
          articleMarkingText: 'AMBER',
        }),
      );
    });

    /**
     * Verifies: a classification banner is the planner's words, kept to the API's 120 characters, and Save sends them.
     * Interacts with: the Classification banner input, saveChanges, MselService.updateMsel (stub).
     * Data: EditMsels; a MSEL marked TLP:RED; the editor picks Classification banner and types its words.
     */
    it("saves a classification banner in the planner's words", async () => {
      const { fixture, mselApi } = await renderInfo({
        permissions: [SystemPermission.EditMsels],
        mselExtra: { articleMarking: 'Tlp', articleMarkingText: 'RED' },
      });
      const user = userEvent.setup();

      await (
        await markingSelect(fixture)
      ).clickOptions({ text: 'Classification banner' });
      const words = screen.getByLabelText('Classification banner');
      expect(words).toHaveValue('');
      expect(words).toHaveAttribute('maxlength', '120');
      await user.type(words, 'UNCLASSIFIED // FOR EXERCISE USE ONLY');
      await save();

      const [, edit] = mselApi.updateMsel.mock.calls[0];
      expect(edit).toEqual(
        expect.objectContaining({
          articleMarking: 'Classification',
          articleMarkingText: 'UNCLASSIFIED // FOR EXERCISE USE ONLY',
        }),
      );
    });

    /**
     * Verifies: choosing None drops the level a TLP marking had, so Save sends no text.
     * Interacts with: setMarking, saveChanges, MselService.updateMsel (stub).
     * Data: EditMsels; a MSEL marked TLP:GREEN; the editor picks None and saves.
     */
    it('saves None without the old TLP level', async () => {
      const { fixture, mselApi } = await renderInfo({
        permissions: [SystemPermission.EditMsels],
        mselExtra: { articleMarking: 'Tlp', articleMarkingText: 'GREEN' },
      });

      expect(await (await levelSelect(fixture)).getValueText()).toBe(
        'TLP:GREEN',
      );
      await (await markingSelect(fixture)).clickOptions({ text: 'None' });
      expect(await levelSelect(fixture)).toBeNull();
      await save();

      const [, edit] = mselApi.updateMsel.mock.calls[0];
      expect(edit).toEqual(
        expect.objectContaining({
          articleMarking: 'None',
          articleMarkingText: null,
        }),
      );
    });

    /**
     * Verifies: without EditMsels or an editing role the marking is shown but cannot be changed.
     * Interacts with: canEditMsel, real PermissionDataService (stubbed grants).
     * Data: every permission but EditMsels; the Viewer role; a MSEL with an exercise banner.
     */
    it('shows the marking read-only without EditMsels or an editing role', async () => {
      const { fixture } = await renderInfo({
        permissions: allBut(SystemPermission.EditMsels),
        myRoles: [MselRole.Viewer],
        mselExtra: { articleMarking: 'Exercise' },
      });

      const select = await markingSelect(fixture);
      expect(await select.isDisabled()).toBe(true);
      expect(await select.getValueText()).toBe('Exercise banner');
    });
  });

  describe('the CITE scoring model', () => {
    const cite = { useCite: true, usePlayer: false };
    const openTabs = (fixture: ComponentFixture<MselInfoComponent>) =>
      recordEmissions(outputToObservable(fixture.componentInstance.openTab));

    /**
     * Verifies: a MSEL with its own scoring model summarizes it on the Config tab, and may be pushed without a linked CITE model.
     * Interacts with: MselScoringModelService.getMselScoringModel (stub), scoringModelSummary, hasCiteScoringModel, the Push Integrations button.
     * Data: MSEL role Owner; a pending MSEL using CITE with no linked model; the authored model Harbor Questions, one category without options.
     */
    it('summarizes the authored model and pushes without a linked one', async () => {
      const { scoringModelApi } = await renderInfo({
        myRoles: [MselRole.Owner],
        mselExtra: cite,
        authored: AUTHORED,
      });

      expect(scoringModelApi.getMselScoringModel).toHaveBeenCalledWith(
        'msel-1',
      );
      expect(screen.getByText('Scoring Model:')).toBeInTheDocument();
      expect(
        screen.getByText('Harbor Questions (1 category, 0 options)'),
      ).toBeInTheDocument();
      expect(screen.getByTitle('Push Integrations')).toBeEnabled();
    });

    /**
     * Verifies: a MSEL linked to a CITE scoring model summarizes it by the name CITE gives it.
     * Interacts with: CiteService.getScoringModels (stub), updateCiteScoringModelName, scoringModelSummary.
     * Data: MSEL role Owner; a pending MSEL using CITE linked to cite-1, which CITE lists as Project Lagoon Questions by Move.
     */
    it('summarizes the linked CITE model by name', async () => {
      await renderInfo({
        myRoles: [MselRole.Owner],
        mselExtra: { ...cite, citeScoringModelId: 'cite-1' },
        citeModels: [
          { id: 'cite-1', description: 'Project Lagoon Questions by Move' },
        ],
      });

      expect(
        screen.getByText('Project Lagoon Questions by Move'),
      ).toBeInTheDocument();
      expect(screen.getByTitle('Push Integrations')).toBeEnabled();
    });

    /**
     * Verifies: a MSEL using CITE with neither a linked nor an authored scoring model says so and cannot be pushed; the radio, picker and editor are no longer on the Config tab.
     * Interacts with: scoringModelSummary, hasCiteScoringModel, the Push Integrations button.
     * Data: MSEL role Owner; a pending MSEL using CITE with no scoring model of either kind.
     */
    it('blocks the push without a scoring model of either kind', async () => {
      await renderInfo({ myRoles: [MselRole.Owner], mselExtra: cite });

      expect(screen.getByText('not set')).toBeInTheDocument();
      expect(
        screen.queryByRole('radio', { name: 'Link to CITE' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('radio', { name: 'Store in Blueprint' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /Scoring Model$/ }),
      ).not.toBeInTheDocument();
      expect(screen.getByTitle('Push Integrations')).toBeDisabled();
    });

    /**
     * Verifies: Open the Scoring Model tab asks the MSEL page to open that rail tab.
     * Interacts with: openTab.
     * Data: MSEL role Owner; a pending MSEL using CITE.
     */
    it('opens the Scoring Model tab', async () => {
      const { fixture } = await renderInfo({
        myRoles: [MselRole.Owner],
        mselExtra: cite,
      });
      const opened = openTabs(fixture);

      await userEvent
        .setup()
        .click(
          screen.getByRole('button', { name: 'Open the Scoring Model tab' }),
        );

      expect(opened).toEqual(['Scoring Model']);
    });

    /**
     * Verifies: once pushed, the Config tab still summarizes the model and adds the evaluation with its link into CITE.
     * Interacts with: integrationsLocked, getCiteEvaluationUrl, MselService.getMselIntegrationNames (stub).
     * Data: MSEL role Owner; a deployed MSEL using CITE with evaluation eval-1 named Harbor Evaluation and the authored model Harbor Questions.
     */
    it('shows the evaluation after the push', async () => {
      await renderInfo({
        myRoles: [MselRole.Owner],
        mselExtra: {
          ...cite,
          status: MselItemStatus.Deployed,
          citeEvaluationId: 'eval-1',
        },
        authored: AUTHORED,
        names: { citeEvaluationName: 'Harbor Evaluation' },
      });

      expect(
        screen.getByText('Harbor Questions (1 category, 0 options)'),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Open the Scoring Model tab' }),
      ).toBeInTheDocument();
      expect(screen.getByText('Evaluation:')).toBeInTheDocument();
      expect(screen.getByText('Harbor Evaluation')).toBeInTheDocument();
      expect(screen.getByTitle('Open in CITE')).toHaveAttribute(
        'href',
        expect.stringContaining('evaluation=eval-1'),
      );
    });
  });

  /**
   * Verifies: when the hub connection is replaced, the MSEL's applications behind the Caster warning load again.
   * Interacts with: HubReconnectService.announceReconnected, PlayerApplicationService.getApplicationsByMsel (stub).
   * Data: msel-1.
   */
  it('reloads the applications when the hub connection is replaced', async () => {
    const { appApi } = await renderInfo();
    const before = appApi.getApplicationsByMsel.mock.calls.length;

    TestBed.inject(HubReconnectService).announceReconnected();

    expect(appApi.getApplicationsByMsel).toHaveBeenCalledTimes(before + 1);
    expect(appApi.getApplicationsByMsel).toHaveBeenLastCalledWith('msel-1');
  });

  describe('Marking', () => {
    const markingSelect = (fixture: ComponentFixture<unknown>) =>
      TestbedHarnessEnvironment.loader(fixture).getHarnessOrNull(
        MatSelectHarness.with({ selector: '[aria-label="Marking"]' }),
      );
    const levelSelect = (fixture: ComponentFixture<unknown>) =>
      TestbedHarnessEnvironment.loader(fixture).getHarnessOrNull(
        MatSelectHarness.with({ selector: '[aria-label="TLP level"]' }),
      );
    const save = async () => {
      await userEvent.setup().click(screen.getAllByTitle('Save Changes')[0]);
    };

    /**
     * Verifies: a MSEL whose marking was never set shows None, offers the four markings, and asks for neither a TLP level nor a classification.
     * Interacts with: markings, MatSelectHarness.
     * Data: EditMsels; a MSEL with no marking, not using Gallery.
     */
    it('shows None for a MSEL with no marking set', async () => {
      const { fixture } = await renderInfo({
        permissions: [SystemPermission.EditMsels],
      });

      const select = await markingSelect(fixture);
      expect(await select.getValueText()).toBe('None');
      await select.open();
      expect(
        await Promise.all(
          (await select.getOptions()).map((option) => option.getText()),
        ),
      ).toEqual(['None', 'Exercise banner', 'TLP', 'Classification banner']);
      await select.close();
      expect(await levelSelect(fixture)).toBeNull();
      expect(
        screen.queryByLabelText('Classification banner'),
      ).not.toBeInTheDocument();
    });

    /**
     * Verifies: choosing TLP offers its levels, starting at CLEAR, and Save sends the marking and the level chosen.
     * Interacts with: setMarking, saveChanges, MselService.updateMsel (stub).
     * Data: EditMsels; a MSEL with no marking; the editor picks TLP, then TLP:AMBER, then saves.
     */
    it('saves a TLP marking with its level', async () => {
      const { fixture, mselApi } = await renderInfo({
        permissions: [SystemPermission.EditMsels],
      });

      await (await markingSelect(fixture)).clickOptions({ text: 'TLP' });
      const level = await levelSelect(fixture);
      expect(await level.getValueText()).toBe('TLP:CLEAR');
      await level.clickOptions({ text: 'TLP:AMBER' });
      expect(
        screen.getByText('Changes have not been saved!'),
      ).toBeInTheDocument();
      await save();

      expect(mselApi.updateMsel).toHaveBeenCalledTimes(1);
      const [id, edit] = mselApi.updateMsel.mock.calls[0];
      expect(id).toBe('msel-1');
      expect(edit).toEqual(
        expect.objectContaining({
          articleMarking: 'Tlp',
          articleMarkingText: 'AMBER',
        }),
      );
    });

    /**
     * Verifies: a classification banner is the planner's words, kept to the API's 120 characters, and Save sends them.
     * Interacts with: the Classification banner input, saveChanges, MselService.updateMsel (stub).
     * Data: EditMsels; a MSEL marked TLP:RED; the editor picks Classification banner and types its words.
     */
    it("saves a classification banner in the planner's words", async () => {
      const { fixture, mselApi } = await renderInfo({
        permissions: [SystemPermission.EditMsels],
        mselExtra: { articleMarking: 'Tlp', articleMarkingText: 'RED' },
      });
      const user = userEvent.setup();

      await (
        await markingSelect(fixture)
      ).clickOptions({ text: 'Classification banner' });
      const words = screen.getByLabelText('Classification banner');
      expect(words).toHaveValue('');
      expect(words).toHaveAttribute('maxlength', '120');
      await user.type(words, 'UNCLASSIFIED // FOR EXERCISE USE ONLY');
      await save();

      const [, edit] = mselApi.updateMsel.mock.calls[0];
      expect(edit).toEqual(
        expect.objectContaining({
          articleMarking: 'Classification',
          articleMarkingText: 'UNCLASSIFIED // FOR EXERCISE USE ONLY',
        }),
      );
    });

    /**
     * Verifies: choosing None drops the level a TLP marking had, so Save sends no text.
     * Interacts with: setMarking, saveChanges, MselService.updateMsel (stub).
     * Data: EditMsels; a MSEL marked TLP:GREEN; the editor picks None and saves.
     */
    it('saves None without the old TLP level', async () => {
      const { fixture, mselApi } = await renderInfo({
        permissions: [SystemPermission.EditMsels],
        mselExtra: { articleMarking: 'Tlp', articleMarkingText: 'GREEN' },
      });

      expect(await (await levelSelect(fixture)).getValueText()).toBe(
        'TLP:GREEN',
      );
      await (await markingSelect(fixture)).clickOptions({ text: 'None' });
      expect(await levelSelect(fixture)).toBeNull();
      await save();

      const [, edit] = mselApi.updateMsel.mock.calls[0];
      expect(edit).toEqual(
        expect.objectContaining({
          articleMarking: 'None',
          articleMarkingText: null,
        }),
      );
    });

    /**
     * Verifies: without EditMsels or an editing role the marking is shown but cannot be changed.
     * Interacts with: canEditMsel, real PermissionDataService (stubbed grants).
     * Data: every permission but EditMsels; the Viewer role; a MSEL with an exercise banner.
     */
    it('shows the marking read-only without EditMsels or an editing role', async () => {
      const { fixture } = await renderInfo({
        permissions: allBut(SystemPermission.EditMsels),
        myRoles: [MselRole.Viewer],
        mselExtra: { articleMarking: 'Exercise' },
      });

      const select = await markingSelect(fixture);
      expect(await select.isDisabled()).toBe(true);
      expect(await select.getValueText()).toBe('Exercise banner');
    });
  });
});
