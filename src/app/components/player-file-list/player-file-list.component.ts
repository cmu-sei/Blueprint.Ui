// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.

import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatLabel } from '@angular/material/input';
import { MatOption, MatSelect } from '@angular/material/select';
import { MatTooltip } from '@angular/material/tooltip';
import { Observable, Subject, Subscription } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { CrucibleDialogService } from '@cmusei/crucible-common';
import {
  PlayerApplicationService,
  PlayerFile,
  PlayerFileService,
  SystemPermission,
  Team,
} from 'src/app/generated/blueprint.api';
import { MselPlus } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { PlayerApplicationDataService } from 'src/app/data/player-application/player-application-data.service';
import { PlayerApplicationTeamDataService } from 'src/app/data/team/player-application-team-data.service';
import { TeamQuery } from 'src/app/data/team/team.query';
import { ErrorService } from 'src/app/services/error/error.service';
import {
  canUpdateMsel,
  integrationsLocked,
} from 'src/app/utilities/msel-permissions';
import { PlayerFileRenameDialogComponent } from '../player-file-rename-dialog/player-file-rename-dialog.component';
import { v4 as uuidv4 } from 'uuid';

// Player's default FileUpload:allowedExtensions, which the API holds uploads to
export const PLAYER_FILE_EXTENSIONS = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.doc',
  '.docx',
  '.gif',
  '.txt',
  '.svg',
];

/**
 * The files a MSEL gives the teams of its Player view, as Player's own view administration offers them: upload to
 * chosen teams, change a file's teams, rename, download and delete, and create a Player application that shows the
 * file. A push of a MSEL with no view template uploads them to the view it creates. Changes are refused while the
 * integrations are deployed.
 */
@Component({
  selector: 'app-player-file-list',
  templateUrl: './player-file-list.component.html',
  styleUrls: ['./player-file-list.component.scss'],
  imports: [
    FormsModule,
    MatButton,
    MatCheckbox,
    MatFormField,
    MatIcon,
    MatIconButton,
    MatLabel,
    MatOption,
    MatSelect,
    MatTooltip,
  ],
})
export class PlayerFileListComponent implements OnInit, OnDestroy {
  private mselQuery = inject(MselQuery);
  private teamQuery = inject(TeamQuery);
  private playerFileService = inject(PlayerFileService);
  private playerApplicationService = inject(PlayerApplicationService);
  private playerApplicationDataService = inject(PlayerApplicationDataService);
  private playerApplicationTeamDataService = inject(
    PlayerApplicationTeamDataService,
  );
  private permissionDataService = inject(PermissionDataService);
  private dialog = inject(MatDialog);
  private dialogService = inject(CrucibleDialogService);
  private errorService = inject(ErrorService);

  readonly loggedInUserId = input<string>(undefined);
  readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');

  readonly accept = PLAYER_FILE_EXTENSIONS.join(',');
  msel = new MselPlus();
  teams: Team[] = [];
  files: PlayerFile[] = [];
  loaded = false;
  loadError = false;
  // the files chosen and not yet uploaded, and the teams they go to
  staged: File[] = [];
  uploadTeamIds: string[] = [];
  busy = false;
  private read?: Subscription;
  private storedDate: string | undefined;
  private unsubscribe$ = new Subject();

  constructor() {
    (this.mselQuery.selectActive() as Observable<MselPlus>)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((msel) => {
        if (!msel) {
          return;
        }
        const isNewMsel = this.msel.id !== msel.id;
        // a store in Blueprint replaces the files, and tells the page only that the MSEL changed
        const stored = String(msel.playerViewStoredDate ?? '');
        const restored = !isNewMsel && stored !== this.storedDate;
        this.storedDate = stored;
        Object.assign(this.msel, msel);
        if (isNewMsel) {
          this.staged = [];
          this.uploadTeamIds = [];
        }
        if (isNewMsel || restored) {
          this.load();
        }
      });
    this.teamQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((teams) => {
        this.teams = [...teams].sort((a, b) =>
          (a.shortName || a.name || '').localeCompare(
            b.shortName || b.name || '',
          ),
        );
      });
  }

  ngOnInit() {
    this.permissionDataService
      .load()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe();
  }

  load() {
    const mselId = this.msel.id;
    this.read?.unsubscribe();
    this.loadError = false;
    this.read = this.playerFileService
      .getMselPlayerFiles(mselId)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe({
        next: (files) => {
          if (this.msel.id !== mselId) {
            return;
          }
          this.files = files || [];
          this.loaded = true;
        },
        error: (error) => {
          console.error("Failed to load the MSEL's Player files:", error);
          if (this.msel.id === mselId) {
            this.loadError = true;
          }
        },
      });
  }

  // the API's rule for a MSEL's Player files, as for its Player applications: EditMsels or the MSEL's owner,
  // and not while the integrations are deployed
  canEdit(): boolean {
    return (
      !integrationsLocked(this.msel) &&
      canUpdateMsel(
        this.msel,
        this.loggedInUserId(),
        this.permissionDataService.hasPermission(SystemPermission.EditMsels),
      )
    );
  }

  mselTeams(): Team[] {
    return this.teams.filter((t) => t.mselId === this.msel.id);
  }

  teamName(teamId: string): string {
    const team = this.teams.find((t) => t.id === teamId);
    return team ? team.shortName || team.name : teamId;
  }

  teamNames(file: PlayerFile): string {
    return (file.teamIds || [])
      .map((id) => this.teamName(id))
      .sort((a, b) => a.localeCompare(b))
      .join(', ');
  }

  sizeLabel(size: number): string {
    if (size < 1024) {
      return `${size} B`;
    }
    if (size < 1024 * 1024) {
      return `${(size / 1024).toFixed(1)} KB`;
    }
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }

  chooseFiles() {
    this.fileInput().nativeElement.click();
  }

  selectFiles(e: Event) {
    const element = e.target as HTMLInputElement;
    const chosen = Array.from(element.files || []);
    // a file chosen twice is staged once
    for (const file of chosen) {
      if (!this.staged.some((s) => s.name === file.name)) {
        this.staged.push(file);
      }
    }
    element.value = '';
  }

  unstage(file: File) {
    this.staged = this.staged.filter((s) => s !== file);
  }

  allTeamsSelected(): boolean {
    const teams = this.mselTeams();
    return (
      teams.length > 0 && teams.every((t) => this.uploadTeamIds.includes(t.id))
    );
  }

  toggleAllTeams(checked: boolean) {
    this.uploadTeamIds = checked ? this.mselTeams().map((t) => t.id) : [];
  }

  upload() {
    const mselId = this.msel.id;
    this.busy = true;
    this.playerFileService
      .uploadMselPlayerFiles(mselId, this.staged, this.uploadTeamIds)
      .subscribe({
        next: (files) => {
          this.busy = false;
          if (this.msel.id !== mselId) {
            return;
          }
          this.files = files || [];
          this.staged = [];
        },
        // the files stay staged to be retried
        error: (err) => {
          this.busy = false;
          this.errorService.handleError(err);
        },
      });
  }

  // a file keeps at least one team, as Player requires; the select refuses to empty itself
  changeTeams(file: PlayerFile, teamIds: string[]) {
    if (!teamIds.length) {
      this.files = [...this.files];
      return;
    }
    this.save(file, file.name, teamIds);
  }

  rename(file: PlayerFile) {
    this.dialog
      .open(PlayerFileRenameDialogComponent, {
        width: '480px',
        maxWidth: '90vw',
        data: { name: file.name },
      })
      .afterClosed()
      .subscribe((name: string | undefined) => {
        if (name && name !== file.name) {
          this.save(file, name, file.teamIds || []);
        }
      });
  }

  private save(file: PlayerFile, name: string, teamIds: string[]) {
    this.busy = true;
    this.playerFileService
      .updatePlayerFile(file.id, { name, teamIds })
      .subscribe({
        next: (updated) => {
          this.busy = false;
          this.files = this.files.map((f) =>
            f.id === updated.id ? updated : f,
          );
        },
        error: (err) => {
          this.busy = false;
          // the select shows what is stored
          this.files = [...this.files];
          this.errorService.handleError(err);
        },
      });
  }

  download(file: PlayerFile) {
    this.playerFileService.downloadPlayerFile(file.id).subscribe({
      next: (data) => {
        const url = window.URL.createObjectURL(data);
        const link = document.createElement('a');
        link.href = url;
        link.download = file.name;
        link.click();
        window.URL.revokeObjectURL(url);
      },
      error: (err) => this.errorService.handleError(err),
    });
  }

  delete(file: PlayerFile) {
    this.dialogService
      .confirm({
        title: 'Delete File',
        message: `Delete ${file.name}? An application that shows it will show nothing once the MSEL is pushed.`,
        confirmText: 'Delete',
        cancelText: 'Cancel',
      })
      .afterClosed()
      .subscribe((confirmed) => {
        if (!confirmed) {
          return;
        }
        this.busy = true;
        this.playerFileService.deletePlayerFile(file.id).subscribe({
          next: () => {
            this.busy = false;
            this.files = this.files.filter((f) => f.id !== file.id);
          },
          error: (err) => {
            this.busy = false;
            this.errorService.handleError(err);
          },
        });
      });
  }

  /**
   * Adds a Player application that shows the file, on the file's teams, as Player's own Create Application does. The
   * url names the Blueprint file; the push names the file Player stores instead, and fills in {playerUrl}.
   */
  createApplication(file: PlayerFile) {
    const application = {
      id: uuidv4(),
      mselId: this.msel.id,
      isTemplate: false,
      name: file.name,
      url: `{playerUrl}/file?id=${file.id}&name=${encodeURIComponent(file.name)}`,
      icon: '/assets/img/SP_Icon_Intel.png',
      embeddable: true,
      loadInBackground: false,
    };
    this.busy = true;
    this.playerApplicationService
      .createPlayerApplication(application)
      .subscribe({
        next: (created) => {
          this.busy = false;
          this.playerApplicationDataService.updateStore(created);
          const links =
            this.playerApplicationTeamDataService.playerApplicationTeams.getValue();
          for (const teamId of file.teamIds || []) {
            const team = this.teams.find((t) => t.id === teamId);
            if (!team) {
              continue;
            }
            // last in the team's order
            const order = links
              .filter((l) => l.teamId === teamId)
              .reduce(
                (max, l) => Math.max(max, Number(l.displayOrder) || 0),
                0,
              );
            this.playerApplicationTeamDataService.addTeamToPlayerApplication(
              created.id,
              team,
              order + 1,
            );
          }
          this.dialogService.confirm({
            title: 'Application Created',
            message: `The Player application ${created.name} shows the file to its teams. Change it under Player Applications.`,
            confirmText: '',
            cancelText: 'OK',
          });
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
