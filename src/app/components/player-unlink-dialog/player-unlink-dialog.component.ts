// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.

import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import {
  MAT_DIALOG_DATA,
  MatDialogActions,
  MatDialogContent,
  MatDialogRef,
  MatDialogTitle,
} from '@angular/material/dialog';

export interface PlayerUnlinkData {
  applicationCount: number;
  fileCount: number;
  teamCount: number;
  // deleting a team takes the MSEL's owner or EditMsels, as the API requires
  canDeleteTeams: boolean;
}

/** What to delete of the view a MSEL stores, as it goes back to linking a Player view template. */
export interface PlayerUnlinkChoice {
  applications: boolean;
  files: boolean;
  teams: boolean;
}

/**
 * Asks what of the Player view stored in a MSEL to delete when it links a view template instead: its Player
 * applications and files, checked, and its teams, not checked. Closes with the choice, or with nothing when
 * cancelled.
 */
@Component({
  selector: 'app-player-unlink-dialog',
  templateUrl: './player-unlink-dialog.component.html',
  styleUrls: ['./player-unlink-dialog.component.scss'],
  imports: [
    ReactiveFormsModule,
    MatButton,
    MatCheckbox,
    MatDialogActions,
    MatDialogContent,
    MatDialogTitle,
  ],
})
export class PlayerUnlinkDialogComponent {
  private dialogRef = inject(MatDialogRef<PlayerUnlinkDialogComponent>);
  readonly data = inject<PlayerUnlinkData>(MAT_DIALOG_DATA);

  readonly form = new FormGroup({
    applications: new FormControl(true, { nonNullable: true }),
    files: new FormControl(true, { nonNullable: true }),
    teams: new FormControl(
      { value: false, disabled: !this.data.canDeleteTeams },
      { nonNullable: true },
    ),
  });
  private readonly choice = toSignal(this.form.valueChanges, {
    initialValue: this.form.value,
  });

  deletesAny(): boolean {
    const choice = this.choice();
    return !!(choice.applications || choice.files || choice.teams);
  }

  confirm() {
    const { applications, files, teams } = this.form.getRawValue();
    this.dialogRef.close({
      applications,
      files,
      teams: teams && this.data.canDeleteTeams,
    } satisfies PlayerUnlinkChoice);
  }

  cancel() {
    this.dialogRef.close();
  }
}
