// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.

import {
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatLabel } from '@angular/material/input';
import { MatRadioButton, MatRadioGroup } from '@angular/material/radio';
import { MatOption, MatSelect } from '@angular/material/select';
import { MatTooltip } from '@angular/material/tooltip';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, Subject, Subscription } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { CrucibleDialogService } from '@cmusei/crucible-common';
import {
  CiteService,
  Move,
  MselScoringModel,
  MselScoringModelService,
  ScoringModel,
  SystemPermission,
} from 'src/app/generated/blueprint.api';
import { MselDataService, MselPlus } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { ErrorService } from 'src/app/services/error/error.service';
import { showCiteAccessDenied } from 'src/app/utilities/cite-access';
import {
  canEditScoringModel,
  integrationsLocked,
} from 'src/app/utilities/msel-permissions';
import { normalizeScoringModel } from 'src/app/utilities/scoring-model';
import { MselScoringModelComponent } from '../msel-scoring-model/msel-scoring-model.component';
import {
  MselScoringModelEditorComponent,
  ScoringModelMove,
} from '../msel-scoring-model-editor/msel-scoring-model-editor.component';
import { MoveQuery } from 'src/app/data/move/move.query';

export type ScoringModelSource = 'link' | 'author';

/**
 * The Scoring Model tab of a MSEL that uses CITE: link one of CITE's scoring models or author one in Blueprint, each
 * saved through its own endpoint. The push builds the CITE evaluation from whichever it has, and both are locked while
 * the integrations are deployed.
 */
@Component({
  selector: 'app-msel-scoring-model-tab',
  templateUrl: './msel-scoring-model-tab.component.html',
  styleUrls: ['./msel-scoring-model-tab.component.scss'],
  imports: [
    FormsModule,
    MatIcon,
    MatButton,
    MatLabel,
    MatFormField,
    MatSelect,
    MatOption,
    MatRadioGroup,
    MatRadioButton,
    MatTooltip,
    MselScoringModelComponent,
    MselScoringModelEditorComponent,
  ],
})
export class MselScoringModelTabComponent implements OnInit, OnDestroy {
  private mselQuery = inject(MselQuery);
  private mselDataService = inject(MselDataService);
  private mselScoringModelService = inject(MselScoringModelService);
  private citeService = inject(CiteService);
  private permissionDataService = inject(PermissionDataService);
  private dialogService = inject(CrucibleDialogService);
  private errorService = inject(ErrorService);
  private moveQuery = inject(MoveQuery);

  readonly loggedInUserId = input<string>(undefined);
  readonly sourceGroup = viewChild(MatRadioGroup);
  // by its template name, so a test's stand-in editor is found too
  readonly authored = viewChild<MselScoringModelComponent>('authoredEditor');

  msel = new MselPlus();
  private originalMsel = new MselPlus();
  // the link chosen and not yet saved
  isChanged = false;
  // a link or unlink is being saved
  busy = false;
  scoringModelList: ScoringModel[] = [];
  // the model authored in Blueprint is saved as soon as it changes
  authoredScoringModel: MselScoringModel | null = null;
  source: ScoringModelSource = 'link';
  // what the authored model's Start From begins on: the CITE model that was linked, when the planner stores instead
  authorStartFrom = '';
  // the switch to a link is being confirmed: the link list shows while the authored model waits, hidden, for the answer
  linkPending = false;
  private unsubscribe$ = new Subject();
  // the linked CITE model as CITE has it now, read for show and never stored
  linked: MselScoringModel | null = null;
  linkedError = '';
  private linkedRead?: Subscription;
  private readonly mselId = signal('');
  private readonly moves = toSignal(this.moveQuery.selectAll(), {
    initialValue: [] as Move[],
  });
  // computed, so the editor's moves input changes only when the moves do
  readonly mselMoves = computed<ScoringModelMove[]>(() =>
    this.moves()
      .filter((m) => m.mselId === this.mselId())
      .map((m) => ({ moveNumber: +m.moveNumber, description: m.description })),
  );

  constructor() {
    // a build or Ask AI that authored the scoring model
    this.mselDataService.scoringModelChanged$
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((mselId) => {
        // the planner's unsaved edits are not dropped for it: it is loaded once they are saved or cancelled
        if (mselId === this.msel.id) {
          this.reloadWhenClean = true;
          this.reloadIfClean();
        }
      });
    (this.mselQuery.selectActive() as Observable<MselPlus>)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((msel) => {
        if (!msel) {
          return;
        }
        const isNewMsel = this.msel.id !== msel.id;
        const linkChanged =
          (this.originalMsel.citeScoringModelId || null) !==
          (msel.citeScoringModelId || null);
        Object.assign(this.originalMsel, msel);
        // the same MSEL loaded again (by Ask AI or a finished build) takes everything new but a link the planner has not saved
        const unsavedLink =
          !isNewMsel && this.hasPendingChanges()
            ? { citeScoringModelId: this.msel.citeScoringModelId }
            : {};
        Object.assign(this.msel, msel, unsavedLink);
        if (isNewMsel) {
          this.isChanged = false;
          this.mselId.set(msel.id);
          this.loadAuthoredScoringModel(msel.id);
        }
        if (isNewMsel || linkChanged) {
          this.loadLinked(msel.id);
        }
      });
    this.citeService.getScoringModels().subscribe({
      // the models an evaluation was made from belong to it; only the templates can be linked or copied
      next: (scoringModels) =>
        (this.scoringModelList = (scoringModels || []).filter(
          (sm) => !sm.evaluationId,
        )),
      error: (error) => {
        console.error('Failed to load CITE scoring models:', error);
        this.scoringModelList = [];
      },
    });
  }

  ngOnInit() {
    this.permissionDataService
      .load()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe();
  }

  // a linked CITE model is the link; everything else, a new MSEL included, is stored in Blueprint
  private loadAuthoredScoringModel(mselId: string) {
    this.authoredScoringModel = null;
    this.authorStartFrom = '';
    this.source = this.msel.citeScoringModelId ? 'link' : 'author';
    this.mselScoringModelService
      .getMselScoringModel(mselId)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe({
        next: (model) => {
          // the answer for a MSEL the user has since left is not this one's
          if (this.msel.id !== mselId) {
            return;
          }
          this.authoredScoringModel = model
            ? normalizeScoringModel(model)
            : null;
          this.source =
            model || !this.msel.citeScoringModelId ? 'author' : 'link';
        },
        error: (error) =>
          console.error('Failed to load the MSEL scoring model:', error),
      });
  }

  // the saved link, not one chosen and not yet linked
  linkedId(): string | null {
    return this.originalMsel.citeScoringModelId || null;
  }

  private loadLinked(mselId: string) {
    this.linked = null;
    this.linkedError = '';
    this.linkedRead?.unsubscribe();
    if (!this.linkedId()) {
      return;
    }
    this.linkedRead = this.mselScoringModelService
      .getMselLinkedScoringModel(mselId)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe({
        next: (model) => {
          if (this.msel.id === mselId) {
            this.linked = model ? normalizeScoringModel(model) : null;
          }
        },
        error: (error) => {
          console.error('Failed to read the linked CITE scoring model:', error);
          if (this.msel.id === mselId) {
            const detail = error?.error?.detail ?? error?.error?.title;
            this.linkedError =
              typeof detail === 'string' && detail
                ? detail
                : 'The linked scoring model could not be read from CITE.';
          }
        },
      });
  }

  integrationsLocked(): boolean {
    return integrationsLocked(this.msel);
  }

  // linking and authoring follow the same API rule, and the same lock
  canEdit(): boolean {
    return (
      !this.integrationsLocked() &&
      canEditScoringModel(
        this.msel,
        this.loggedInUserId(),
        this.permissionDataService.hasPermission(SystemPermission.EditMsels),
      )
    );
  }

  linkedScoringModelName(): string {
    return (
      this.scoringModelList.find((sm) => sm.id === this.msel.citeScoringModelId)
        ?.description ?? ''
    );
  }

  onSourceChange(source: ScoringModelSource) {
    if (source === 'author') {
      // storing in Blueprint ends the link at once, and a model chosen and not linked is dropped; Start From
      // offers the model that was linked, to copy it in
      this.cancelChanges();
      const linkedId = this.originalMsel.citeScoringModelId;
      this.authorStartFrom = this.scoringModelList.some(
        (sm) => sm.id === linkedId,
      )
        ? 'cite:' + linkedId
        : '';
      this.source = 'author';
      if (this.originalMsel.citeScoringModelId) {
        this.unlink();
      }
      return;
    }
    if (!this.authoredScoringModel) {
      this.source = source;
      return;
    }
    // linking a CITE model replaces the one authored here, which is deleted
    const authored = this.authoredScoringModel;
    this.linkPending = true;
    this.dialogService
      .confirm({
        title: 'Link a CITE Scoring Model',
        message: `Linking a CITE scoring model deletes "${authored.description}", the scoring model authored in Blueprint. Delete it?`,
        confirmText: 'Delete',
        cancelText: 'Cancel',
      })
      .afterClosed()
      .subscribe((confirmed) => {
        if (!confirmed) {
          this.keepAuthoredSource();
          return;
        }
        this.mselScoringModelService
          .deleteMselScoringModel(this.msel.id)
          .subscribe({
            next: () => {
              this.authoredScoringModel = null;
              this.source = 'link';
              this.linkPending = false;
            },
            error: (err) => {
              this.keepAuthoredSource();
              this.errorService.handleError(err);
            },
          });
      });
  }

  // the radio group moved to the link when it was clicked; the source it is bound to never did
  private keepAuthoredSource() {
    this.linkPending = false;
    const group = this.sourceGroup();
    if (group) {
      group.value = 'author';
    }
  }

  // the choice differs from the link: a model other than the linked one, or None while one is linked
  canLink(): boolean {
    return (
      !this.busy &&
      (this.msel.citeScoringModelId || null) !==
        (this.originalMsel.citeScoringModelId || null)
    );
  }

  // None is chosen while a model is linked, so the button clears the link
  unlinking(): boolean {
    return (
      !this.msel.citeScoringModelId && !!this.originalMsel.citeScoringModelId
    );
  }

  saveChanges() {
    this.saveLink(this.msel.citeScoringModelId || null);
  }

  private unlink() {
    this.saveLink(null, () => {
      this.source = 'link';
      const group = this.sourceGroup();
      if (group) {
        group.value = 'link';
      }
    });
  }

  private saveLink(citeScoringModelId: string | null, failed?: () => void) {
    this.busy = true;
    this.mselScoringModelService
      .linkMselScoringModel(this.msel.id, { citeScoringModelId })
      .subscribe({
        next: (msel) => {
          this.busy = false;
          this.isChanged = false;
          this.mselDataService.setAsDates(msel);
          this.mselDataService.updateStore(msel);
          // nothing linked is stored in Blueprint
          if (!msel.citeScoringModelId) {
            this.source = 'author';
          }
          this.reloadIfClean();
        },
        // the edit stays up to be retried
        error: (err: HttpErrorResponse) => {
          this.busy = false;
          failed?.();
          if (!showCiteAccessDenied(this.dialogService, err)) {
            this.errorService.handleError(err);
          }
        },
      });
  }

  cancelChanges() {
    this.isChanged = false;
    Object.assign(this.msel, this.originalMsel);
    this.reloadIfClean();
  }

  // a model authored while the planner had unsaved edits, loaded once they are gone
  private reloadWhenClean = false;

  // the planner saved the authored model, which is now the one there is
  authoredSaved(model: MselScoringModel | null) {
    this.authoredScoringModel = model;
    this.reloadWhenClean = false;
  }

  // the planner discarded their edits to the authored model, so one authored meanwhile is loaded now
  authoredDiscarded() {
    this.reloadIfClean();
  }

  private reloadIfClean() {
    if (this.reloadWhenClean && !this.hasPendingChanges() && this.msel.id) {
      this.reloadWhenClean = false;
      this.loadAuthoredScoringModel(this.msel.id);
    }
  }

  hasPendingChanges(): boolean {
    return (
      (this.source === 'link' && this.isChanged) || !!this.authored()?.isDirty()
    );
  }

  ngOnDestroy() {
    this.unsubscribe$.next(null);
    this.unsubscribe$.complete();
  }
}
