// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi } from 'vitest';
import { screen, within } from '@testing-library/angular';
import { of, Subject, throwError } from 'rxjs';
import {
  AiDraftProgress,
  SignalRService,
} from 'src/app/services/signalr.service';
import {
  AiUsageService,
  AiUsageSummary,
} from 'src/app/generated/blueprint.api';
import { renderComponent } from 'src/app/test-utils/render-component';
import { AiUsageComponent } from './ai-usage.component';
import { permissionDataProviders } from 'src/app/test-utils/mock-permission-data.service';

const USAGE: AiUsageSummary = {
  mselId: 'msel-1',
  calls: 4,
  refused: 1,
  inputTokens: 48565,
  outputTokens: 43573,
  images: 1,
  estimatedCostMicros: 572860,
  unpriced: [],
  byOperation: [
    {
      name: 'article',
      calls: 2,
      refused: 1,
      inputTokens: 3000,
      outputTokens: 4000,
      images: 0,
      estimatedCostMicros: 46000,
    },
    {
      name: 'draft',
      calls: 1,
      inputTokens: 45565,
      outputTokens: 39573,
      images: 0,
      estimatedCostMicros: 486860,
    },
    {
      name: 'photo',
      calls: 1,
      inputTokens: 0,
      outputTokens: 0,
      images: 1,
      estimatedCostMicros: 40000,
    },
  ],
};

async function renderUsage(
  answer: (...args: string[]) => unknown,
  permissions: 'ViewAICosts'[] = ['ViewAICosts'],
) {
  const getMselAiUsage = vi.fn(answer);
  const progress = new Subject<AiDraftProgress>();
  const rendered = await renderComponent(AiUsageComponent, {
    providers: [
      ...permissionDataProviders({ system: permissions }),
      { provide: AiUsageService, useValue: { getMselAiUsage } },
      { provide: SignalRService, useValue: { aiDraftProgress$: progress } },
    ],
    inputs: { mselId: 'msel-1' },
  });
  return { ...rendered, getMselAiUsage, progress };
}

describe('AiUsageComponent', () => {
  /**
   * Verifies: the MSEL's AI calls show by step in planner's words, with tokens, photos and each step's cost in dollars, and the total and refusals in a line above.
   * Interacts with: AiUsageService.getMselAiUsage.
   * Data: a draft, two article calls (one refused) and a photo, $0.57 in all.
   */
  it('shows what building the MSEL with AI used, by step', async () => {
    const { getMselAiUsage } = await renderUsage(() => of(USAGE));

    expect(getMselAiUsage).toHaveBeenCalledWith('msel-1');
    expect(
      screen.getByRole('heading', { name: 'AI usage' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /4 calls to AI models drafted and changed this MSEL\s*, about \$0\.57 at list prices/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/1 was declined by the model's safety checks/),
    ).toBeInTheDocument();
    const draft = screen.getByRole('row', { name: /Draft MSEL with AI/ });
    expect(within(draft).getByText('45,565')).toBeInTheDocument();
    expect(within(draft).getByText('$0.49')).toBeInTheDocument();
    expect(
      screen.getByRole('row', { name: /Gallery articles/ }),
    ).toHaveTextContent('$0.05');
    expect(screen.getByRole('row', { name: /News photos/ })).toHaveTextContent(
      '$0.04',
    );
    expect(screen.getByRole('row', { name: /Total/ })).toHaveTextContent(
      '$0.57',
    );
  });

  /**
   * Verifies: counts that arrive as strings are read as numbers: '0' calls shows no panel, and '1' call reads "1 call".
   * Interacts with: AiUsageService.getMselAiUsage.
   * Data: the usage with calls written as strings, as the API's JSON may carry them.
   */
  it('shows no panel for a call count of "0"', async () => {
    await renderUsage(() => of({ ...USAGE, calls: '0' as unknown as number }));
    expect(screen.queryByRole('heading', { name: 'AI usage' })).toBeNull();
  });

  it('reads the refusal count written as a string', async () => {
    await renderUsage(() =>
      of({
        ...USAGE,
        refused: '1' as unknown as number,
      }),
    );
    expect(screen.getByText(/1 was declined/)).toBeInTheDocument();
  });

  it('shows no refusal for a count of "0"', async () => {
    await renderUsage(() =>
      of({
        ...USAGE,
        refused: '0' as unknown as number,
      }),
    );
    expect(screen.queryByText(/declined/)).toBeNull();
  });

  it('reads a call count of "1" as one call', async () => {
    await renderUsage(() => of({ ...USAGE, calls: '1' as unknown as number }));
    expect(screen.getByText(/1 call to AI models/)).toBeInTheDocument();
  });

  /**
   * Verifies: audio shows as its own steps, the script calls and the characters voiced, with a Characters voiced column only
   * when something was voiced.
   * Interacts with: AiUsageService.getMselAiUsage.
   * Data: a script call and 1,800 characters voiced for $0.03.
   */
  it('shows the audio steps and the characters voiced', async () => {
    await renderUsage(() =>
      of({
        ...USAGE,
        characters: 1800,
        byOperation: [
          {
            name: 'audio',
            calls: 2,
            inputTokens: 0,
            outputTokens: 0,
            images: 0,
            characters: 1800,
            estimatedCostMicros: 28800,
          },
          {
            name: 'script',
            calls: 1,
            inputTokens: 1000,
            outputTokens: 500,
            images: 0,
            estimatedCostMicros: 7000,
          },
        ],
      }),
    );

    expect(
      screen.getByRole('columnheader', { name: 'Characters voiced' }),
    ).toBeInTheDocument();
    const audio = screen
      .getAllByRole('row')
      .find((row) => row.querySelector('th')?.textContent.trim() === 'Audio');
    expect(audio).toHaveTextContent('1,800');
    expect(audio).toHaveTextContent('$0.03');
    expect(
      screen.getByRole('row', { name: /Audio scripts/ }),
    ).toHaveTextContent('1,000');
  });

  /**
   * Verifies: without audio there is no Characters voiced column.
   * Interacts with: AiUsageService.getMselAiUsage.
   * Data: the usage above, nothing voiced.
   */
  it('has no characters column without audio', async () => {
    await renderUsage(() => of(USAGE));

    expect(
      screen.queryByRole('columnheader', { name: 'Characters voiced' }),
    ).not.toBeInTheDocument();
  });

  /**
   * Verifies: a model with no price is left out of the total, which still shows for the rest, and is named.
   * Interacts with: AiUsageService.getMselAiUsage.
   * Data: the usage above with the photo model unpriced; the rest comes to $0.53.
   */
  it('totals what has a price and names what has none', async () => {
    await renderUsage(() =>
      of({
        ...USAGE,
        estimatedCostMicros: 532_860,
        unpriced: ['stability.stable-image-core-v1:1'],
        refused: 0,
      }),
    );

    expect(
      screen.getByText(/about \$0\.53 at list prices/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /leaves out calls to stability\.stable-image-core-v1:1 recorded without a cost\. .* applies to later calls only/,
      ),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: a total of zero is an estimate, not the lack of one, so it shows as $0.00 and the note says what it leaves out.
   * Interacts with: AiUsageService.getMselAiUsage.
   * Data: one free operation, and one on other-model recorded without a cost.
   */
  it('shows a free total as $0.00 beside the unpriced calls', async () => {
    await renderUsage(() =>
      of({
        ...USAGE,
        estimatedCostMicros: 0,
        unpriced: ['other-model'],
        byOperation: [
          { ...USAGE.byOperation[0], estimatedCostMicros: 0 },
          { ...USAGE.byOperation[1], estimatedCostMicros: null },
        ],
      }),
    );

    expect(
      screen.getByText(/about \$0\.00 at list prices/),
    ).toBeInTheDocument();
    const rows = screen.getAllByRole('row');
    expect(rows[1]).toHaveTextContent('$0.00');
    expect(rows[2]).not.toHaveTextContent('$');

    expect(screen.getByRole('row', { name: /^Total/ })).toHaveTextContent(
      '$0.00',
    );
    expect(
      screen.getByText(/The estimate leaves out calls to other-model/),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: when no model has a price there is no estimate at all.
   * Interacts with: AiUsageService.getMselAiUsage.
   * Data: every call on other-model, which has no price.
   */
  it('shows no estimate when nothing has a price', async () => {
    await renderUsage(() =>
      of({
        ...USAGE,
        estimatedCostMicros: null,
        unpriced: ['other-model'],
        refused: 0,
      }),
    );

    expect(screen.queryByText(/at list prices/)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        /There is no cost estimate: the calls to other-model were recorded without a cost/,
      ),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: a MSEL built without AI, or one the user may not see the usage of, shows nothing.
   * Interacts with: AiUsageService.getMselAiUsage answering no calls, then a 403.
   * Data: zero calls; a refused request.
   */
  it.each([
    {
      label: 'built without AI',
      answer: () => of({ calls: 0, byOperation: [] }),
    },
    {
      label: 'not visible to the user',
      answer: () => throwError(() => ({ status: 403 })),
    },
  ])('shows nothing for a MSEL $label', async ({ answer }) => {
    await renderUsage(answer);

    expect(
      screen.queryByRole('heading', { name: 'AI usage' }),
    ).not.toBeInTheDocument();
  });

  /**
   * Verifies: the table follows the AI calls as they end: a burst for the MSEL is read once, two seconds after its last call;
   * another MSEL's calls, and calls still streaming, are not read.
   * Interacts with: SignalRService.aiDraftProgress$ (stub), AiUsageService.getMselAiUsage, fake timers.
   * Data: three article calls end for msel-1 at once; one for msel-2; a call for msel-1 still streaming.
   */
  it('reads the usage again as AI calls end', async () => {
    vi.useFakeTimers();
    try {
      const { getMselAiUsage, progress } = await renderUsage(() => of(USAGE));
      expect(getMselAiUsage).toHaveBeenCalledTimes(1);

      for (let i = 0; i < 3; i++) {
        progress.next({
          operation: 'article',
          mselId: 'msel-1',
          characters: 900,
          counts: {},
          done: true,
        });
      }
      progress.next({
        operation: 'article',
        mselId: 'msel-2',
        characters: 900,
        counts: {},
        done: true,
      });
      progress.next({
        operation: 'article',
        mselId: 'msel-1',
        characters: 100,
        counts: {},
        done: false,
      });
      vi.advanceTimersByTime(2100);

      expect(getMselAiUsage).toHaveBeenCalledTimes(2);
      expect(getMselAiUsage).toHaveBeenLastCalledWith('msel-1');
    } finally {
      vi.useRealTimers();
    }
  });

  /**
   * Verifies: when the Info page switches MSEL, the previous MSEL's numbers go at once and its late answer is not shown.
   * Interacts with: AiUsageService.getMselAiUsage (msel-1 answers after msel-2 is asked for).
   * Data: USAGE for msel-1, held back; msel-2 with no calls.
   */
  it('shows nothing of the previous MSEL after a switch', async () => {
    const answers: Record<string, Subject<AiUsageSummary>> = {
      'msel-1': new Subject<AiUsageSummary>(),
      'msel-2': new Subject<AiUsageSummary>(),
    };
    let answer: (id: string) => unknown = () => of(USAGE);
    const { fixture } = await renderUsage((id) => answer(id));
    expect(
      screen.getByRole('heading', { name: 'AI usage' }),
    ).toBeInTheDocument();
    answer = (id) => answers[id];

    fixture.componentRef.setInput('mselId', 'msel-2');
    fixture.detectChanges();
    expect(
      screen.queryByRole('heading', { name: 'AI usage' }),
    ).not.toBeInTheDocument();

    fixture.componentRef.setInput('mselId', 'msel-1');
    fixture.detectChanges();
    fixture.componentRef.setInput('mselId', 'msel-2');
    fixture.detectChanges();
    answers['msel-1'].next(USAGE);
    fixture.detectChanges();

    expect(
      screen.queryByRole('heading', { name: 'AI usage' }),
    ).not.toBeInTheDocument();
  });

  /**
   * Verifies: the panel asks for nothing until the Info page's MSEL has loaded, then asks for that MSEL's usage.
   * Interacts with: AiUsageService.getMselAiUsage.
   * Data: no MSEL id at first, then msel-1.
   */
  it('waits for the MSEL to load', async () => {
    const getMselAiUsage = vi.fn(() => of(USAGE));
    const { fixture } = await renderComponent(AiUsageComponent, {
      providers: [
        { provide: AiUsageService, useValue: { getMselAiUsage } },
        {
          provide: SignalRService,
          useValue: { aiDraftProgress$: new Subject<AiDraftProgress>() },
        },
      ],
      inputs: { mselId: undefined },
    });
    expect(getMselAiUsage).not.toHaveBeenCalled();

    fixture.componentRef.setInput('mselId', 'msel-1');
    fixture.detectChanges();

    expect(getMselAiUsage).toHaveBeenCalledWith('msel-1');
  });

  /**
   * Verifies: without ViewAICosts the table has no cost column, no dollar total and no unpriced-model note, even if the API sent costs.
   * Interacts with: PermissionDataService (real, stubbed grants), AiUsageService.getMselAiUsage (stub).
   * Data: the priced usage answer with an unpriced model, a viewer without ViewAICosts.
   */
  it('shows no costs without ViewAICosts', async () => {
    await renderUsage(() => of({ ...USAGE, unpriced: ['other-model'] }), []);

    expect(screen.queryByText('Estimated cost')).not.toBeInTheDocument();
    expect(screen.queryByText(/\$\d/)).not.toBeInTheDocument();
    expect(screen.queryByText(/other-model/)).not.toBeInTheDocument();
  });
});
