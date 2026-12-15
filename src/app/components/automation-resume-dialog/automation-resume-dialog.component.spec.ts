// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi } from 'vitest';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { CRUCIBLE_DIALOG_IMPORTS } from '@cmusei/crucible-common';
import { of } from 'rxjs';
import { renderComponent } from 'src/app/test-utils/render-component';
import {
  AutomationResumeDialogComponent,
  AutomationResumeDialogData,
} from './automation-resume-dialog.component';

const DUE = new Date('2026-01-01T10:15:00Z');

async function renderResume(data: Partial<AutomationResumeDialogData> = {}) {
  const close = vi.fn();
  await renderComponent(AutomationResumeDialogComponent, {
    imports: [...CRUCIBLE_DIALOG_IMPORTS],
    providers: [
      {
        provide: MAT_DIALOG_DATA,
        useValue: {
          tasks: [{ label: 'Event 1 › 1. Snapshot web-01', dueAt: DUE }],
          graceSeconds: 300,
          ...data,
        } satisfies AutomationResumeDialogData,
      },
      {
        provide: MatDialogRef,
        useValue: {
          close,
          disableClose: false,
          keydownEvents: () => of(),
          backdropClick: () => of(),
        },
      },
    ],
  });
  return { close };
}

describe('AutomationResumeDialogComponent', () => {
  /**
   * Verifies: the warning names each task that resuming would skip, when it was due, and the limit, and says how to run them first.
   * Interacts with: the dialog's data, clockTime.
   * Data: two tasks; a 300 s limit.
   */
  it('lists the tasks resuming would skip', async () => {
    await renderResume({
      tasks: [
        { label: 'Event 1 › 1. Snapshot web-01', dueAt: DUE },
        { label: 'Event 2 › 1. Notify Blue', dueAt: DUE },
      ],
    });

    expect(screen.getByRole('alert')).toHaveTextContent(
      /These tasks' event times passed more than 5 minutes ago, so resuming the automation records them as skipped/,
    );
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent(
      /^Event 1 › 1\. Snapshot web-01, due at \d\d:\d\d/,
    );
    expect(
      screen.getByText(/click Cancel and run them by hand/),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: one task is spoken of in the singular, and a limit that is not whole minutes in seconds.
   * Interacts with: the grace text.
   * Data: one task; a 90 s limit.
   */
  it('speaks of one task, and of a limit in seconds', async () => {
    await renderResume({ graceSeconds: 90 });

    expect(screen.getByRole('alert')).toHaveTextContent(
      /This task's event time passed more than 90 seconds ago/,
    );
  });

  /**
   * Verifies: Resume Automation closes the dialog with true, which resumes; Cancel closes it with nothing.
   * Interacts with: MatDialogRef.close (stub).
   * Data: the default task.
   */
  it('closes with true to resume, and with nothing on Cancel', async () => {
    const { close } = await renderResume();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Resume Automation' }));
    expect(close).toHaveBeenLastCalledWith(true);

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(close).toHaveBeenLastCalledWith();
  });
});
