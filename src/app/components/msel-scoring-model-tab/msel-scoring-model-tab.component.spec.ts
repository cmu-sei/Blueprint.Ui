// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { MselDataService } from 'src/app/data/msel/msel-data.service';
import { describe, it, expect, vi } from 'vitest';
import { Component, input, output } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MatDialogRef } from '@angular/material/dialog';
import { MatSelectHarness } from '@angular/material/select/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { of, Subject, throwError } from 'rxjs';
import { CrucibleDialogService } from '@cmusei/crucible-common';
import {
  CiteService,
  Msel,
  MselItemStatus,
  MselRole,
  MselScoringModel,
  MselScoringModelLink,
  MselScoringModelService,
  MselService,
  ScoringModel,
  SystemPermission,
  SystemPermissionsService,
} from 'src/app/generated/blueprint.api';
import { MselStore } from 'src/app/data/msel/msel.store';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { ApiStub } from 'src/app/test-utils/api-stub';
import { dialogRefStub } from 'src/app/test-utils/dialog-refs';
import { permissionApiStubs } from 'src/app/test-utils/mock-permission-data.service';
import { renderComponent } from 'src/app/test-utils/render-component';
import { CITE_ACCESS_DENIED } from 'src/app/utilities/cite-access';
import { MselScoringModelComponent } from '../msel-scoring-model/msel-scoring-model.component';
import {
  MselScoringModelEditorComponent,
  ScoringModelMove,
} from '../msel-scoring-model-editor/msel-scoring-model-editor.component';
import { MselScoringModelTabComponent } from './msel-scoring-model-tab.component';

@Component({ selector: 'app-msel-scoring-model', template: '' })
class MselScoringModelStub {
  readonly mselId = input<string>(undefined);
  readonly scoringModel = input<MselScoringModel | null>(null);
  readonly canEdit = input<boolean>(false);
  readonly citeScoringModels = input<ScoringModel[]>([]);
  readonly initialStartFrom = input('');
  readonly scoringModelChange = output<MselScoringModel | null>();
  readonly discarded = output<void>();
  dirty = false;
  isDirty = () => this.dirty;
}

// the linked CITE model, shown read-only
@Component({ selector: 'app-msel-scoring-model-editor', template: '' })
class MselScoringModelEditorStub {
  readonly model = input<MselScoringModel>(undefined);
  readonly moves = input<ScoringModelMove[]>([]);
  readonly canEdit = input(false);
}

const ME = 'user-me';
const LINKED: MselScoringModel = {
  mselId: 'msel-1',
  description: 'Project Lagoon Questions by Move',
  categories: [],
};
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
// the CITE templates, and a model that belongs to an evaluation and so cannot be linked
const CITE_MODELS: ScoringModel[] = [
  { id: 'cite-1', description: 'Project Lagoon Questions by Move' },
  { id: 'cite-2', description: 'NCISS' },
  {
    id: 'cite-eval',
    description: 'Harbor Questions (evaluation)',
    evaluationId: 'eval-9',
  },
];

function msel(myRoles: MselRole[] = [], extra: Partial<Msel> = {}): Msel {
  return {
    id: 'msel-1',
    name: 'Exercise Alpha',
    status: MselItemStatus.Pending,
    useCite: true,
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
    authored?: MselScoringModel | null;
    citeModels?: ScoringModel[];
    // what reading the linked CITE model answers: a model, or the error CITE's refusal gives
    linked?: MselScoringModel | HttpErrorResponse;
  } = {},
) {
  const {
    permissions = [],
    myRoles = [MselRole.Owner],
    mselExtra = {},
    authored = null,
    citeModels = CITE_MODELS,
    linked = LINKED,
  } = overrides;
  const citeApi = {
    getScoringModels: vi.fn(() => of(structuredClone(citeModels))),
  } satisfies ApiStub<CiteService>;
  const scoringModelApi = {
    getMselScoringModel: vi.fn(() => of(structuredClone(authored))),
    getMselLinkedScoringModel: vi.fn(() =>
      linked instanceof HttpErrorResponse
        ? throwError(() => linked)
        : of(structuredClone(linked)),
    ),
    deleteMselScoringModel: vi.fn(() => of<unknown>(null)),
    // the API answers the MSEL as the link left it
    linkMselScoringModel: vi.fn((_id: string, body: MselScoringModelLink) =>
      of<Msel>({
        ...msel(myRoles, mselExtra),
        citeScoringModelId: body.citeScoringModelId,
      }),
    ),
  } satisfies ApiStub<MselScoringModelService>;
  // the Config tab's save; the link is not saved through it
  const mselApi = {
    updateMsel: vi.fn((_id: string, body: Msel) => of(structuredClone(body))),
  } satisfies ApiStub<MselService>;
  // The user confirms every dialog.
  const confirm = vi.fn(() => dialogRefStub<unknown, boolean>(true).dialogRef);
  const permissionApis = permissionApiStubs({ system: permissions });
  const rendered = await renderComponent(MselScoringModelTabComponent, {
    childStubs: [
      { replace: MselScoringModelComponent, with: MselScoringModelStub },
      {
        replace: MselScoringModelEditorComponent,
        with: MselScoringModelEditorStub,
      },
    ],
    providers: [
      {
        provide: SystemPermissionsService,
        useValue: permissionApis.systemPermissions,
      },
      PermissionDataService,
      { provide: CiteService, useValue: citeApi },
      { provide: MselScoringModelService, useValue: scoringModelApi },
      { provide: MselService, useValue: mselApi },
      {
        provide: CrucibleDialogService,
        useValue: { confirm } satisfies Pick<CrucibleDialogService, 'confirm'>,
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
  return { ...rendered, citeApi, scoringModelApi, mselApi, confirm };
}

const authoredChild = (fixture: ComponentFixture<unknown>) =>
  fixture.debugElement.query(By.directive(MselScoringModelStub))
    ?.componentInstance as MselScoringModelStub;
const linkedEditor = (fixture: ComponentFixture<unknown>) =>
  fixture.debugElement.query(By.directive(MselScoringModelEditorStub))
    ?.componentInstance as MselScoringModelEditorStub;
const linkRadio = () => screen.getByRole('radio', { name: 'Link to CITE' });
const authorRadio = () =>
  screen.getByRole('radio', { name: 'Store in Blueprint' });
const linkButton = () => screen.getByRole('button', { name: 'Link' });
const linkSelect = (fixture: ComponentFixture<unknown>) =>
  TestbedHarnessEnvironment.loader(fixture).getHarness(
    MatSelectHarness.with({ ancestor: '.link-select' }),
  );

describe('MselScoringModelTabComponent', () => {
  /**
   * Verifies: a MSEL with its own scoring model opens on Store in Blueprint, with the model, its numbers as numbers, and the CITE templates to copy handed to the editor.
   * Interacts with: MselScoringModelService.getMselScoringModel (stub), CiteService.getScoringModels (stub), app-msel-scoring-model (stub) inputs.
   * Data: MSEL role Owner; a pending MSEL with the authored model Harbor Questions; CITE_MODELS, one of which belongs to an evaluation.
   */
  it('opens an authored model in the editor', async () => {
    const { fixture, scoringModelApi } = await renderTab({
      authored: AUTHORED,
    });

    expect(scoringModelApi.getMselScoringModel).toHaveBeenCalledWith('msel-1');
    expect(authorRadio()).toBeChecked();
    const child = authoredChild(fixture);
    expect(child.mselId()).toBe('msel-1');
    expect(child.scoringModel().description).toBe('Harbor Questions');
    expect(child.scoringModel().categories[0].displayOrder).toBe(1);
    expect(child.canEdit()).toBe(true);
    expect(child.citeScoringModels().map((m) => m.id)).toEqual([
      'cite-1',
      'cite-2',
    ]);
    expect(
      screen.queryByRole('button', { name: /Link|Save Changes/ }),
    ).not.toBeInTheDocument();
  });

  /**
   * Verifies: a MSEL with no scoring model of either kind, a new one included, is stored in Blueprint, with no model to start
   * from yet, and Link to CITE offers CITE's templates behind a Link button that waits for one.
   * Interacts with: the source radio group, app-msel-scoring-model (stub), the CITE Scoring Model select (MatSelectHarness).
   * Data: MSEL role Owner; a pending MSEL with no scoring model of either kind; CITE_MODELS.
   */
  it('stores a MSEL with no scoring model in Blueprint, and offers CITE models to link', async () => {
    const { fixture, scoringModelApi } = await renderTab();

    expect(authorRadio()).toBeChecked();
    expect(authoredChild(fixture).scoringModel()).toBeNull();
    expect(authoredChild(fixture).initialStartFrom()).toBe('');
    expect(scoringModelApi.getMselLinkedScoringModel).not.toHaveBeenCalled();
    await userEvent.setup().click(linkRadio());
    fixture.detectChanges();

    expect(authoredChild(fixture)).toBeUndefined();
    expect(linkButton()).toBeDisabled();
    const select = await linkSelect(fixture);
    await select.open();
    expect(
      await Promise.all((await select.getOptions()).map((o) => o.getText())),
    ).toEqual(['-- None --', 'Project Lagoon Questions by Move', 'NCISS']);
  });

  /**
   * Verifies: the choice is held until Link, which sends only the chosen model to the link endpoint, not the whole MSEL, the MSEL
   * the API answers replaces the one in the store, and the tab then shows the linked model.
   * Interacts with: the CITE Scoring Model select, Link, MselScoringModelService.linkMselScoringModel (stub), MselService.updateMsel (stub), MselStore.
   * Data: MSEL role Owner; a pending MSEL with no linked model; NCISS chosen.
   */
  it('saves the linked model through the link endpoint', async () => {
    const { fixture, mselApi, scoringModelApi } = await renderTab();
    const user = userEvent.setup();
    await user.click(linkRadio());
    fixture.detectChanges();

    const select = await linkSelect(fixture);
    await select.open();
    await select.clickOptions({ text: 'NCISS' });
    fixture.detectChanges();
    expect(fixture.componentInstance.hasPendingChanges()).toBe(true);
    expect(scoringModelApi.linkMselScoringModel).not.toHaveBeenCalled();
    await user.click(linkButton());
    fixture.detectChanges();

    expect(
      scoringModelApi.linkMselScoringModel,
    ).toHaveBeenCalledExactlyOnceWith('msel-1', {
      citeScoringModelId: 'cite-2',
    });
    expect(mselApi.updateMsel).not.toHaveBeenCalled();
    expect(
      TestBed.inject(MselStore).getValue().entities['msel-1']
        .citeScoringModelId,
    ).toBe('cite-2');
    expect(fixture.componentInstance.hasPendingChanges()).toBe(false);
    expect(linkRadio()).toBeChecked();
    expect(linkButton()).toBeDisabled();
    expect(scoringModelApi.getMselLinkedScoringModel).toHaveBeenCalledWith(
      'msel-1',
    );
  });

  /**
   * Verifies: a scoring model authored elsewhere (a build or Ask AI) is loaded again, but not over unsaved edits.
   * Interacts with: MselDataService.scoringModelChanged$, MselScoringModelService.getMselScoringModel (stub).
   * Data: a notice for msel-1 with nothing pending, then one with a link chosen but not saved.
   */
  it('reloads an authored model unless edits are unsaved', async () => {
    const { fixture, scoringModelApi } = await renderTab();
    await userEvent.setup().click(linkRadio());
    fixture.detectChanges();
    const changed = TestBed.inject(MselDataService).scoringModelChanged$;
    const loads = scoringModelApi.getMselScoringModel.mock.calls.length;

    changed.next('msel-1');
    expect(scoringModelApi.getMselScoringModel.mock.calls.length).toBe(
      loads + 1,
    );

    // nothing is linked or authored, so the reload stores the MSEL in Blueprint again; the planner links once more
    fixture.detectChanges();
    expect(authorRadio()).toBeChecked();
    await userEvent.setup().click(linkRadio());
    fixture.detectChanges();
    const select = await linkSelect(fixture);
    await select.open();
    await select.clickOptions({ text: 'NCISS' });
    fixture.detectChanges();
    changed.next('msel-1');
    expect(scoringModelApi.getMselScoringModel.mock.calls.length).toBe(
      loads + 1,
    );
    expect(fixture.componentInstance.hasPendingChanges()).toBe(true);

    // the MSEL loaded again while the link is unsaved takes what else changed, and keeps the planner's choice
    const tab = fixture.componentInstance as unknown as {
      msel: { description?: string; citeScoringModelId?: string };
      cancelChanges: () => void;
    };
    const chosen = tab.msel.citeScoringModelId;
    TestBed.inject(MselStore).update('msel-1', {
      description: 'Reloaded',
      citeScoringModelId: null,
    });
    fixture.detectChanges();
    expect(tab.msel.description).toBe('Reloaded');
    expect(tab.msel.citeScoringModelId).toBe(chosen);
    expect(fixture.componentInstance.hasPendingChanges()).toBe(true);

    // once the edit is cancelled, the model authored meanwhile is loaded
    tab.cancelChanges();
    expect(scoringModelApi.getMselScoringModel.mock.calls.length).toBe(
      loads + 2,
    );
  });

  /**
   * Verifies: a model authored elsewhere while the authored model had unsaved edits is loaded once the planner discards
   * them in the editor, so a later Save does not send the model from before.
   * Interacts with: MselDataService.scoringModelChanged$, app-msel-scoring-model (stub) discarded output,
   * MselScoringModelService.getMselScoringModel (stub).
   * Data: the authored model Harbor Questions with unsaved edits when the notice comes.
   */
  it('loads a model authored meanwhile once the editor discards its edits', async () => {
    const { fixture, scoringModelApi } = await renderTab({
      authored: AUTHORED,
    });
    const child = authoredChild(fixture);
    const loads = scoringModelApi.getMselScoringModel.mock.calls.length;
    child.dirty = true;

    TestBed.inject(MselDataService).scoringModelChanged$.next('msel-1');
    expect(scoringModelApi.getMselScoringModel.mock.calls.length).toBe(loads);

    child.dirty = false;
    child.discarded.emit();
    expect(scoringModelApi.getMselScoringModel.mock.calls.length).toBe(
      loads + 1,
    );
  });

  /**
   * Verifies: choosing -- None -- over a link turns Link into Unlink, which clears the link, sent as null, and leaves the
   * MSEL storing its scoring model in Blueprint.
   * Interacts with: the CITE Scoring Model select, Unlink, MselScoringModelService.linkMselScoringModel (stub).
   * Data: MSEL role Owner; a pending MSEL linked to cite-1; -- None -- chosen.
   */
  it('unlinks with None', async () => {
    const { fixture, scoringModelApi } = await renderTab({
      mselExtra: { citeScoringModelId: 'cite-1' },
    });
    expect(linkRadio()).toBeChecked();

    const select = await linkSelect(fixture);
    await select.open();
    await select.clickOptions({ text: '-- None --' });
    fixture.detectChanges();
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Unlink' }));
    fixture.detectChanges();

    expect(
      scoringModelApi.linkMselScoringModel,
    ).toHaveBeenCalledExactlyOnceWith('msel-1', { citeScoringModelId: null });
    expect(authorRadio()).toBeChecked();
  });

  /**
   * Verifies: when CITE will not let the user read the chosen model, a dialog gives the API's reason, and the choice stays up unsaved.
   * Interacts with: MselScoringModelService.linkMselScoringModel (stub, 403 with the CITE access denied problem type), CrucibleDialogService.confirm (stub).
   * Data: MSEL role Owner; a pending MSEL with no linked model; NCISS chosen, which CITE shows the user only as a participant.
   */
  it('explains in a dialog when CITE refuses the link', async () => {
    const { fixture, scoringModelApi, confirm } = await renderTab();
    await userEvent.setup().click(linkRadio());
    fixture.detectChanges();
    const reason =
      'You can view the CITE scoring model "NCISS" only as a participant, without its equations and weights.';
    scoringModelApi.linkMselScoringModel.mockReturnValueOnce(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 403,
            error: { type: CITE_ACCESS_DENIED, title: reason },
          }),
      ),
    );

    const select = await linkSelect(fixture);
    await select.open();
    await select.clickOptions({ text: 'NCISS' });
    fixture.detectChanges();
    await userEvent.setup().click(linkButton());
    fixture.detectChanges();

    expect(confirm).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: 'CITE Access Denied', message: reason }),
    );
    expect(fixture.componentInstance.hasPendingChanges()).toBe(true);
    expect(linkButton()).toBeEnabled();
    expect(
      TestBed.inject(MselStore).getValue().entities['msel-1']
        .citeScoringModelId,
    ).toBeUndefined();
  });

  /**
   * Verifies: choosing Store in Blueprint ends the link at once, drops a link chosen and not saved, so leaving the tab asks
   * about nothing, and starts the authored model's Start From on the CITE model that was linked.
   * Interacts with: the CITE Scoring Model select, the source radio group, MselScoringModelService.linkMselScoringModel (stub),
   * app-msel-scoring-model (stub) initialStartFrom, hasPendingChanges.
   * Data: MSEL role Owner; a pending MSEL linked to cite-1; NCISS chosen, then Store in Blueprint.
   */
  it('unlinks at once on Store in Blueprint, starting from the linked model', async () => {
    const { fixture, scoringModelApi } = await renderTab({
      mselExtra: { citeScoringModelId: 'cite-1' },
    });

    const select = await linkSelect(fixture);
    await select.open();
    await select.clickOptions({ text: 'NCISS' });
    fixture.detectChanges();
    expect(fixture.componentInstance.hasPendingChanges()).toBe(true);
    await userEvent.setup().click(authorRadio());
    fixture.detectChanges();

    expect(fixture.componentInstance.hasPendingChanges()).toBe(false);
    expect(
      scoringModelApi.linkMselScoringModel,
    ).toHaveBeenCalledExactlyOnceWith('msel-1', { citeScoringModelId: null });
    expect(authorRadio()).toBeChecked();
    expect(authoredChild(fixture).initialStartFrom()).toBe('cite:cite-1');
  });

  /**
   * Verifies: Link waits for a choice other than the linked model, and there are no Save Changes or Cancel Changes buttons.
   * Interacts with: the CITE Scoring Model select, Link.
   * Data: MSEL role Owner; a pending MSEL linked to cite-1; NCISS chosen, then cite-1 again.
   */
  it('enables Link only for another model', async () => {
    const { fixture } = await renderTab({
      mselExtra: { citeScoringModelId: 'cite-1' },
    });

    const select = await linkSelect(fixture);
    expect(await select.getValueText()).toBe(
      'Project Lagoon Questions by Move',
    );
    expect(linkButton()).toBeDisabled();
    await select.open();
    await select.clickOptions({ text: 'NCISS' });
    fixture.detectChanges();
    expect(linkButton()).toBeEnabled();
    await select.open();
    await select.clickOptions({ text: 'Project Lagoon Questions by Move' });
    fixture.detectChanges();

    expect(linkButton()).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: /Save Changes|Cancel Changes/ }),
    ).not.toBeInTheDocument();
  });

  /**
   * Verifies: going back to Store in Blueprint with nothing linked opens the editor with no model, Start From on None, and
   * saves nothing.
   * Interacts with: the source radio group, app-msel-scoring-model (stub), MselScoringModelService.linkMselScoringModel (stub).
   * Data: MSEL role Owner; a pending MSEL with no scoring model; Link to CITE, then Store in Blueprint.
   */
  it('goes back to storing without saving when nothing is linked', async () => {
    const { fixture, scoringModelApi } = await renderTab();
    const user = userEvent.setup();

    await user.click(linkRadio());
    fixture.detectChanges();
    await user.click(authorRadio());
    fixture.detectChanges();

    expect(authoredChild(fixture).scoringModel()).toBeNull();
    expect(authoredChild(fixture).canEdit()).toBe(true);
    expect(authoredChild(fixture).initialStartFrom()).toBe('');
    expect(scoringModelApi.linkMselScoringModel).not.toHaveBeenCalled();
  });

  /**
   * Verifies: going back to linking a CITE model deletes the authored model once the planner confirms.
   * Interacts with: CrucibleDialogService.confirm (stub, confirms), MselScoringModelService.deleteMselScoringModel (stub).
   * Data: MSEL role Owner; a pending MSEL with the authored model Harbor Questions.
   */
  it('deletes the authored model when the planner links a CITE model instead', async () => {
    const { fixture, confirm, scoringModelApi } = await renderTab({
      authored: AUTHORED,
    });

    await userEvent.setup().click(linkRadio());
    fixture.detectChanges();

    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Link a CITE Scoring Model',
        message:
          'Linking a CITE scoring model deletes "Harbor Questions", the scoring model authored in Blueprint. Delete it?',
        confirmText: 'Delete',
      }),
    );
    expect(scoringModelApi.deleteMselScoringModel).toHaveBeenCalledWith(
      'msel-1',
    );
    expect(authoredChild(fixture)).toBeUndefined();
    expect(linkRadio()).toBeChecked();
  });

  /**
   * Verifies: while the confirmation is open the CITE list shows and the authored model is hidden, and declining keeps the
   * authored model in the same editor, so unsaved edits survive.
   * Interacts with: CrucibleDialogService.confirm (stub, declines once), MselScoringModelService.deleteMselScoringModel (stub).
   * Data: MSEL role Owner; a pending MSEL with the authored model Harbor Questions.
   */
  it('keeps the authored model when the planner declines', async () => {
    const { fixture, confirm, scoringModelApi } = await renderTab({
      authored: AUTHORED,
    });
    // a real confirmation answers after the click has been rendered
    const declined = new Subject<boolean>();
    confirm.mockReturnValueOnce({
      afterClosed: () => declined.asObservable(),
    } as MatDialogRef<unknown, boolean>);

    const editor = authoredChild(fixture);
    await userEvent.setup().click(linkRadio());
    fixture.detectChanges();

    // while the planner decides, the CITE list shows and the authored model waits, hidden, not removed
    expect(fixture.debugElement.query(By.css('.link-row'))).not.toBeNull();
    expect(authoredChild(fixture)).toBe(editor);
    expect(
      fixture.debugElement.query(By.directive(MselScoringModelStub))
        .nativeElement.parentElement.hidden,
    ).toBe(true);
    declined.next(false);
    fixture.detectChanges();

    expect(scoringModelApi.deleteMselScoringModel).not.toHaveBeenCalled();
    expect(authorRadio()).toBeChecked();
    // the same editor, so its unsaved edits are kept
    expect(authoredChild(fixture)).toBe(editor);
    expect(fixture.debugElement.query(By.css('.link-row'))).toBeNull();
    expect(authoredChild(fixture).scoringModel().description).toBe(
      'Harbor Questions',
    );
  });

  /**
   * Verifies: while the MSEL is pushed the source cannot be changed and the authored model is read-only.
   * Interacts with: integrationsLocked, the source radio group, app-msel-scoring-model (stub) canEdit.
   * Data: MSEL role Owner; a deployed MSEL with an evaluation and the authored model Harbor Questions.
   */
  it('locks the authored model while the MSEL is pushed', async () => {
    const { fixture } = await renderTab({
      mselExtra: {
        status: MselItemStatus.Deployed,
        citeEvaluationId: 'eval-1',
      },
      authored: AUTHORED,
    });

    expect(linkRadio()).toBeDisabled();
    expect(authoredChild(fixture).canEdit()).toBe(false);
    expect(
      screen.getByText(/locked while the integrations are deployed/),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: while the MSEL is pushed the linked model is shown, by id and name, rather than offered, and there is nothing to save.
   * Interacts with: integrationsLocked, linkedScoringModelName.
   * Data: MSEL role Owner; a deployed MSEL with an evaluation, linked to cite-1.
   */
  it('shows the linked model read-only while the MSEL is pushed', async () => {
    const { fixture } = await renderTab({
      mselExtra: {
        status: MselItemStatus.Deployed,
        citeEvaluationId: 'eval-1',
        citeScoringModelId: 'cite-1',
      },
    });

    expect(linkRadio()).toBeDisabled();
    expect(fixture.debugElement.query(By.css('.link-select'))).toBeNull();
    expect(screen.getByText('cite-1')).toBeInTheDocument();
    expect(
      screen.getByText('Project Lagoon Questions by Move'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Link|Save Changes/ }),
    ).not.toBeInTheDocument();
    expect(linkedEditor(fixture).canEdit()).toBe(false);
  });

  /**
   * Verifies: an Editor may link and author, as the API lets EditMsels, the owner or an editor change the scoring model.
   * Interacts with: real PermissionDataService over SystemPermissionsService (stub), MselPlus.hasRole.
   * Data: the Editor role with no permission; a pending MSEL linked to cite-1.
   */
  it('lets an Editor link and author', async () => {
    const { fixture } = await renderTab({
      myRoles: [MselRole.Editor],
      mselExtra: { citeScoringModelId: 'cite-1' },
    });

    expect(linkRadio()).toBeEnabled();
    expect(authorRadio()).toBeEnabled();
    expect(await (await linkSelect(fixture)).isDisabled()).toBe(false);
  });

  /**
   * Verifies: the MSEL's other roles, an Approver here, only see the linked model.
   * Interacts with: canEdit.
   * Data: the Approver role (near miss: not Owner or Editor); a pending MSEL linked to cite-1.
   */
  it('lets an Approver only look', async () => {
    const { fixture } = await renderTab({
      myRoles: [MselRole.Approver],
      mselExtra: { citeScoringModelId: 'cite-1' },
    });

    expect(linkRadio()).toBeDisabled();
    expect(fixture.debugElement.query(By.css('.link-select'))).toBeNull();
  });

  /**
   * Verifies: someone with no role and no permission only sees the linked model.
   * Interacts with: canEdit.
   * Data: no role; a pending MSEL linked to cite-1.
   */
  it('lets a viewer only look', async () => {
    const { fixture } = await renderTab({
      myRoles: [],
      mselExtra: { citeScoringModelId: 'cite-1' },
    });

    expect(linkRadio()).toBeDisabled();
    expect(fixture.debugElement.query(By.css('.link-select'))).toBeNull();
    expect(
      screen.getByText('Project Lagoon Questions by Move'),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: a linked CITE model is read from CITE and shown read-only under the link, in the editor with editing off.
   * Interacts with: MselScoringModelService.getMselLinkedScoringModel (stub), app-msel-scoring-model-editor (stub).
   * Data: MSEL role Owner; a pending MSEL linked to cite-1, which reads as Project Lagoon Questions by Move.
   */
  it('shows the linked model read-only', async () => {
    const { fixture, scoringModelApi } = await renderTab({
      mselExtra: { citeScoringModelId: 'cite-1' },
    });

    expect(scoringModelApi.getMselLinkedScoringModel).toHaveBeenCalledWith(
      'msel-1',
    );
    expect(
      screen.getByRole('heading', { name: 'Linked Scoring Model' }),
    ).toBeInTheDocument();
    const editor = linkedEditor(fixture);
    expect(editor.model().description).toBe('Project Lagoon Questions by Move');
    expect(editor.canEdit()).toBe(false);
    expect(authoredChild(fixture)).toBeUndefined();
  });

  /**
   * Verifies: when CITE will not answer the linked model, the tab says why in its place.
   * Interacts with: MselScoringModelService.getMselLinkedScoringModel (stub, 403 with a detail).
   * Data: MSEL role Owner; a pending MSEL linked to cite-1 that the user cannot view in CITE.
   */
  it('says why the linked model cannot be shown', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { fixture } = await renderTab({
      mselExtra: { citeScoringModelId: 'cite-1' },
      linked: new HttpErrorResponse({
        status: 403,
        error: { detail: 'You cannot view this scoring model in CITE.' },
      }),
    });

    expect(
      screen.getByText('You cannot view this scoring model in CITE.'),
    ).toBeInTheDocument();
    expect(linkedEditor(fixture)).toBeUndefined();
  });

  /**
   * Verifies: the two source radios explain where the scoring model lives and when it reaches CITE.
   * Interacts with: matTooltip on the mat-radio-button hosts (accessible description, set in a microtask).
   * Data: MSEL role Owner; a pending MSEL with nothing linked or authored.
   */
  it('explains the two sources in their tooltips', async () => {
    await renderTab();

    expect(linkRadio().closest('mat-radio-button')).toHaveAccessibleDescription(
      'Build the CITE evaluation from a scoring model that already exists in CITE and is maintained there.',
    );
    expect(
      authorRadio().closest('mat-radio-button'),
    ).toHaveAccessibleDescription(
      'Write the scoring model here with the MSEL; Blueprint creates it in CITE when the integrations are pushed.',
    );
  });
});
