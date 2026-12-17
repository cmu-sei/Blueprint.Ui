// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { Component, computed, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { interval } from 'rxjs';
import { Move, Msel } from 'src/app/generated/blueprint.api';
import { nextMoveStatus, startedText } from 'src/app/utilities/facilitation';

/**
 * Where a deployed exercise is: "Now: Move 1 · Group 0" and "Next: Move 2 at +00:30:00 (in 23 min)", from the MSEL's
 * current move and group, which a start on the Facilitator View sets. The views that only follow the exercise show it.
 */
@Component({
  selector: 'app-msel-progress',
  template: `
    <span class="progress-now">
      @if (currentMove() != null) {
        Now: Move {{ currentMove() }} · Group {{ currentGroup() ?? 0
        }}{{ started() }}
      } @else {
        Not started
      }
    </span>
    @if (next(); as n) {
      <span class="progress-next">Next: {{ n.label }} ({{ n.detail }})</span>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
    }
    .progress-now {
      font-weight: 600;
    }
    .progress-next {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
  host: { 'aria-live': 'polite' },
})
export class MselProgressComponent {
  readonly msel = input.required<Msel>();
  readonly moves = input<Move[]>([]);

  private readonly now = signal(new Date());

  readonly currentMove = computed(() =>
    this.number(this.msel().currentMoveNumber),
  );
  readonly currentGroup = computed(() =>
    this.number(this.msel().currentGroupNumber),
  );
  readonly started = computed(() =>
    startedText(this.msel().currentGroupStartedAt),
  );
  readonly next = computed(() =>
    nextMoveStatus(
      this.moves(),
      {
        currentMoveNumber: this.currentMove(),
        currentGroupNumber: this.currentGroup(),
      },
      this.msel().startTime,
      this.now(),
    ),
  );

  constructor() {
    // "in 23 min" counts down
    interval(30000)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.now.set(new Date()));
  }

  private number(value: number | null | undefined): number | null {
    return value == null ? null : Number(value);
  }
}
