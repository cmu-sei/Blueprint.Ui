// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.

import { Component, inject } from '@angular/core';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButton } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogActions,
  MatDialogContent,
  MatDialogRef,
  MatDialogTitle,
} from '@angular/material/dialog';
import {
  MatError,
  MatFormField,
  MatInput,
  MatLabel,
  MatSuffix,
} from '@angular/material/input';

export interface PlayerFileRenameData {
  name: string;
}

/** The parts of a file name a rename keeps apart: the name itself, and the extension it keeps. */
export function splitFileName(name: string): {
  base: string;
  extension: string;
} {
  const dot = (name || '').lastIndexOf('.');
  return dot > 0
    ? { base: name.slice(0, dot), extension: name.slice(dot) }
    : { base: name || '', extension: '' };
}

/**
 * Renames a MSEL's Player file. The extension is kept, as Player's own rename keeps it, so the file stays a type
 * Player accepts. Closes with the new name, or with nothing when cancelled.
 */
@Component({
  selector: 'app-player-file-rename-dialog',
  templateUrl: './player-file-rename-dialog.component.html',
  // the field fills the dialog, which the caller sizes
  styles: ['.name-field { width: 100%; }'],
  imports: [
    ReactiveFormsModule,
    MatButton,
    MatDialogActions,
    MatDialogContent,
    MatDialogTitle,
    MatError,
    MatFormField,
    MatInput,
    MatLabel,
    MatSuffix,
  ],
})
export class PlayerFileRenameDialogComponent {
  private dialogRef = inject(MatDialogRef<PlayerFileRenameDialogComponent>);
  private data = inject<PlayerFileRenameData>(MAT_DIALOG_DATA);

  readonly extension = splitFileName(this.data.name).extension;
  readonly form = new FormGroup({
    base: new FormControl(splitFileName(this.data.name).base, {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/\S/)],
    }),
  });

  save() {
    if (!this.form.valid) {
      return;
    }
    this.dialogRef.close(this.form.controls.base.value.trim() + this.extension);
  }

  cancel() {
    this.dialogRef.close();
  }
}
