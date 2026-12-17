// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.

import { Component, OnDestroy, OnInit, inject, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButton, MatIconButton } from '@angular/material/button';
import {
  MatExpansionPanel,
  MatExpansionPanelHeader,
} from '@angular/material/expansion';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatLabel } from '@angular/material/input';
import { MatOption, MatSelect } from '@angular/material/select';
import { MatTooltip } from '@angular/material/tooltip';
import { Observable, Subject, Subscription } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import {
  ComnSettingsService,
  CrucibleDialogService,
} from '@cmusei/crucible-common';
import {
  Msel,
  MselPlayerViewService,
  PlayerService,
  PlayerViewTemplate,
  PlayerViewTemplateApplication,
  PlayerViewTemplateContents,
  PlayerViewTemplateFile,
  SystemPermission,
} from 'src/app/generated/blueprint.api';
import { MselDataService, MselPlus } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { PlayerApplicationDataService } from 'src/app/data/player-application/player-application-data.service';
import { PlayerApplicationTeamDataService } from 'src/app/data/team/player-application-team-data.service';
import { TeamDataService } from 'src/app/data/team/team-data.service';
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

/**
 * The Player tab of a MSEL that uses Player: the Player view template a push clones, the stored record of a template
 * copied into the MSEL, and the MSEL's own Player applications and files, which a push sends when no template is
 * linked. While one is linked, the applications and files shown are the template's, read from Player, and cannot be
 * changed here.
 */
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
    MatIcon,
    MatIconButton,
    MatLabel,
    MatOption,
    MatSelect,
    MatTooltip,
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
  private teamDataService = inject(TeamDataService);
  private permissionDataService = inject(PermissionDataService);
  private userQuery = inject(UserQuery);
  private settingsService = inject(ComnSettingsService);
  private dialogService = inject(CrucibleDialogService);
  private errorService = inject(ErrorService);

  readonly loggedInUserId = input<string>(undefined);

  msel = new MselPlus();
  // the template chosen and not yet saved
  templateId: string | null = null;
  isChanged = false;
  templateList: PlayerViewTemplate[] = [];
  templateError = '';
  // what the saved template holds, read from Player
  contents: PlayerViewTemplateContents | null = null;
  contentsLoaded = false;
  contentsError = '';
  private contentsRead?: Subscription;
  busy = false;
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
        if (isNewMsel || templateChanged) {
          this.loadContents();
        }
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
    if (this.msel.playerViewTemplateId) {
      return "The push clones the view template, as the MSEL's Player view, and adds the MSEL's team members to the cloned teams of the same names. A MSEL team the template lacks is added to the clone. The applications and files below are the template's; the MSEL's own are kept, but not pushed, while a template is linked.";
    }
    return "No view template is linked, so the push creates a Player view from the MSEL's teams and the applications and files below.";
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

  applicationTeams(application: PlayerViewTemplateApplication): string {
    return (application.teams || [])
      .map((t) => `${t.teamName ?? t.teamId} (${t.displayOrder})`)
      .join(', ');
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

  cancelChanges() {
    this.isChanged = false;
    this.templateId = this.msel.playerViewTemplateId ?? null;
  }

  hasPendingChanges(): boolean {
    return this.isChanged;
  }

  store() {
    this.dialogService
      .confirm({
        title: 'Store in Blueprint',
        message: `Store the view template ${this.linkedTemplateName()} in the MSEL? Its applications and files replace the MSEL's own Player applications and files. Its teams' Player roles and members are added to the MSEL teams of the same names, and a team the MSEL lacks is added. The template is then set to None, so the push builds the view from what is stored.`,
        confirmText: 'Store',
        cancelText: 'Cancel',
      })
      .afterClosed()
      .subscribe((confirmed) => confirmed && this.doStore());
  }

  private doStore() {
    const mselId = this.msel.id;
    this.busy = true;
    this.mselPlayerViewService.storeMselPlayerViewTemplate(mselId).subscribe({
      next: (msel) => {
        this.busy = false;
        if (msel) {
          this.mselDataService.setAsDates(msel);
          this.mselDataService.updateStore(msel);
        }
        // the teams it added and the applications it replaced, as the page shows them
        this.teamDataService.loadByMsel(mselId);
        this.playerApplicationDataService.loadByMsel(mselId);
        this.playerApplicationTeamDataService.getPlayerApplicationTeamsFromApi(
          mselId,
        );
      },
      error: (err) => {
        this.busy = false;
        this.errorService.handleError(err);
      },
    });
  }

  ngOnDestroy() {
    this.unsubscribe$.next(null);
    this.unsubscribe$.complete();
  }
}
