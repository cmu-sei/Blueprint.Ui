// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.

import {
  Component,
  OnDestroy,
  OnInit,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import {
  MatAccordion,
  MatExpansionPanel,
  MatExpansionPanelContent,
  MatExpansionPanelDescription,
  MatExpansionPanelHeader,
  MatExpansionPanelTitle,
} from '@angular/material/expansion';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatHint, MatLabel } from '@angular/material/input';
import { MatRadioButton, MatRadioGroup } from '@angular/material/radio';
import { MatOption, MatSelect } from '@angular/material/select';
import { MatTooltip } from '@angular/material/tooltip';
import { Observable, Subject, Subscription } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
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
  SystemPermission,
} from 'src/app/generated/blueprint.api';
import { MselDataService, MselPlus } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { ErrorService } from 'src/app/services/error/error.service';
import {
  canEditCasterCopy,
  canUpdateMsel,
  integrationsLocked,
} from 'src/app/utilities/msel-permissions';

/** A file of the stored copy, by where it sits in the directory chain. */
export interface CasterCopyFile {
  path: string;
  // the directory above the exported one it is shared from, or the workspace of the exported directory it belongs to
  note: string;
  content: string;
}

export type CasterTopologySource = 'link' | 'store';

/**
 * The Caster tab of a MSEL that uses Caster, which links a Caster directory or stores a copy of one in Blueprint, as
 * the Scoring Model tab links a CITE scoring model or stores one. Linked, the push deploys the directory, and
 * downloading the MSEL's JSON file refreshes a copy of it for the file to carry. Stored, the copy is the MSEL's own,
 * and Create Caster Directory imports it, as the user, as a new Caster project the MSEL then links: a push or a
 * launch deploys only a linked directory, so only users Caster lets create projects put terraform into Caster. Going
 * back to a link deletes the copy. Both are locked while the integrations are deployed.
 */
@Component({
  selector: 'app-msel-caster-tab',
  templateUrl: './msel-caster-tab.component.html',
  styleUrls: ['./msel-caster-tab.component.scss'],
  imports: [
    NgTemplateOutlet,
    DatePipe,
    FormsModule,
    MatAccordion,
    MatButton,
    MatExpansionPanel,
    MatExpansionPanelContent,
    MatExpansionPanelDescription,
    MatExpansionPanelHeader,
    MatExpansionPanelTitle,
    MatFormField,
    MatHint,
    MatIcon,
    MatLabel,
    MatOption,
    MatRadioButton,
    MatRadioGroup,
    MatSelect,
    MatTooltip,
  ],
})
export class MselCasterTabComponent implements OnInit, OnDestroy {
  private mselQuery = inject(MselQuery);
  private mselDataService = inject(MselDataService);
  private mselCasterExportService = inject(MselCasterExportService);
  private casterService = inject(CasterService);
  private permissionDataService = inject(PermissionDataService);
  private settingsService = inject(ComnSettingsService);
  private dialogService = inject(CrucibleDialogService);
  private errorService = inject(ErrorService);

  readonly loggedInUserId = input<string>(undefined);
  readonly sourceGroup = viewChild(MatRadioGroup);

  msel = new MselPlus();
  // the directory chosen and not yet saved
  casterDirectoryId: string | null = null;
  isChanged = false;
  directoryList: CasterDirectory[] = [];
  directoryError = '';
  copy: MselCasterExport | null = null;
  copyLoaded = false;
  // a copy that could not be read is unknown, not absent: saving another directory may delete it
  copyError = false;
  // the first read of the copy, cancelled once a store, delete or relink has settled it, so a late answer
  // cannot put back what was there before
  private copyRead?: Subscription;
  // the linked directory as Caster has it now, read for show and never stored
  linked: MselCasterExport | null = null;
  linkedError = '';
  private linkedRead?: Subscription;
  busy = false;
  source: CasterTopologySource = 'link';
  // the planner chose the source, so what loads later does not choose it for them
  private sourceChosen = false;
  // the directory to store a copy of
  startFrom = '';
  private unsubscribe$ = new Subject();

  constructor() {
    (this.mselQuery.selectActive() as Observable<MselPlus>)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((msel) => {
        if (!msel) {
          return;
        }
        const isNewMsel = this.msel.id !== msel.id;
        // a save, or an import, can change the directory, and a pending choice is kept only on the same MSEL
        const directoryChanged =
          this.msel.casterDirectoryId !== msel.casterDirectoryId;
        Object.assign(this.msel, msel);
        if (isNewMsel || !this.isChanged || directoryChanged) {
          this.casterDirectoryId = msel.casterDirectoryId ?? null;
          this.isChanged = false;
        }
        if (isNewMsel || directoryChanged) {
          this.sourceChosen = false;
          this.chooseSource();
        }
        if (isNewMsel) {
          this.loadCopy(msel.id);
        }
        if (isNewMsel || directoryChanged) {
          this.loadLinked(msel.id);
        }
      });
  }

  // a linked directory is the link; everything else, a new MSEL included, is stored in Blueprint
  private chooseSource() {
    if (this.sourceChosen || !this.msel.id) {
      return;
    }
    this.source = this.msel.casterDirectoryId ? 'link' : 'store';
  }

  ngOnInit() {
    this.permissionDataService
      .load()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe();
    this.loadDirectories();
  }

  // the directories this user can view in Caster, which Caster answers with the user's own permissions
  private loadDirectories() {
    this.casterService
      .getCasterDirectories()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe({
        next: (directories) => {
          this.directoryList = directories || [];
          this.directoryError = '';
        },
        error: (error) => {
          console.error('Failed to load Caster directories:', error);
          this.directoryList = [];
          this.directoryError =
            'Caster directories could not be loaded. You need access to Caster to choose one.';
        },
      });
  }

  private loadCopy(mselId: string) {
    this.copy = null;
    this.copyLoaded = false;
    this.copyError = false;
    this.copyRead?.unsubscribe();
    this.copyRead = this.mselCasterExportService
      .getMselCasterExport(mselId)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe({
        next: (copy) => {
          // the answer for a MSEL the user has since left is not this one's
          if (this.msel.id !== mselId) {
            return;
          }
          this.copy = copy || null;
          this.copyLoaded = true;
          this.chooseSource();
        },
        error: (error) => {
          console.error(
            'Failed to load the MSEL copy of its Caster directory:',
            error,
          );
          if (this.msel.id === mselId) {
            this.copyError = true;
          }
        },
      });
  }

  private loadLinked(mselId: string) {
    this.linked = null;
    this.linkedError = '';
    this.linkedRead?.unsubscribe();
    if (!this.msel.casterDirectoryId) {
      return;
    }
    this.linkedRead = this.mselCasterExportService
      .getMselCasterDirectory(mselId)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe({
        next: (linked) => {
          if (this.msel.id === mselId) {
            this.linked = linked || null;
          }
        },
        error: (error) => {
          console.error('Failed to read the linked Caster directory:', error);
          if (this.msel.id === mselId) {
            const detail = error?.error?.detail ?? error?.error?.title;
            this.linkedError =
              typeof detail === 'string' && detail
                ? detail
                : 'The linked directory could not be read from Caster.';
          }
        },
      });
  }

  integrationsLocked(): boolean {
    return integrationsLocked(this.msel);
  }

  private hasEditMsels(): boolean {
    return this.permissionDataService.hasPermission(SystemPermission.EditMsels);
  }

  // the directory is one of the MSEL's settings, saved as they are
  canEditDirectory(): boolean {
    return (
      !this.integrationsLocked() &&
      canUpdateMsel(this.msel, this.loggedInUserId(), this.hasEditMsels())
    );
  }

  canEditCopy(): boolean {
    return (
      !this.integrationsLocked() &&
      canEditCasterCopy(this.msel, this.loggedInUserId(), this.hasEditMsels())
    );
  }

  directoryLabel(directory: CasterDirectory): string {
    return `${directory.projectName} / ${directory.name}`;
  }

  linkedDirectory(): CasterDirectory | undefined {
    return this.directoryList.find((d) => d.id === this.msel.casterDirectoryId);
  }

  // On its project page, Caster expands a directory from ?directory=; a Caster without it opens the project
  linkedDirectoryUrl(): string {
    const directory = this.linkedDirectory();
    if (!directory) {
      return '';
    }
    const casterUrl =
      (this.settingsService.settings as { CasterUrl?: string }).CasterUrl || '';
    const baseUrl =
      casterUrl && !casterUrl.endsWith('/') ? `${casterUrl}/` : casterUrl;
    return `${baseUrl}projects/${directory.projectId}?directory=${directory.id}`;
  }

  copyPath(): string {
    return (this.copy?.directories || []).map((d) => d.name).join(' / ');
  }

  // the API leaves out file contents for contributors who may not change the copy
  contentsIncluded(export_: MselCasterExport | null = this.copy): boolean {
    return !!export_?.contentsIncluded;
  }

  // the copy's files, from the project's root down: those shared from above, then the exported directory's own
  copyFiles(export_: MselCasterExport | null = this.copy): CasterCopyFile[] {
    if (!export_) {
      return [];
    }
    const directories = [...(export_.directories || [])].sort(
      (a, b) => Number(a.level) - Number(b.level),
    );
    const exported = directories[directories.length - 1];
    const above: CasterCopyFile[] = directories.slice(0, -1).flatMap((d, i) =>
      (d.files || []).map((f) => ({
        path: [...directories.slice(0, i + 1).map((x) => x.name), f.name].join(
          '/',
        ),
        note: 'shared from above',
        content: f.content ?? '',
      })),
    );
    const own: CasterCopyFile[] = (export_.entries || []).map((e) => ({
      path: `${exported?.name ?? ''}/${e.path}`,
      note: e.workspace ? `workspace ${e.workspace}` : '',
      content: e.content ?? '',
    }));
    return [...above, ...own];
  }

  // the linked directory when Caster does not list it (deleted, or not visible to this user), so it can be cleared
  unlistedDirectoryId(): string | null {
    const id = this.msel.casterDirectoryId;
    return id && !this.directoryList.some((d) => d.id === id) ? id : null;
  }

  // what a push does with the MSEL's Caster settings as they are now
  pushPlan(): string {
    if (this.msel.casterDirectoryId && this.source === 'store') {
      return 'The MSEL still links its Caster directory, so the push deploys it until a copy is stored here.';
    }
    if (this.msel.casterDirectoryId) {
      return 'The push creates a workspace in the linked directory.';
    }
    if (this.source === 'link') {
      return 'Link a Caster directory for the push to deploy, or store a copy of one in Blueprint.';
    }
    if (this.copy) {
      return "A push or a launch deploys only a linked directory, so create the Caster directory from this copy before pushing or launching. That needs Caster's Create Projects permission.";
    }
    return 'Store a copy of a Caster directory, or upload a MSEL file that carries one, before pushing.';
  }

  saveChanges() {
    // The API deletes the copy of a directory when the MSEL links another one. A copy that could not be read may
    // exist, so it is asked about too.
    const linksAnother =
      !!this.casterDirectoryId &&
      this.casterDirectoryId !== this.msel.casterDirectoryId;
    const replacesCopy = linksAnother && (!!this.copy || this.copyError);
    if (!replacesCopy) {
      this.doSave(false);
      return;
    }
    this.dialogService
      .confirm({
        title: 'Link Another Directory',
        message: this.copy
          ? `Linking another directory deletes the stored copy of "${this.copyPath()}" from ${this.copy.projectName}. Link it?`
          : 'The stored copy of a Caster directory could not be read. Linking another directory deletes any stored copy. Link it?',
        confirmText: 'Link',
        cancelText: 'Cancel',
      })
      .afterClosed()
      .subscribe((confirmed) => confirmed && this.doSave(true));
  }

  private doSave(replacesCopy: boolean) {
    const update: Msel = {
      ...(this.mselQuery.getActive() as MselPlus),
      casterDirectoryId: this.casterDirectoryId || null,
    };
    const mselId = this.msel.id;
    this.busy = true;
    this.mselDataService.updateMsel(update).subscribe({
      next: () => {
        this.busy = false;
        // the answer for a MSEL the user has since left is not this one's
        if (this.msel.id !== mselId) {
          return;
        }
        this.isChanged = false;
        // the API deleted the copy of the old directory
        if (replacesCopy) {
          this.copyKnown(null);
        }
      },
      // the choice stays up to be retried
      error: (err) => {
        this.busy = false;
        this.errorService.handleError(err);
      },
    });
  }

  // the choice differs from the link: a directory other than the linked one, or None while one is linked
  canLink(): boolean {
    return (
      !this.busy &&
      (this.copyLoaded || this.copyError) &&
      (this.casterDirectoryId ?? null) !== (this.msel.casterDirectoryId ?? null)
    );
  }

  // None is chosen while a directory is linked, so the button clears the link
  unlinking(): boolean {
    return !this.casterDirectoryId && !!this.msel.casterDirectoryId;
  }

  private unlink() {
    const update: Msel = {
      ...(this.mselQuery.getActive() as MselPlus),
      casterDirectoryId: null,
    };
    this.busy = true;
    this.mselDataService.updateMsel(update).subscribe({
      next: () => (this.busy = false),
      error: (err) => {
        this.busy = false;
        this.source = 'link';
        const group = this.sourceGroup();
        if (group) {
          group.value = 'link';
        }
        this.errorService.handleError(err);
      },
    });
  }

  cancelChanges() {
    this.isChanged = false;
    this.casterDirectoryId = this.msel.casterDirectoryId ?? null;
  }

  hasPendingChanges(): boolean {
    return this.isChanged;
  }

  onSourceChange(source: CasterTopologySource) {
    this.sourceChosen = true;
    if (source === 'store') {
      // storing in Blueprint ends the link at once, and a directory chosen and not linked is dropped; a copy the
      // linked directory left (a MSEL file download stores one) stays, and is the stored copy
      this.cancelChanges();
      // Start From offers the directory that was linked, to copy it in
      const linkedId = this.msel.casterDirectoryId;
      this.startFrom = this.directoryList.some((d) => d.id === linkedId)
        ? linkedId
        : '';
      this.source = 'store';
      if (this.msel.casterDirectoryId) {
        this.unlink();
      }
      return;
    }
    // a copy that could not be read may exist, so it is asked about too
    if (!this.copy && !this.copyError) {
      this.source = 'link';
      return;
    }
    // linking a directory replaces the copy stored here, which is deleted; the directory list shows behind the dialog,
    // since the directory is chosen after it closes
    this.source = 'link';
    this.dialogService
      .confirm({
        title: 'Link to Caster',
        message: this.copy
          ? `Linking a Caster directory deletes the stored copy of "${this.copyPath()}" from ${this.copy.projectName}. Delete it?`
          : 'The stored copy of a Caster directory could not be read. Linking a Caster directory deletes any stored copy. Delete it?',
        confirmText: 'Delete',
        cancelText: 'Cancel',
      })
      .afterClosed()
      .subscribe((confirmed) => {
        if (!confirmed) {
          this.keepStoreSource();
          return;
        }
        const mselId = this.msel.id;
        this.busy = true;
        this.mselCasterExportService.deleteMselCasterExport(mselId).subscribe({
          next: () => {
            this.busy = false;
            if (this.msel.id === mselId) {
              this.copyKnown(null);
            }
          },
          error: (err) => {
            this.busy = false;
            this.keepStoreSource();
            this.errorService.handleError(err);
          },
        });
      });
  }

  // back to the stored copy; the radio group is set as well, since it moved to the link itself when it was clicked
  private keepStoreSource() {
    this.source = 'store';
    const group = this.sourceGroup();
    if (group) {
      group.value = 'store';
    }
  }

  create() {
    if (this.startFrom && !this.copy) {
      this.doCapture(this.startFrom);
    }
  }

  // Creates a new Caster project from the copy, as this user, whom Caster must let create projects, and links the MSEL to
  // its directory, which pushes and launches then deploy. The copy stays, as a linked directory's download copy.
  createDirectory() {
    if (!this.copy || this.msel.casterDirectoryId) {
      return;
    }
    const mselId = this.msel.id;
    this.dialogService
      .confirm({
        title: 'Create Caster Directory',
        message: `Create the project "${this.copy.projectName}" with the directory "${this.copyPath()}" in Caster, as you, and link the MSEL to it? You need Caster's Create Projects permission. Later changes to the topology are made in Caster.`,
        confirmText: 'Create',
        cancelText: 'Cancel',
      })
      .afterClosed()
      .subscribe((confirmed) => {
        if (!confirmed || this.msel.id !== mselId) {
          return;
        }
        this.busy = true;
        this.mselCasterExportService.importMselCasterExport(mselId).subscribe({
          next: (result) => {
            this.busy = false;
            // the new directory is not in the list loaded before it existed
            this.loadDirectories();
            if (this.msel.id !== mselId) {
              return;
            }
            // the MSEL now links the directory, which moves the tab to the link and reads its files
            if (result.msel) {
              this.mselDataService.setAsDates(result.msel);
              this.mselDataService.updateStore(result.msel);
            }
            // what the import changed to fit Caster, and any file Caster held back
            const notes = [...(result.warnings ?? [])];
            if (result.lockedFiles?.length) {
              notes.push(
                `Caster did not import these locked files: ${result.lockedFiles.join(', ')}.`,
              );
            }
            if (notes.length) {
              // the dialog shows its message as one paragraph, so the notes are sentences joined by spaces
              this.showMessage('Created With Changes', notes.join(' '));
            }
          },
          error: (err) => {
            this.busy = false;
            this.errorService.handleError(err);
          },
        });
      });
  }

  // the API copies the directory and unlinks the MSEL's, so the copy is the MSEL's own
  private doCapture(directoryId: string) {
    const mselId = this.msel.id;
    this.busy = true;
    this.mselCasterExportService
      .captureMselCasterExport(mselId, directoryId)
      .subscribe({
        next: (copy) => {
          this.busy = false;
          if (this.msel.id !== mselId) {
            return;
          }
          this.startFrom = '';
          this.copyKnown(copy);
          // the MSEL, which no longer links a directory
          this.mselDataService.loadById(mselId);
          if (copy.warnings?.length) {
            this.showMessage(
              'Copy Stored With Warnings',
              copy.warnings.join('\n'),
            );
          }
        },
        error: (err) => {
          this.busy = false;
          this.errorService.handleError(err);
        },
      });
  }

  // a store, delete, import or relink that succeeded says whether there is a copy, whatever the first read did
  private copyKnown(copy: MselCasterExport | null) {
    this.copyRead?.unsubscribe();
    this.copy = copy;
    this.copyLoaded = true;
    this.copyError = false;
  }

  private copyTaken(): string {
    const date = this.copy?.dateExported
      ? new Date(this.copy.dateExported).toLocaleString()
      : '';
    return date ? `on ${date}` : 'earlier';
  }

  private showMessage(title: string, message: string) {
    this.dialogService.confirm({
      title,
      message,
      confirmText: '',
      cancelText: 'OK',
    });
  }

  ngOnDestroy() {
    this.unsubscribe$.next(null);
    this.unsubscribe$.complete();
  }
}
