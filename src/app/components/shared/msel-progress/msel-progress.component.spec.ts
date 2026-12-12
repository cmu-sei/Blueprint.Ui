// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen } from '@testing-library/angular';
import { Move, Msel } from 'src/app/generated/blueprint.api';
import { renderComponent } from 'src/app/test-utils/render-component';
import { MselProgressComponent } from './msel-progress.component';

// the API sends its numbers as strings
const n = (value: number) => `${value}` as unknown as number;
const MOVES: Move[] = [
  { id: 'm-1', moveNumber: n(1), deltaSeconds: n(0) },
  { id: 'm-2', moveNumber: n(2), deltaSeconds: n(1800) },
];
const START = new Date('2026-01-01T10:00:00Z');

const render = (msel: Partial<Msel>) =>
  renderComponent(MselProgressComponent, {
    inputs: { msel: { name: 'Exercise Alpha', ...msel }, moves: MOVES },
  });

describe('MselProgressComponent', () => {
  afterEach(() => vi.useRealTimers());

  /**
   * Verifies: the line says the current move and group, when that group started, and which move is next and when, and
   * counts down as time passes.
   * Interacts with: nextMoveStatus, startedText, the 30-second clock.
   * Data: move 1 group 0 of a 10:00 start, started at 10:00; move 2 at +00:30:00; 10:07, then 10:08.
   */
  it('says where the exercise is and what is next', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-01-01T10:07:00Z'));
    const { fixture } = await render({
      startTime: START,
      currentMoveNumber: n(1),
      currentGroupNumber: n(0),
      currentGroupStartedAt: START,
    });

    expect(
      screen.getByText(/^Now: Move 1 · Group 0 · started \S/),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Next: Move 2 at +00:30:00 (in 23 min)'),
    ).toBeInTheDocument();

    vi.advanceTimersByTime(60000);
    fixture.detectChanges();
    expect(
      screen.getByText('Next: Move 2 at +00:30:00 (in 22 min)'),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: before a move starts the line says so, and the first move is next; after the last there is no next.
   * Interacts with: currentMove, next.
   * Data: no current move; then move 2, the last.
   */
  it('says when the exercise has not started and when no move is left', async () => {
    const { fixture } = await render({ startTime: START });

    expect(screen.getByText('Not started')).toBeInTheDocument();
    expect(screen.getByText(/^Next: Move 1 at \+00:00:00/)).toBeInTheDocument();

    fixture.componentRef.setInput('msel', {
      name: 'Exercise Alpha',
      startTime: START,
      currentMoveNumber: n(2),
    });
    fixture.detectChanges();
    expect(screen.getByText('Now: Move 2 · Group 0')).toBeInTheDocument();
    expect(screen.queryByText(/^Next:/)).not.toBeInTheDocument();
  });
});
