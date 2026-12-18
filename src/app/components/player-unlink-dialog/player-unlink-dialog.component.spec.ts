// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect } from 'vitest';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { dialogRefStub } from 'src/app/test-utils/dialog-refs';
import { renderComponent } from 'src/app/test-utils/render-component';
import {
  PlayerUnlinkChoice,
  PlayerUnlinkData,
  PlayerUnlinkDialogComponent,
} from './player-unlink-dialog.component';

const DATA: PlayerUnlinkData = {
  applicationCount: 2,
  fileCount: 1,
  teamCount: 3,
  canDeleteTeams: true,
};

async function renderUnlink(data: Partial<PlayerUnlinkData> = {}) {
  const ref = dialogRefStub<PlayerUnlinkDialogComponent, PlayerUnlinkChoice>();
  const rendered = await renderComponent(PlayerUnlinkDialogComponent, {
    providers: [
      { provide: MAT_DIALOG_DATA, useValue: { ...DATA, ...data } },
      { provide: MatDialogRef, useValue: ref.dialogRef },
    ],
  });
  return { ...rendered, close: ref.close };
}

const applications = () =>
  screen.getByRole('checkbox', { name: 'Player Applications (2)' });
const files = () => screen.getByRole('checkbox', { name: 'Player Files (1)' });
const teams = () =>
  screen.getByRole('checkbox', {
    name: 'Teams, with their Player roles and members (3)',
  });
const WARNING =
  /Deleting the teams also deletes everything the MSEL gives them/;

describe('PlayerUnlinkDialogComponent', () => {
  /**
   * Verifies: the applications and files are checked to be deleted, the teams are not, and the button reads Delete.
   * Interacts with: the checkboxes and the submit button.
   * Data: 2 applications, 1 file, 3 teams; the user may delete teams.
   */
  it('checks the applications and files, not the teams', async () => {
    await renderUnlink();

    expect(
      screen.getByRole('heading', { name: 'Link to Player' }),
    ).toBeInTheDocument();
    expect(applications()).toBeChecked();
    expect(files()).toBeChecked();
    expect(teams()).not.toBeChecked();
    expect(teams()).toBeEnabled();
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  /**
   * Verifies: confirming closes with the choice, files left unchecked and teams checked, and warns what deleting the teams takes.
   * Interacts with: the checkboxes, Delete, MatDialogRef.close (stub).
   * Data: Player Files unchecked, Teams checked.
   */
  it('closes with the choice, warning when the teams are deleted', async () => {
    const { close } = await renderUnlink();
    const user = userEvent.setup();

    await user.click(files());
    await user.click(teams());

    expect(screen.getByText(WARNING)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(close).toHaveBeenCalledExactlyOnceWith({
      applications: true,
      files: false,
      teams: true,
    });
  });

  /**
   * Verifies: with nothing checked the button reads Continue, and confirming closes with a choice that deletes nothing.
   * Interacts with: the checkboxes, Continue, MatDialogRef.close (stub).
   * Data: Player Applications and Player Files unchecked.
   */
  it('continues without deleting when nothing is checked', async () => {
    const { close } = await renderUnlink();
    const user = userEvent.setup();

    await user.click(applications());
    await user.click(files());
    expect(
      screen.queryByRole('button', { name: 'Delete' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(close).toHaveBeenCalledExactlyOnceWith({
      applications: false,
      files: false,
      teams: false,
    });
  });

  /**
   * Verifies: a user who may not delete teams cannot check them, is told why, and the choice never deletes them.
   * Interacts with: the Teams checkbox, the hint, Delete, MatDialogRef.close (stub).
   * Data: canDeleteTeams false.
   */
  it('keeps the teams for a user who may not delete them', async () => {
    const { close } = await renderUnlink({ canDeleteTeams: false });
    const user = userEvent.setup();

    expect(teams()).toBeDisabled();
    expect(
      screen.getByText(
        "Only the MSEL's owner, or a user who can edit all MSELs, can delete its teams.",
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    expect(close).toHaveBeenCalledExactlyOnceWith({
      applications: true,
      files: true,
      teams: false,
    });
  });

  /**
   * Verifies: Cancel closes with nothing, so nothing is deleted.
   * Interacts with: Cancel, MatDialogRef.close (stub).
   * Data: the default choice.
   */
  it('closes with nothing on Cancel', async () => {
    const { close } = await renderUnlink();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(close).toHaveBeenCalledExactlyOnceWith();
  });
});
