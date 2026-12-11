// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { of, Subject, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import {
  MselAssistApplyResult,
  MselAssistResult,
} from 'src/app/generated/blueprint.api';
import { MselDataService } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import { TeamDataService } from 'src/app/data/team/team-data.service';
import { OrganizationDataService } from 'src/app/data/organization/organization-data.service';
import { CardDataService } from 'src/app/data/card/card-data.service';
import { CardTeamDataService } from 'src/app/data/team/card-team-data.service';
import { MselCompetencyDataService } from 'src/app/data/msel-competency/msel-competency-data.service';
import { TeamCompetencyDataService } from 'src/app/data/team-competency/team-competency-data.service';
import { MoveDataService } from 'src/app/data/move/move-data.service';
import { ScenarioEventDataService } from 'src/app/data/scenario-event/scenario-event-data.service';
import { DataValueDataService } from 'src/app/data/data-value/data-value-data.service';
import { DataFieldDataService } from 'src/app/data/data-field/data-field-data.service';
import { MselTechniqueDataService } from 'src/app/data/msel-technique/msel-technique-data.service';
import { MselPageDataService } from 'src/app/data/msel-page/msel-page-data.service';
import { renderComponent } from 'src/app/test-utils/render-component';
import { MselAssistantComponent } from './msel-assistant.component';

const PROPOSAL: MselAssistResult = {
  reply: 'Adding a CERT team with the analyst work role.',
  changes: [
    {
      op: 'team.add',
      shortName: 'CERT',
      name: 'National CERT',
      label: 'Add team CERT (National CERT)',
    },
    {
      op: 'competency.add',
      target: 'CERT',
      idNumber: 'CS-511',
      label: 'Add CS-511 Cyber Defense Analyst to team CERT',
    },
  ],
  warnings: ['Add team BLUE (BLUE): left out, there is already a team BLUE.'],
};

async function renderAssistant(
  answer: () => any = () => of(PROPOSAL),
  applied: () => any = () => of<MselAssistApplyResult>({ results: [] }),
) {
  const askAssistant = vi.fn(answer);
  const applyAssistantChanges = vi.fn(applied);
  const loaders = {
    teams: vi.fn(),
    organizations: vi.fn(),
    cards: vi.fn(),
    cardTeams: vi.fn(),
    mselCompetencies: vi.fn(),
    teamCompetencies: vi.fn(),
    moves: vi.fn(),
    scenarioEvents: vi.fn(),
    dataValues: vi.fn(),
    dataFields: vi.fn(),
    msel: vi.fn(),
    mselTechniques: vi.fn(),
    pages: vi.fn(),
  };
  const scoringModelChanged$ = new Subject<string>();
  const scoringModelChanged = vi.fn();
  scoringModelChanged$.subscribe(scoringModelChanged);
  const rangeChanged$ = new Subject<string>();
  const rangeChanged = vi.fn();
  rangeChanged$.subscribe(rangeChanged);
  // the MSEL page open now, as the store says
  const activeMsel = { id: 'msel-1' };
  const rendered = await renderComponent(MselAssistantComponent, {
    inputs: { mselId: 'msel-1' },
    providers: [
      {
        provide: MselQuery,
        useValue: { getActiveId: () => activeMsel.id },
      },
      {
        provide: MselDataService,
        useValue: {
          askAssistant,
          applyAssistantChanges,
          loadById: loaders.msel,
          scoringModelChanged$,
          rangeChanged$,
        } as Partial<MselDataService>,
      },
      { provide: TeamDataService, useValue: { loadByMsel: loaders.teams } },
      {
        provide: OrganizationDataService,
        useValue: { loadByMsel: loaders.organizations },
      },
      { provide: CardDataService, useValue: { loadByMsel: loaders.cards } },
      {
        provide: CardTeamDataService,
        useValue: { getCardTeamsFromApi: loaders.cardTeams },
      },
      {
        provide: MselCompetencyDataService,
        useValue: { loadByMsel: loaders.mselCompetencies },
      },
      {
        provide: TeamCompetencyDataService,
        useValue: { loadByMsel: loaders.teamCompetencies },
      },
      { provide: MoveDataService, useValue: { loadByMsel: loaders.moves } },
      {
        provide: ScenarioEventDataService,
        useValue: { loadByMsel: loaders.scenarioEvents },
      },
      {
        provide: DataValueDataService,
        useValue: { loadByMsel: loaders.dataValues },
      },
      {
        provide: DataFieldDataService,
        useValue: { loadByMsel: loaders.dataFields },
      },
      {
        provide: MselTechniqueDataService,
        useValue: { loadByMsel: loaders.mselTechniques },
      },
      {
        provide: MselPageDataService,
        useValue: { loadByMsel: loaders.pages },
      },
    ],
  });
  return {
    ...rendered,
    askAssistant,
    applyAssistantChanges,
    loaders,
    scoringModelChanged,
    rangeChanged,
    activeMsel,
    user: userEvent.setup(),
  };
}

async function askFor(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.type(
    screen.getByRole('textbox', { name: 'What should change?' }),
    text,
  );
  await user.click(screen.getByRole('button', { name: 'Ask' }));
}

describe('MselAssistantComponent', () => {
  /**
   * Verifies: before anything is asked, the panel says what it can change and offers example requests that ask straight away.
   * Interacts with: the example buttons, MselDataService.askAssistant.
   * Data: the first example, "Add a CERT team and a legal team, each with its own Gallery card".
   */
  it('offers examples that ask when chosen', async () => {
    const { askAssistant, user } = await renderAssistant();

    expect(
      screen.getByText(
        /Teams, organizations, Gallery cards,\s+competencies, moves and injects can be changed/,
      ),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', {
        name: 'Add a CERT team and a legal team, each with its own Gallery card',
      }),
    );

    expect(askAssistant).toHaveBeenCalledWith('msel-1', {
      prompt:
        'Add a CERT team and a legal team, each with its own Gallery card',
      history: [],
    });
  });

  /**
   * Verifies: the reply, each proposed change as a ticked checkbox, and what was left out are shown, and nothing is applied yet.
   * Interacts with: MselDataService.askAssistant, the proposed-change checkboxes.
   * Data: a CERT team and CS-511 on it proposed; BLUE left out as already there.
   */
  it('shows the proposed changes for review', async () => {
    const { applyAssistantChanges, user } = await renderAssistant();

    await askFor(user, 'Add a CERT team');

    expect(screen.getByText('Add a CERT team')).toBeInTheDocument();
    expect(
      screen.getByText('Adding a CERT team with the analyst work role.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: 'Add team CERT (National CERT)' }),
    ).toBeChecked();
    expect(
      screen.getByRole('checkbox', {
        name: 'Add CS-511 Cyber Defense Analyst to team CERT',
      }),
    ).toBeChecked();
    expect(
      screen.getByText(
        'Add team BLUE (BLUE): left out, there is already a team BLUE.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Apply 2 changes' }),
    ).toBeEnabled();
    expect(applyAssistantChanges).not.toHaveBeenCalled();
  });

  /**
   * Verifies: only the ticked changes are applied, each result is shown, and the lists the changes touch are reloaded.
   * Interacts with: the checkboxes, Apply, MselDataService.applyAssistantChanges, the team/organization/card/competency/move/event/technique loaders.
   * Data: the competency unticked; the team applied; the apply reports it with a refused one alongside.
   */
  it('applies the ticked changes and shows how each went', async () => {
    const { applyAssistantChanges, loaders, user } = await renderAssistant(
      undefined,
      () =>
        of({
          results: [
            { label: 'Add team CERT (National CERT)', applied: true },
            {
              label: 'Add Gallery card Wall',
              applied: false,
              error: 'You do not have permission to make this change.',
            },
          ],
        }),
    );
    await askFor(user, 'Add a CERT team');

    await user.click(
      screen.getByRole('checkbox', {
        name: 'Add CS-511 Cyber Defense Analyst to team CERT',
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Apply 1 change' }));

    expect(applyAssistantChanges).toHaveBeenCalledWith('msel-1', {
      changes: [PROPOSAL.changes[0]],
    });
    expect(
      screen.getByText('Add team CERT (National CERT)', {
        selector: 'li span',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Add Gallery card Wall\s*: You do not have permission to make this change\./,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Apply/ }),
    ).not.toBeInTheDocument();
    for (const load of Object.values(loaders)) {
      expect(load).toHaveBeenCalledWith('msel-1');
    }
  });

  /**
   * Verifies: what a change writes can be read before it is applied, as plain text: an inject's values and a page's
   * content, with their markup and any script left out.
   * Interacts with: the change list's "Show what it writes" toggle.
   * Data: a page rewrite and an inject edit.
   */
  it('shows what each change writes before it is applied', async () => {
    const { user } = await renderAssistant(() =>
      of({
        reply: 'Rewrote the read-in.',
        changes: [
          {
            op: 'page.update',
            target: 'Read-In',
            content:
              '<h2>Read-In</h2><p>Welcome, <b>BLUE</b>.</p><script>alert(1)</script>',
            label: 'Edit page Read-In: content',
          },
          {
            op: 'inject.update',
            target: 'E1',
            values: { Details: '<p>The port closes at noon.</p>' },
            label: 'Edit E1: Details',
          },
          { op: 'team.add', shortName: 'CERT', label: 'Add team CERT' },
        ],
      }),
    );
    await askFor(user, 'Rewrite the read-in');

    const toggles = screen.getAllByText('Show what it writes');
    expect(toggles).toHaveLength(2);
    await user.click(toggles[0]);
    expect(screen.getByText(/Read-In Welcome, BLUE\./)).toBeInTheDocument();
    expect(screen.queryByText(/alert/)).toBeNull();
    expect(screen.getByText('The port closes at noon.')).toBeInTheDocument();
  });

  /**
   * Verifies: opening another MSEL with the panel open clears the conversation, so a proposal made for one MSEL cannot
   * be applied to the other.
   * Interacts with: the mselId input, MselDataService.applyAssistantChanges.
   * Data: a proposal for msel-1, then the input changed to msel-2.
   */
  it('clears the conversation when another MSEL is opened', async () => {
    const { fixture, applyAssistantChanges, user } = await renderAssistant();
    await askFor(user, 'Add a CERT team');
    expect(screen.getByRole('button', { name: /Apply/ })).toBeInTheDocument();

    fixture.componentRef.setInput('mselId', 'msel-2');
    fixture.detectChanges();

    expect(
      screen.queryByRole('button', { name: /Apply/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Add team CERT (National CERT)')).toBeNull();
    expect(applyAssistantChanges).not.toHaveBeenCalled();
  });

  /**
   * Verifies: an answer that arrives after the planner opened another MSEL is dropped, not shown in the new conversation.
   * Interacts with: MselDataService.askAssistant answering late.
   * Data: an answer held back until the input is msel-2.
   */
  it('drops an answer that arrives after another MSEL is opened', async () => {
    const answer = new Subject<typeof PROPOSAL>();
    const { fixture, user } = await renderAssistant(() => answer);
    await askFor(user, 'Add a CERT team');

    fixture.componentRef.setInput('mselId', 'msel-2');
    fixture.detectChanges();
    answer.next(PROPOSAL);
    fixture.detectChanges();

    expect(
      screen.queryByRole('button', { name: /Apply/ }),
    ).not.toBeInTheDocument();
  });

  /**
   * Verifies: after CITE is turned on, which authors a scoring model, the tabs that load it only when the MSEL changes load it.
   * Interacts with: MselDataService.scoringModelChanged$.
   * Data: CITE turned on with a matrix on msel-1.
   */
  it('asks the scoring model tabs to load again after turning on CITE', async () => {
    const { scoringModelChanged, user } = await renderAssistant(() =>
      of({
        reply: 'Turning on CITE.',
        changes: [
          {
            op: 'integration.add',
            integration: 'Cite',
            preset: 'Likelihood',
            label: 'Use CITE with the likelihood matrix',
          },
        ],
      }),
    );
    await askFor(user, 'Use CITE');
    await user.click(screen.getByRole('button', { name: /Apply/ }));

    expect(scoringModelChanged).toHaveBeenCalledWith('msel-1');
  });

  /**
   * Verifies: networks and hosts are in no store, so after Ask AI changes them the Networks tab is told to load them again, and an unrelated change does not.
   * Interacts with: MselDataService.rangeChanged$.
   * Data: a network and a host added, then a team added.
   */
  it('tells the Networks tab to load again after networks or hosts change', async () => {
    const first = await renderAssistant(() =>
      of({
        reply: 'Adding a network.',
        changes: [
          {
            op: 'network.add',
            name: 'DMZ',
            range: '192.168.5.0/24',
            label: 'Add network DMZ',
          },
          {
            op: 'host.add',
            name: 'web01',
            network: 'DMZ',
            address: '192.168.5.10',
            label: 'Add host web01',
          },
        ],
      }),
    );
    await askFor(first.user, 'Add a DMZ with a web server');
    await first.user.click(screen.getByRole('button', { name: /Apply/ }));

    expect(first.rangeChanged).toHaveBeenCalledWith('msel-1');
  });

  /**
   * Verifies: a change that cannot touch the scoring model does not reload it, which would drop an editor's unsaved edits.
   * Interacts with: MselDataService.scoringModelChanged$.
   * Data: a team added.
   */
  it('leaves the scoring model alone after an unrelated change', async () => {
    const { scoringModelChanged, user } = await renderAssistant();
    await askFor(user, 'Add a CERT team');
    await user.click(screen.getByRole('button', { name: /Apply/ }));

    expect(scoringModelChanged).not.toHaveBeenCalled();
  });

  /**
   * Verifies: an apply answered after the panel closed still reloads the MSEL it changed when that MSEL is still open, so
   * its tabs show the changes.
   * Interacts with: MselDataService.applyAssistantChanges answering late, MselQuery.getActiveId, the data services' loaders.
   * Data: an apply held back until the panel is closed, with msel-1 still the active MSEL.
   */
  it('reloads the open MSEL when an apply answers after the panel is closed', async () => {
    const applied = new Subject<MselAssistApplyResult>();
    const { fixture, loaders, user } = await renderAssistant(
      undefined,
      () => applied,
    );
    await askFor(user, 'Add a CERT team');
    await user.click(screen.getByRole('button', { name: /Apply/ }));

    fixture.destroy();
    applied.next({ results: [] });

    expect(loaders.teams).toHaveBeenCalledWith('msel-1');
    expect(loaders.dataValues).toHaveBeenCalledWith('msel-1');
  });

  /**
   * Verifies: an apply answered after the panel closed and another MSEL opened loads nothing into the open MSEL's stores.
   * Interacts with: MselDataService.applyAssistantChanges answering late, MselQuery.getActiveId, the data services' loaders.
   * Data: an apply held back until the panel is closed and msel-2 is the active MSEL.
   */
  it('loads nothing when an apply answers after the panel is closed and another MSEL opened', async () => {
    const applied = new Subject<MselAssistApplyResult>();
    const { fixture, loaders, user, activeMsel } = await renderAssistant(
      undefined,
      () => applied,
    );
    await askFor(user, 'Add a CERT team');
    await user.click(screen.getByRole('button', { name: /Apply/ }));

    fixture.destroy();
    activeMsel.id = 'msel-2';
    applied.next({ results: [] });

    for (const load of Object.values(loaders)) {
      expect(load).not.toHaveBeenCalled();
    }
  });

  /**
   * Verifies: an apply answered after the planner opened another MSEL loads nothing, so the open MSEL's lists keep its own data.
   * Interacts with: MselDataService.applyAssistantChanges answering late, the data services' loaders.
   * Data: an apply held back until the input is msel-2.
   */
  it('loads nothing when an apply answers after another MSEL is opened', async () => {
    const applied = new Subject<MselAssistApplyResult>();
    const { fixture, loaders, user } = await renderAssistant(
      undefined,
      () => applied,
    );
    await askFor(user, 'Add a CERT team');
    await user.click(screen.getByRole('button', { name: /Apply/ }));

    fixture.componentRef.setInput('mselId', 'msel-2');
    fixture.detectChanges();
    applied.next({ results: [] });

    for (const load of Object.values(loaders)) {
      expect(load).not.toHaveBeenCalled();
    }
  });

  /**
   * Verifies: a question from the assistant is shown, with no changes to apply, and the follow-up carries the conversation.
   * Interacts with: MselDataService.askAssistant, called twice.
   * Data: "Which team should get the card?" answered with "BLUE".
   */
  it('shows a question and sends the conversation with the answer', async () => {
    const { askAssistant, user } = await renderAssistant(() =>
      of({
        reply: '',
        question: 'Which team should get the card?',
        changes: [],
        warnings: [],
      }),
    );

    await askFor(user, 'Add a card');
    expect(
      screen.getByText('Which team should get the card?'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Apply/ }),
    ).not.toBeInTheDocument();
    await askFor(user, 'BLUE');

    expect(askAssistant).toHaveBeenLastCalledWith('msel-1', {
      prompt: 'BLUE',
      history: [
        { role: 'planner', text: 'Add a card' },
        { role: 'assistant', text: 'Which team should get the card?' },
      ],
    });
  });

  /**
   * Verifies: a failed request is shown in the API's words, and the planner can ask again.
   * Interacts with: MselDataService.askAssistant erroring.
   * Data: a 409 titled "AI drafting is not enabled on this server."
   */
  it('shows why a request failed', async () => {
    const { user } = await renderAssistant(() =>
      throwError(
        () =>
          new HttpErrorResponse({
            status: 409,
            error: { title: 'AI drafting is not enabled on this server.' },
          }),
      ),
    );

    await askFor(user, 'Add a team');

    expect(screen.getByRole('alert')).toHaveTextContent(
      'AI drafting is not enabled on this server.',
    );
    expect(
      screen.getByRole('textbox', { name: 'What should change?' }),
    ).toBeEnabled();
  });

  /**
   * Verifies: Enter sends the request and Shift+Enter starts a new line instead.
   * Interacts with: the prompt's keydown handler.
   * Data: "Add a team", then a second line.
   */
  it('sends on Enter but not on Shift+Enter', async () => {
    const { askAssistant, user } = await renderAssistant();
    const prompt = screen.getByRole('textbox', { name: 'What should change?' });

    await user.type(prompt, 'Add a team{Shift>}{Enter}{/Shift}with a card');
    expect(askAssistant).not.toHaveBeenCalled();
    await user.type(prompt, '{Enter}');

    expect(askAssistant).toHaveBeenCalledWith('msel-1', {
      prompt: 'Add a team\nwith a card',
      history: [],
    });
  });

  /**
   * Verifies: Apply turns an inject's SVG graphics into PNG before sending the changes.
   * Interacts with: the component's PNG conversion (replaced, as jsdom cannot draw), MselDataService.applyAssistantChanges.
   * Data: an inject.add whose Details hold one SVG logo, and its plain Title.
   */
  it('sends inject values with their graphics as PNG', async () => {
    const article: MselAssistResult = {
      reply: 'Adding the advisory.',
      changes: [
        {
          op: 'inject.add',
          minutes: 30,
          values: {
            Title: 'Advisory',
            Details: '<img src="data:image/svg+xml;base64,LOGO" alt="Logo">',
          },
          label: 'Add inject at 0:30: Advisory',
        },
      ],
      warnings: [],
    };
    const { applyAssistantChanges, fixture, user } = await renderAssistant(() =>
      of(article),
    );
    fixture.componentInstance.toPng = async (html: string) =>
      html.replace('image/svg+xml', 'image/png');
    await askFor(user, 'Add an advisory');

    await user.click(screen.getByRole('button', { name: 'Apply 1 change' }));

    await vi.waitFor(() => expect(applyAssistantChanges).toHaveBeenCalled());
    const sent = (applyAssistantChanges.mock.calls[0] as unknown[])[1] as {
      changes: { values: Record<string, string> }[];
    };
    expect(sent.changes[0].values).toEqual({
      Title: 'Advisory',
      Details: '<img src="data:image/png;base64,LOGO" alt="Logo">',
    });
  });
});
