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
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import {
  MatExpansionPanel,
  MatExpansionPanelHeader,
} from '@angular/material/expansion';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatHint, MatLabel } from '@angular/material/input';
import { MatRadioButton, MatRadioGroup } from '@angular/material/radio';
import { MatOption, MatSelect } from '@angular/material/select';
import { MatTooltip } from '@angular/material/tooltip';
import { MatTableModule } from '@angular/material/table';
import { MatCheckbox } from '@angular/material/checkbox';
import { Observable, Subject, Subscription } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { ComnSettingsService } from '@cmusei/crucible-common';
import {
  Msel,
  MselPlayerViewService,
  PlayerService,
  PlayerViewTemplate,
  PlayerViewTemplateContents,
  PlayerViewTemplateFile,
  PlayerFileService,
  SystemPermission,
} from 'src/app/generated/blueprint.api';
import { MselDataService, MselPlus } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { PlayerApplicationDataService } from 'src/app/data/player-application/player-application-data.service';
import { PlayerApplicationQuery } from 'src/app/data/player-application/player-application.query';
import { PlayerApplicationTeamDataService } from 'src/app/data/team/player-application-team-data.service';
import { TeamDataService } from 'src/app/data/team/team-data.service';
import { TeamQuery } from 'src/app/data/team/team.query';
import { UserQuery } from 'src/app/data/user/user.query';
import { ErrorService } from 'src/app/services/error/error.service';
import {
  canStorePlayerView,
  canUpdateMsel,
  integrationsLocked,
} from 'src/app/utilities/msel-permissions';
import { playerAppIconUrl } from 'src/app/utilities/player-app-icon';
import { PlayerApplicationListComponent } from '../player-application-list/player-application-list.component';
import { PlayerFileListComponent } from '../player-file-list/player-file-list.component';
import {
  PlayerUnlinkChoice,
  PlayerUnlinkData,
  PlayerUnlinkDialogComponent,
} from '../player-unlink-dialog/player-unlink-dialog.component';

export type PlayerViewSource = 'link' | 'store';

/**
 * The Player tab of a MSEL that uses Player, which links a Player view template or stores a view in Blueprint, as the
 * Scoring Model tab links a CITE scoring model or stores one. Linked, the push clones the template, whose
 * applications and files are shown read from Player. Stored, the MSEL's own Player applications and files are edited
 * here, started from a template or not, and the push creates the view from them. Going back to a link deletes them.
 */
export interface TemplateTeamOrder {
  name: string;
  applications: string[];
}

// the template's teams by name, each with the names of its applications in their display order
function teamOrderOf(
  contents: PlayerViewTemplateContents | null,
): TemplateTeamOrder[] {
  const teams = new Map<string, TemplateTeamOrder & { order: number[] }>();
  for (const team of contents?.teams || []) {
    teams.set(team.id, {
      name: team.name ?? team.id,
      applications: [],
      order: [],
    });
  }
  for (const application of contents?.applications || []) {
    for (const placement of application.teams || []) {
      const team = teams.get(placement.teamId);
      if (team) {
        team.applications.push(application.name ?? '');
        team.order.push(Number(placement.displayOrder));
      }
    }
  }
  return [...teams.values()]
    .map(({ name, applications, order }) => ({
      name,
      applications: applications
        .map((a, i) => ({ a, o: order[i] }))
        .sort((x, y) => x.o - y.o)
        .map((x) => x.a),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

@Component({
  selector: 'app-msel-player-tab',
  templateUrl: './msel-player-tab.component.html',
  styleUrls: ['./msel-player-tab.component.scss'],
  imports: [
    DatePipe,
    FormsModule,
    MatButton,
    MatExpansionPanel,
    MatExpansionPanelHeader,
    MatFormField,
    MatHint,
    MatIcon,
    MatLabel,
    MatOption,
    MatRadioButton,
    MatRadioGroup,
    MatSelect,
    MatTooltip,
    MatTableModule,
    MatCheckbox,
    PlayerApplicationListComponent,
    PlayerFileListComponent,
  ],
})
export class MselPlayerTabComponent implements OnInit, OnDestroy {
  private mselQuery = inject(MselQuery);
  private mselDataService = inject(MselDataService);
  private mselPlayerViewService = inject(MselPlayerViewService);
  private playerService = inject(PlayerService);
  private playerApplicationDataService = inject(PlayerApplicationDataService);
  private playerApplicationTeamDataService = inject(
    PlayerApplicationTeamDataService,
  );
  private playerApplicationQuery = inject(PlayerApplicationQuery);
  private playerFileService = inject(PlayerFileService);
  private teamDataService = inject(TeamDataService);
  private teamQuery = inject(TeamQuery);
  private dialog = inject(MatDialog);
  private permissionDataService = inject(PermissionDataService);
  private userQuery = inject(UserQuery);
  private settingsService = inject(ComnSettingsService);
  private errorService = inject(ErrorService);

  readonly loggedInUserId = input<string>(undefined);
  readonly sourceGroup = viewChild(MatRadioGroup);
  readonly fileList = viewChild(PlayerFileListComponent);

  msel = new MselPlus();
  // the template chosen and not yet saved
  templateId: string | null = null;
  isChanged = false;
  templateList: PlayerViewTemplate[] = [];
  templateError = '';
  // what the saved template holds, read from Player
  contents: PlayerViewTemplateContents | null = null;
  // each of the template's teams with its applications in display order, as the Team Application Order panel shows them
  templateTeamOrder: TemplateTeamOrder[] = [];
  readonly templateAppColumns = [
    'name',
    'url',
    'icon',
    'embeddable',
    'loadInBackground',
  ];
  readonly templateTeamColumns = ['team', 'applications'];
  readonly templateFileColumns = ['name', 'teams'];
  contentsLoaded = false;
  contentsError = '';
  private contentsRead?: Subscription;
  busy = false;
  source: PlayerViewSource = 'link';
  // the planner chose the source, so what loads later does not choose it for them
  private sourceChosen = false;
  // the view template to store in the MSEL
  startFrom = '';
  private applicationCount = 0;
  private fileCount = 0;
  private fileCountRead?: Subscription;
  private unsubscribe$ = new Subject();

  constructor() {
    (this.mselQuery.selectActive() as Observable<MselPlus>)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((msel) => {
        if (!msel) {
          return;
        }
        const isNewMsel = this.msel.id !== msel.id;
        // a save, a store or an import can change the template, and a pending choice is kept only on the same MSEL
        const templateChanged =
          this.msel.playerViewTemplateId !== msel.playerViewTemplateId;
        Object.assign(this.msel, msel);
        if (isNewMsel || !this.isChanged || templateChanged) {
          this.templateId = msel.playerViewTemplateId ?? null;
          this.isChanged = false;
        }
        if (isNewMsel) {
          this.applicationCount = 0;
          this.fileCount = 0;
          this.storedViewOpen = true;
          this.playerApplicationDataService.loadByMsel(msel.id);
        }
        if (isNewMsel || templateChanged) {
          this.loadContents();
          this.sourceChosen = false;
          this.chooseSource();
          this.loadFileCount();
        }
      });
    // the MSEL's own applications, which make it one that stores its view
    this.playerApplicationQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((applications) => {
        this.applicationCount = applications.filter(
          (a) => !a.isTemplate && a.mselId === this.msel.id,
        ).length;
        this.storedViewOpen ||= this.applicationCount > 0;
        this.chooseSource();
      });
  }

  // the stored view's panels are open. They are, as a MSEL opens; switching from a link closes them until a view is
  // stored or created empty with None, as the Caster and Scoring Model tabs show nothing until there is something
  storedViewOpen = true;

  get showStoredView(): boolean {
    return this.hasStored || this.storedViewOpen;
  }

  // whether the MSEL has a view of its own: one stored from a template, or applications or files added here
  get hasStored(): boolean {
    return (
      !!this.msel.playerViewStoredFromName ||
      this.applicationCount > 0 ||
      this.fileCount > 0
    );
  }

  // a linked template is the link; everything else, a new MSEL included, is stored in Blueprint
  private chooseSource() {
    if (this.sourceChosen || !this.msel.id) {
      return;
    }
    this.source = this.msel.playerViewTemplateId ? 'link' : 'store';
  }

  private loadFileCount() {
    const mselId = this.msel.id;
    this.fileCountRead?.unsubscribe();
    this.fileCountRead = this.playerFileService
      .getMselPlayerFiles(mselId)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe({
        next: (files) => {
          if (this.msel.id === mselId) {
            this.fileCount = (files || []).length;
            this.storedViewOpen ||= this.fileCount > 0;
            this.chooseSource();
          }
        },
        error: (error) =>
          console.error("Failed to count the MSEL's Player files:", error),
      });
  }

  ngOnInit() {
    this.permissionDataService
      .load()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe();
    this.loadTemplates();
  }

  // the view templates this user can see in Player, which Player answers with the user's own permissions
  private loadTemplates() {
    this.playerService
      .getPlayerViewTemplates()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe({
        next: (templates) => {
          this.templateList = templates || [];
          this.templateError = '';
        },
        error: (error) => {
          console.error('Failed to load Player view templates:', error);
          this.templateList = [];
          this.templateError =
            'Player view templates could not be loaded. You need access to Player to choose one.';
        },
      });
  }

  private loadContents() {
    const mselId = this.msel.id;
    this.contentsRead?.unsubscribe();
    this.contents = null;
    this.templateTeamOrder = [];
    this.contentsLoaded = false;
    this.contentsError = '';
    if (!this.msel.playerViewTemplateId) {
      return;
    }
    this.contentsRead = this.mselPlayerViewService
      .getMselPlayerViewTemplate(mselId)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe({
        next: (contents) => {
          // the answer for a MSEL the user has since left is not this one's
          if (this.msel.id !== mselId) {
            return;
          }
          this.contents = contents || null;
          this.templateTeamOrder = teamOrderOf(this.contents);
          this.contentsLoaded = true;
        },
        error: (error) => {
          console.error(
            "Failed to load the MSEL's Player view template:",
            error,
          );
          if (this.msel.id === mselId) {
            this.contentsError =
              error?.error?.title ||
              "The view template's contents could not be read from Player.";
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

  // the template is one of the MSEL's settings, saved as they are
  canEditTemplate(): boolean {
    return (
      !this.integrationsLocked() &&
      canUpdateMsel(this.msel, this.loggedInUserId(), this.hasEditMsels())
    );
  }

  canStore(): boolean {
    return (
      !this.integrationsLocked() &&
      canStorePlayerView(this.msel, this.loggedInUserId(), this.hasEditMsels())
    );
  }

  linkedTemplate(): PlayerViewTemplate | undefined {
    return this.templateList.find(
      (t) => t.id === this.msel.playerViewTemplateId,
    );
  }

  linkedTemplateName(): string {
    return (
      this.linkedTemplate()?.name ||
      this.msel.playerViewTemplateName ||
      this.msel.playerViewTemplateId ||
      ''
    );
  }

  // the linked template when Player does not list it (deleted, unmarked, or not visible to this user), so it can be cleared
  unlistedTemplateId(): string | null {
    const id = this.msel.playerViewTemplateId;
    return id && !this.templateList.some((t) => t.id === id) ? id : null;
  }

  linkedTemplateUrl(): string {
    const id = this.msel.playerViewTemplateId;
    if (!id) {
      return '';
    }
    const playerUrl = this.settingsService.settings.PlayerUrl || '';
    const baseUrl =
      playerUrl && !playerUrl.endsWith('/') ? `${playerUrl}/` : playerUrl;
    return `${baseUrl}view/${id}`;
  }

  // what a push does with the MSEL's Player settings as they are now
  pushPlan(): string {
    if (this.msel.playerViewTemplateId && this.source === 'store') {
      return `The MSEL still links the view template ${this.linkedTemplateName()}, so the push clones it until a view is stored here.`;
    }
    if (this.msel.playerViewTemplateId) {
      return "The push clones the view template, as the MSEL's Player view, and adds the MSEL's team members to the cloned teams of the same names. A MSEL team the template lacks is added to the clone. The applications and files below are the template's.";
    }
    if (this.source === 'link') {
      return 'Link a view template for the push to clone, or store a view in Blueprint.';
    }
    return this.showStoredView
      ? "The push creates a Player view from the MSEL's teams and the applications and files below."
      : "The push creates a Player view from the MSEL's teams.";
  }

  storedByName(): string {
    const id = this.msel.playerViewStoredBy;
    if (!id) {
      return '';
    }
    return this.userQuery.getEntity(id)?.name || id;
  }

  getIconUrl(icon: string): string {
    return playerAppIconUrl(icon, this.settingsService.settings);
  }

  fileTeams(file: PlayerViewTemplateFile): string {
    return (file.teamIds || [])
      .map(
        (id) =>
          this.contents?.teams?.find((t) => t.id === id)?.name ??
          (id as string),
      )
      .sort((a, b) => a.localeCompare(b))
      .join(', ');
  }

  // the choice differs from the link: a template other than the linked one, or None while one is linked
  canLink(): boolean {
    return (
      !this.busy &&
      (this.templateId ?? null) !== (this.msel.playerViewTemplateId ?? null)
    );
  }

  // None is chosen while a template is linked, so the button clears the link
  unlinking(): boolean {
    return !this.templateId && !!this.msel.playerViewTemplateId;
  }

  saveChanges() {
    const update: Msel = {
      ...(this.mselQuery.getActive() as MselPlus),
      playerViewTemplateId: this.templateId || null,
    };
    const mselId = this.msel.id;
    this.busy = true;
    this.mselDataService.updateMsel(update).subscribe({
      next: () => {
        this.busy = false;
        if (this.msel.id === mselId) {
          this.isChanged = false;
        }
      },
      // the choice stays up to be retried
      error: (err) => {
        this.busy = false;
        this.errorService.handleError(err);
      },
    });
  }

  private unlink() {
    const update: Msel = {
      ...(this.mselQuery.getActive() as MselPlus),
      playerViewTemplateId: null,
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
    this.templateId = this.msel.playerViewTemplateId ?? null;
  }

  hasPendingChanges(): boolean {
    return this.isChanged;
  }

  onSourceChange(source: PlayerViewSource) {
    this.sourceChosen = true;
    if (source === 'store') {
      // storing in Blueprint ends the link at once, and a template chosen and not linked is dropped; Start From
      // offers the template that was linked, to copy it in
      this.cancelChanges();
      this.storedViewOpen = false;
      const linkedId = this.msel.playerViewTemplateId;
      this.startFrom = this.templateList.some((t) => t.id === linkedId)
        ? linkedId
        : '';
      this.source = 'store';
      if (this.msel.playerViewTemplateId) {
        this.unlink();
      }
      return;
    }
    if (!this.hasStored) {
      this.source = 'link';
      return;
    }
    // linking a template replaces the view stored here: the planner chooses what of it to delete, with the template
    // list already showing behind the dialog, since the template is chosen after it closes
    this.source = 'link';
    const data: PlayerUnlinkData = {
      applicationCount: this.applicationCount,
      fileCount: this.fileCount,
      teamCount: this.teamQuery
        .getAll()
        .filter((t) => t.mselId === this.msel.id).length,
      canDeleteTeams: this.canEditTemplate(),
    };
    this.dialog
      .open(PlayerUnlinkDialogComponent, {
        data,
        width: '520px',
        maxWidth: '90vw',
      })
      .afterClosed()
      .subscribe((choice: PlayerUnlinkChoice | undefined) => {
        if (!choice) {
          this.keepStoreSource();
          return;
        }
        if (choice.applications || choice.files || choice.teams) {
          this.deleteStored(choice);
        }
      });
  }

  private deleteStored(choice: PlayerUnlinkChoice) {
    const mselId = this.msel.id;
    this.busy = true;
    this.mselPlayerViewService
      .deleteMselPlayerViewStore(
        mselId,
        choice.applications,
        choice.files,
        choice.teams,
      )
      .subscribe({
        next: (msel) => {
          this.busy = false;
          if (choice.files) {
            this.fileCount = 0;
          }
          this.took(msel, mselId);
          if (choice.teams) {
            this.teamDataService.loadByMsel(mselId);
          }
        },
        error: (err) => {
          this.busy = false;
          this.keepStoreSource();
          this.errorService.handleError(err);
        },
      });
  }

  // back to the stored view; the radio group is set as well, since it moved to the link itself when it was clicked
  private keepStoreSource() {
    this.source = 'store';
    const group = this.sourceGroup();
    if (group) {
      group.value = 'store';
    }
  }

  // a view is stored only into an empty MSEL; to start over, the planner links, deleting what is stored, and stores again
  // None opens an empty view to fill in by hand; a template is copied in
  create() {
    if (this.hasStored) {
      return;
    }
    if (!this.startFrom) {
      this.storedViewOpen = true;
      return;
    }
    this.doStore(this.startFrom);
  }

  private doStore(templateId: string) {
    const mselId = this.msel.id;
    this.busy = true;
    this.mselPlayerViewService
      .storeMselPlayerViewTemplate(mselId, templateId)
      .subscribe({
        next: (msel) => {
          this.busy = false;
          this.startFrom = '';
          this.storedViewOpen = true;
          this.took(msel, mselId);
          // the teams it added, as the page shows them
          this.teamDataService.loadByMsel(mselId);
          this.loadFileCount();
          this.fileList()?.load();
        },
        error: (err) => {
          this.busy = false;
          this.errorService.handleError(err);
        },
      });
  }

  // the MSEL a store or a delete answered with, and the applications it replaced, as the page shows them
  private took(msel: Msel, mselId: string) {
    if (msel) {
      this.mselDataService.setAsDates(msel);
      this.mselDataService.updateStore(msel);
    }
    this.playerApplicationDataService.loadByMsel(mselId);
    this.playerApplicationTeamDataService.getPlayerApplicationTeamsFromApi(
      mselId,
    );
  }

  ngOnDestroy() {
    this.unsubscribe$.next(null);
    this.unsubscribe$.complete();
  }
}
