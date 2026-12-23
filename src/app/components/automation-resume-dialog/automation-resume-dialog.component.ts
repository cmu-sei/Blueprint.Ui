// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import {
  CrucibleDialogComponent,
  CrucibleDialogContentDirective,
} from '@cmusei/crucible-common';
import { clockTime } from 'src/app/utilities/facilitation';

export interface AutomationResumeDialogData {
  /** The tasks resuming would record as skipped: "Event 3 › 1. Notify Blue", and when each was due. */
  tasks: { label: string; dueAt: Date }[];
  /** How late a task may start (Automation:MissedScheduleGraceSeconds). */
  graceSeconds: number;
}

/**
 * Warns, before automation resumes, of the tasks whose event time passed too long ago to run: resuming records them as
 * skipped. Cancel keeps the automation paused, so a facilitator can run them by hand first; a task run since its time
 * is not run again, nor recorded as skipped, when the automation resumes. Closes with true to resume.
 */
@Component({
  selector: 'app-automation-resume-dialog',
  imports: [CrucibleDialogComponent, CrucibleDialogContentDirective],
  template: `
    <crucible-dialog
      dialogTitle="Resume Automation"
      submitLabel="Resume Automation"
      (submit)="resume()"
    >
      <div crucibleDialogContent>
        <p role="alert">
          @if (data.tasks.length === 1) {
            This task's event time passed more than {{ grace }} ago, so resuming
            the automation records it as skipped instead of running it:
          } @else {
            These tasks' event times passed more than {{ grace }} ago, so
            resuming the automation records them as skipped instead of running
            them:
          }
        </p>
        <ul>
          @for (t of data.tasks; track t.label) {
            <li>{{ t.label }}, due at {{ time(t.dueAt) }}</li>
          }
        </ul>
        <p class="resume-note">
          To run {{ data.tasks.length === 1 ? 'it' : 'them' }}, click Cancel and
          run {{ data.tasks.length === 1 ? 'it' : 'them' }} by hand while the
          automation is paused, then resume. A task run since its time is not
          run again.
        </p>
      </div>
    </crucible-dialog>
  `,
  styles: `
    .resume-note {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class AutomationResumeDialogComponent {
  readonly data = inject<AutomationResumeDialogData>(MAT_DIALOG_DATA);
  private dialogRef = inject(MatDialogRef<AutomationResumeDialogComponent>);

  /** "5 minutes", or "90 seconds" for a limit that is not whole minutes. */
  readonly grace =
    this.data.graceSeconds % 60 === 0
      ? `${this.data.graceSeconds / 60} minute${this.data.graceSeconds === 60 ? '' : 's'}`
      : `${this.data.graceSeconds} seconds`;

  time(at: Date): string {
    return clockTime(at);
  }

  resume() {
    this.dialogRef.close(true);
  }
}
