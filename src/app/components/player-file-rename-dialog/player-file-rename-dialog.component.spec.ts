// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect } from 'vitest';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { dialogRefStub } from 'src/app/test-utils/dialog-refs';
import { renderComponent } from 'src/app/test-utils/render-component';
import {
  PlayerFileRenameDialogComponent,
  splitFileName,
} from './player-file-rename-dialog.component';

async function renderRename(name: string) {
  const ref = dialogRefStub<PlayerFileRenameDialogComponent, string>();
  const rendered = await renderComponent(PlayerFileRenameDialogComponent, {
    providers: [
      { provide: MAT_DIALOG_DATA, useValue: { name } },
      { provide: MatDialogRef, useValue: ref.dialogRef },
    ],
  });
  return { ...rendered, close: ref.close };
}

const nameField = () => screen.getByRole('textbox', { name: 'Name' });
const renameButton = () => screen.getByRole('button', { name: 'Rename' });

describe('splitFileName', () => {
  /**
   * Verifies: a name splits at its last dot, and a leading dot or no dot leaves no extension.
   * Interacts with: splitFileName.
   * Data: report.final.pdf, notes, .profile and an empty name.
   */
  it('splits a name from its extension at the last dot', () => {
    expect(splitFileName('report.final.pdf')).toEqual({
      base: 'report.final',
      extension: '.pdf',
    });
    expect(splitFileName('notes')).toEqual({ base: 'notes', extension: '' });
    expect(splitFileName('.profile')).toEqual({
      base: '.profile',
      extension: '',
    });
    expect(splitFileName('')).toEqual({ base: '', extension: '' });
  });
});

describe('PlayerFileRenameDialogComponent', () => {
  /**
   * Verifies: the dialog edits the name without its extension, which it shows apart and keeps, and closes with the trimmed name and the extension.
   * Interacts with: the Name field, the extension suffix, Rename, MatDialogRef.close (stub).
   * Data: briefing.pdf, renamed to "  briefing v2 ".
   */
  it('renames a file and keeps its extension', async () => {
    const { close } = await renderRename('briefing.pdf');
    const user = userEvent.setup();

    expect(nameField()).toHaveValue('briefing');
    expect(screen.getByText('.pdf')).toBeInTheDocument();
    expect(renameButton()).toBeDisabled();
    await user.clear(nameField());
    await user.type(nameField(), '  briefing v2 ');
    await user.click(renameButton());

    expect(close).toHaveBeenCalledExactlyOnceWith('briefing v2.pdf');
  });

  /**
   * Verifies: a blank name is refused with a message, and Rename stays disabled.
   * Interacts with: the Name field's validators, mat-error, Rename.
   * Data: briefing.pdf, its name replaced with spaces.
   */
  it('refuses a blank name', async () => {
    const { close } = await renderRename('briefing.pdf');
    const user = userEvent.setup();

    await user.clear(nameField());
    await user.type(nameField(), '   ');
    await user.tab();

    expect(screen.getByText('A file needs a name.')).toBeInTheDocument();
    expect(renameButton()).toBeDisabled();
    expect(close).not.toHaveBeenCalled();
  });

  /**
   * Verifies: Cancel closes the dialog with no name.
   * Interacts with: Cancel, MatDialogRef.close (stub).
   * Data: notes, a name with no extension.
   */
  it('closes with no name when cancelled', async () => {
    const { close } = await renderRename('notes');

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Cancel' }));

    expect(close).toHaveBeenCalledExactlyOnceWith();
  });
});
