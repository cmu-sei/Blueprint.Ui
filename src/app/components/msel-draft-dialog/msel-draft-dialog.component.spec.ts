// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi } from 'vitest';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatIconModule } from '@angular/material/icon';
import { MatChipsModule } from '@angular/material/chips';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatTabsModule } from '@angular/material/tabs';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { NEVER, Observable, of, Subject, throwError } from 'rxjs';
import { CRUCIBLE_DIALOG_IMPORTS } from '@cmusei/crucible-common';
import {
  CompetencyFrameworkService,
  MselBuildService,
  MselDraftResult,
} from 'src/app/generated/blueprint.api';
import { MselAiBuildService } from 'src/app/data/msel/msel-ai-build.service';
import {
  AiDraftProgress,
  SignalRService,
} from 'src/app/services/signalr.service';
import { ApiStub } from 'src/app/test-utils/api-stub';
import { dialogRefStub } from 'src/app/test-utils/dialog-refs';
import { renderComponent } from 'src/app/test-utils/render-component';
import {
  MselDraftDialogComponent,
  MselDraftDialogData,
} from './msel-draft-dialog.component';

function designResult(): MselDraftResult {
  return {
    templateMselId: 'tpl-1',
    templateName: 'Template',
    fields: [],
    warnings: ['The draft had no Gallery cards.'],
    competencies: [
      { idNumber: 'T0161', shortName: 'Analyze network traffic' },
      { idNumber: 'T0175', shortName: 'Respond to incidents' },
    ],
    questions: [
      {
        id: 'Q1',
        question: 'Should the outage reach the hospital?',
        why: 'Sets the stakes',
        suggested: 'Stop at the port',
      },
      {
        id: 'Q2',
        question: 'Is the press involved?',
        suggested: 'Yes, from move 1',
      },
    ],
    draft: {
      name: 'Port closure',
      description: 'A hurricane closes the port.',
      durationMinutes: 120,
      scenario: {
        problem: 'The port is closed.',
        premise: 'A hurricane hit.',
        escalationCeiling: 'No loss of life',
      },
      objectives: [
        {
          id: 'O1',
          task: 'Reopen the port',
          condition: 'With half the staff',
          standard: 'Within a day',
          competencies: ['T0161'],
        },
      ],
      moves: [
        {
          moveNumber: 0,
          description: 'Landfall',
          startMinutes: 0,
          purpose: 'Make them choose a lead',
        },
        {
          moveNumber: 1,
          description: 'Recovery',
          startMinutes: 60,
          purpose: 'Pressure',
        },
      ],
      teams: [
        {
          name: 'Blue Team',
          shortName: 'BLUE',
          description: 'The port operators',
          competencies: ['T0175'],
        },
      ],
      organizations: [
        {
          name: 'Harbour Herald',
          shortName: 'NEWS',
          description: 'The regional paper',
        },
      ],
      cards: [{ name: 'Port news', description: 'What the port says' }],
      injects: [],
      competencies: ['T0161', 'T0175'],
      plannerNotes: ['Assumed a two-hour exercise.'],
    },
  };
}

async function renderDraftDialog(
  design: () => Observable<unknown> = () => of(designResult()),
  templates: MselDraftDialogData['templates'] = [
    { id: 'tpl-1', name: 'Template' },
  ],
  create: (request?: unknown) => Observable<unknown> = () =>
    of({ msel: { id: 'msel-new' } }),
) {
  const designMsel = vi.fn(design);
  const createMselFromDesign = vi.fn(create);
  const buildApi = { designMsel, createMselFromDesign } as Partial<
    ApiStub<MselBuildService>
  >;
  // the build service creates the MSEL; here it sends the request on, so the tests see what was asked for
  const run = vi.fn((request: { mselId?: string }) =>
    createMselFromDesign(request).subscribe(),
  );
  const progress = new Subject<AiDraftProgress>();
  const frameworkApi = {
    getCompetencyFrameworks: vi.fn(() =>
      of([
        { id: 'fw-nice', name: 'NICE 2.0.0' },
        { id: 'fw-dcwf', name: 'DCWF 5.1' },
      ]),
    ),
    getCompetencyFramework: vi.fn((id: string) =>
      of({
        id,
        name: 'NICE 2.0.0',
        competencies: [
          { idNumber: 'T0161', shortName: 'Perform analysis' },
          { idNumber: 'T0175', shortName: 'Lead the response' },
          { idNumber: 'T0200', shortName: 'Brief leadership' },
        ],
      }),
    ),
  } satisfies ApiStub<CompetencyFrameworkService>;
  const ref = dialogRefStub<MselDraftDialogComponent, string>();
  const data: MselDraftDialogData = { templates };
  const rendered = await renderComponent(MselDraftDialogComponent, {
    imports: [
      ...CRUCIBLE_DIALOG_IMPORTS,
      MatFormFieldModule,
      MatInputModule,
      MatSelectModule,
      MatProgressSpinnerModule,
      MatIconModule,
      MatChipsModule,
      MatTooltipModule,
      MatTabsModule,
    ],
    declarations: [MselDraftDialogComponent],
    providers: [
      { provide: MAT_DIALOG_DATA, useValue: data },
      { provide: MatDialogRef, useValue: ref.dialogRef },
      { provide: MselBuildService, useValue: buildApi },
      { provide: MselAiBuildService, useValue: { create: run } },
      { provide: SignalRService, useValue: { aiDraftProgress$: progress } },
      { provide: CompetencyFrameworkService, useValue: frameworkApi },
    ],
  });
  await rendered.fixture.whenStable();
  rendered.fixture.detectChanges();
  return {
    ...rendered,
    designMsel,
    createMselFromDesign,
    run,
    progress,
    frameworkApi,
    close: ref.close,
    keydown: ref.keydown,
  };
}

async function draftDesign(design?: () => Observable<unknown>) {
  const rendered = await renderDraftDialog(design);
  const user = userEvent.setup();
  await user.type(
    screen.getByRole('textbox', { name: 'Exercise description' }),
    'A hurricane closes the port.',
  );
  await user.click(screen.getByRole('button', { name: 'Draft' }));
  return { ...rendered, user };
}

// Whole-dialog flows take about 4 s alone, and passed the usual 15 s when CI runners were busy.
vi.setConfig({ testTimeout: 30_000 });

describe('MselDraftDialogComponent', () => {
  /**
   * Verifies: Escape does not close the dialog while the design is being written, which would lose it.
   * Interacts with: CrucibleDialog's Escape handling through MatDialogRef.keydownEvents.
   * Data: a design request that never answers.
   */
  it('keeps the dialog open on Escape while drafting', async () => {
    const drafting = await draftDesign(() => NEVER);
    drafting.keydown.next(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(drafting.close).not.toHaveBeenCalled();
    drafting.fixture.destroy();
  });

  /**
   * Verifies: Draft asks for the design from the description, template and chosen frameworks, and the review opens on the questions, each answer starting as its suggestion.
   * Interacts with: CompetencyFrameworkService.getCompetencyFrameworks, MselBuildService.designMsel, the Questions tab.
   * Data: DCWF chosen; a design with two questions.
   */
  it('drafts the design and asks its questions with suggested answers', async () => {
    const rendered = await renderDraftDialog();
    const user = userEvent.setup();
    await user.click(
      screen.getByRole('combobox', { name: 'Competency frameworks' }),
    );
    await user.click(await screen.findByRole('option', { name: 'DCWF 5.1' }));
    await user.keyboard('{Escape}');
    await user.type(
      screen.getByRole('textbox', { name: 'Exercise description' }),
      'A hurricane closes the port.',
    );
    await user.click(screen.getByRole('button', { name: 'Draft' }));

    expect(rendered.designMsel).toHaveBeenCalledWith(
      expect.objectContaining({
        templateMselId: 'tpl-1',
        prompt: 'A hurricane closes the port.',
        competencyFrameworkIds: ['fw-dcwf'],
      }),
    );
    expect(
      screen.getByRole('tab', { name: 'Questions (2)', selected: true }),
    ).toBeInTheDocument();
    expect(screen.getByText('Sets the stakes')).toBeInTheDocument();
    expect(
      screen.getByRole('textbox', {
        name: 'Should the outage reach the hospital?',
      }),
    ).toHaveValue('Stop at the port');
  });

  /**
   * Verifies: Create MSEL hands the reviewed design, with the planner's answers and an id chosen here, to the build service and
   * closes at once with that id, so the MSEL's page opens while it is created.
   * Interacts with: the Questions and Design tabs, MselAiBuildService.create, MselBuildService.createMselFromDesign.
   * Data: the planner rewrites Q1's answer and renames the exercise; Q2 keeps its suggestion.
   */
  it('creates the MSEL from the reviewed design and starts the build', async () => {
    const { user, createMselFromDesign, run, close } = await draftDesign();
    const answer = screen.getByRole('textbox', {
      name: 'Should the outage reach the hospital?',
    });
    await user.clear(answer);
    await user.type(answer, 'Yes, the hospital loses power');
    await user.click(screen.getByRole('tab', { name: 'Design' }));
    const name = screen.getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Port and hospital');
    await user.click(screen.getByRole('button', { name: 'Create MSEL' }));

    expect(createMselFromDesign).toHaveBeenCalledWith(
      expect.objectContaining({
        templateMselId: 'tpl-1',
        prompt: 'A hurricane closes the port.',
        draft: expect.objectContaining({ name: 'Port and hospital' }),
        answers: [
          {
            question: 'Should the outage reach the hospital?',
            answer: 'Yes, the hospital loses power',
          },
          { question: 'Is the press involved?', answer: 'Yes, from move 1' },
        ],
      }),
    );
    const mselId = run.mock.calls[0][0].mselId;
    expect(mselId).toMatch(/^[0-9a-f-]{36}$/);
    expect(close).toHaveBeenCalledWith(mselId);
  });

  /**
   * Verifies: a changed answer offers its suggestion back.
   * Interacts with: the Questions tab.
   * Data: Q1's answer cleared, then Use it.
   */
  it('puts a suggested answer back', async () => {
    const { user } = await draftDesign();
    const answer = screen.getByRole('textbox', {
      name: 'Should the outage reach the hospital?',
    });
    await user.clear(answer);

    await user.click(screen.getByRole('button', { name: 'Use it' }));

    expect(answer).toHaveValue('Stop at the port');
  });

  /**
   * Verifies: the design's tabs show the objectives, the warnings and planner notes, the moves with their purpose, the teams and organizations, and the cards, and the planner can remove one.
   * Interacts with: the Design, Moves, Teams and organizations and Gallery cards tabs.
   * Data: objective O1, two moves, team BLUE and organization NEWS, one card.
   */
  it('shows the design in tabs and lets the planner change it', async () => {
    const { user, createMselFromDesign } = await draftDesign();

    await user.click(screen.getByRole('tab', { name: 'Design' }));
    expect(screen.getByRole('textbox', { name: 'The problem' })).toHaveValue(
      'The port is closed.',
    );
    expect(screen.getByRole('textbox', { name: 'O1 task' })).toHaveValue(
      'Reopen the port',
    );
    expect(
      screen.getByText('The draft had no Gallery cards.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Assumed a two-hour exercise.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Moves (2)' }));
    expect(screen.getByRole('textbox', { name: 'Move 0 purpose' })).toHaveValue(
      'Make them choose a lead',
    );
    expect(screen.getByRole('textbox', { name: 'Move 1 title' })).toHaveValue(
      'Recovery',
    );

    await user.click(
      screen.getByRole('tab', { name: 'Teams and organizations (2)' }),
    );
    const table = screen.getByRole('table', {
      name: 'Teams and organizations',
    });
    expect(
      within(table).getByRole('textbox', { name: 'BLUE description' }),
    ).toHaveValue('The port operators');
    await user.click(
      within(table).getByRole('button', { name: 'Remove NEWS' }),
    );
    expect(
      within(table).queryByRole('textbox', { name: 'NEWS description' }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Gallery cards (1)' }));
    expect(
      screen.getByRole('textbox', { name: 'Port news description' }),
    ).toHaveValue('What the port says');

    await user.click(screen.getByRole('button', { name: 'Create MSEL' }));
    expect(createMselFromDesign).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({ organizations: [] }),
      }),
    );
  });

  /**
   * Verifies: a competency removed from a team leaves the MSEL's list unless an objective still uses it.
   * Interacts with: the Teams and organizations tab.
   * Data: BLUE has T0175, objective O1 has T0161.
   */
  it('removes a competency the planner rejects everywhere it is no longer used', async () => {
    const { user, createMselFromDesign } = await draftDesign();
    await user.click(
      screen.getByRole('tab', { name: 'Teams and organizations (2)' }),
    );

    await user.click(screen.getByRole('button', { name: 'Remove T0175' }));
    await user.click(screen.getByRole('button', { name: 'Create MSEL' }));

    expect(createMselFromDesign).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({ competencies: ['T0161'] }),
      }),
    );
  });

  /**
   * Verifies: while the design is written the dialog says what it has so far from the streamed answer, and Stop abandons it, keeping the description.
   * Interacts with: SignalRService.aiDraftProgress$, the Stop button.
   * Data: a design that never answers; progress of 2 moves and 1 team.
   */
  it('shows the design being written and stops it', async () => {
    const { user, progress, fixture } = await draftDesign(() => NEVER);

    progress.next({
      operation: 'design',
      characters: 900,
      counts: { moves: 2, teams: 1 },
      done: false,
    });
    fixture.detectChanges();
    expect(screen.getByText('Writing the design.')).toBeInTheDocument();
    expect(screen.getByText(/2 moves, 1 team so far\./)).toBeInTheDocument();
    expect(
      screen.getByText(
        /Stop discards this design; your description and choices stay\./,
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Stop' }));

    expect(screen.queryByText('Writing the design.')).not.toBeInTheDocument();
    expect(
      screen.getByRole('textbox', { name: 'Exercise description' }),
    ).toHaveValue('A hurricane closes the port.');
    expect(screen.getByRole('button', { name: 'Draft' })).toBeEnabled();
  });

  /**
   * Verifies: a design that fails says why, and the planner can draft again.
   * Interacts with: MselBuildService.designMsel.
   * Data: the API answers 500 with a title.
   */
  it('says why a design failed', async () => {
    await draftDesign(() =>
      throwError(() => ({
        error: { title: 'The model declined to write this draft.' },
      })),
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'The model declined to write this draft.',
    );
    expect(screen.getByRole('button', { name: 'Draft' })).toBeEnabled();
  });

  /**
   * Verifies: the design choices go with the draft request; the CITE assessment is offered only for a template that uses CITE.
   * Interacts with: the Design choices section, MselDataService.designMsel.
   * Data: a CITE template; Discussion format, the mission impact matrix, 4 moves, two parallel teams, no profile pages.
   */
  it('sends the design choices with the draft', async () => {
    const { designMsel } = await renderDraftDialog(undefined, [
      { id: 'tpl-1', name: 'Template', useCite: true },
    ]);
    const user = userEvent.setup();

    await user.click(screen.getByText('Design choices (optional)'));
    await user.click(screen.getByRole('combobox', { name: 'Format' }));
    await user.click(
      await screen.findByRole('option', { name: 'Discussion (tabletop)' }),
    );
    await user.click(screen.getByRole('combobox', { name: 'CITE assessment' }));
    await user.click(
      await screen.findByRole('option', {
        name: 'DoD CTT mission impact matrix',
      }),
    );
    await user.type(
      screen.getByRole('spinbutton', { name: 'Number of moves' }),
      '4',
    );
    await user.type(
      screen.getByRole('textbox', { name: 'Participant structure' }),
      'Two parallel teams',
    );
    await user.click(
      screen.getByRole('checkbox', {
        name: 'Add Team Profiles and Organization Profiles pages',
      }),
    );
    await user.type(
      screen.getByRole('textbox', { name: 'Exercise description' }),
      'Cables are cut.',
    );
    await user.click(screen.getByRole('button', { name: 'Draft' }));

    expect(designMsel).toHaveBeenCalledWith(
      expect.objectContaining({
        design: {
          format: 'Discussion',
          citeAssessment: 'MissionImpact',
          moves: 4,
          structure: 'Two parallel teams',
          profilePages: false,
        },
      }),
    );
  });

  /**
   * Verifies: each choice left to the draft shows its default when the dialog opens, as CITE assessment does: Format and
   * Gallery cards read "Let the draft decide", not blank.
   * Interacts with: the Format, Gallery cards and CITE assessment selects.
   * Data: a template with Gallery and CITE.
   */
  it('shows the default of every design choice', async () => {
    await renderDraftDialog(undefined, [
      { id: 'tpl-1', name: 'Template', useCite: true, useGallery: true },
    ]);

    await userEvent
      .setup()
      .click(screen.getByText('Design choices (optional)'));

    expect(screen.getByRole('combobox', { name: 'Format' })).toHaveTextContent(
      'Let the draft decide',
    );
    expect(
      screen.getByRole('combobox', { name: 'Gallery cards' }),
    ).toHaveTextContent('Let the draft decide');
    expect(
      screen.getByRole('combobox', { name: 'CITE assessment' }),
    ).toHaveTextContent('Let the model choose');
  });

  /**
   * Verifies: without CITE on the template there is no CITE assessment to choose.
   * Interacts with: the Design choices section.
   * Data: a template without CITE.
   */
  it('offers no CITE assessment for a template without CITE', async () => {
    await renderDraftDialog();

    await userEvent
      .setup()
      .click(screen.getByText('Design choices (optional)'));

    expect(
      screen.queryByRole('combobox', { name: 'CITE assessment' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'Format' }),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: the assessment is left to the model by default, a template with a scoring model also offers to keep it, and the
   * review says what CITE gets from the model's choice.
   * Interacts with: the CITE assessment select, MselDataService.designMsel, the CITE tasks section.
   * Data: a CITE template with a scoring model; a draft whose model chose questions by move.
   */
  it('lets the model choose the assessment by default and says what CITE gets', async () => {
    const result = designResult();
    result.draft.design = { citeAssessment: 'QuestionsByMove' };
    const { designMsel } = await renderDraftDialog(
      () => of(result),
      [
        {
          id: 'tpl-1',
          name: 'Template',
          useCite: true,
          citeScoringModelId: 'sm-1',
        },
      ],
    );
    const user = userEvent.setup();

    await user.click(screen.getByText('Design choices (optional)'));
    expect(
      screen.getByRole('combobox', { name: 'CITE assessment' }),
    ).toHaveTextContent('Let the model choose');
    await user.click(screen.getByRole('combobox', { name: 'CITE assessment' }));
    expect(
      screen.getByRole('option', { name: "Keep the template's scoring model" }),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('option', { name: 'Let the model choose' }),
    );
    await user.type(
      screen.getByRole('textbox', { name: 'Exercise description' }),
      'Cables are cut.',
    );
    await user.click(screen.getByRole('button', { name: 'Draft' }));

    expect(designMsel).toHaveBeenCalledWith(
      expect.objectContaining({
        design: expect.objectContaining({ citeAssessment: 'Auto' }),
      }),
    );
    await user.click(screen.getByRole('tab', { name: 'Design' }));
    expect(
      screen.getByText(
        /also authors the scoring model "Port closure Questions by Move" in Blueprint/,
      ),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: a Gallery template offers the card groupings and a CITE template offers NCISS, and both go with the draft.
   * Interacts with: the Gallery cards and CITE assessment selects, MselDataService.designMsel.
   * Data: a template with Gallery and CITE; cards by critical infrastructure sector, CISA NCISS.
   */
  it('sends the card grouping and NCISS with the draft', async () => {
    const { designMsel } = await renderDraftDialog(undefined, [
      { id: 'tpl-1', name: 'Template', useCite: true, useGallery: true },
    ]);
    const user = userEvent.setup();

    await user.click(screen.getByText('Design choices (optional)'));
    await user.click(screen.getByRole('combobox', { name: 'Gallery cards' }));
    await user.click(
      await screen.findByRole('option', {
        name: 'By critical infrastructure sector',
      }),
    );
    await user.click(screen.getByRole('combobox', { name: 'CITE assessment' }));
    await user.click(await screen.findByRole('option', { name: 'CISA NCISS' }));
    await user.type(
      screen.getByRole('textbox', { name: 'Exercise description' }),
      'A grid attack.',
    );
    await user.click(screen.getByRole('button', { name: 'Draft' }));

    expect(designMsel).toHaveBeenCalledWith(
      expect.objectContaining({
        design: expect.objectContaining({
          cardGrouping: 'Sectors',
          citeAssessment: 'Nciss',
        }),
      }),
    );
  });

  /**
   * Verifies: with several templates, the Crucible MSEL template is chosen to start with.
   * Interacts with: the Template select.
   * Data: Standard MSEL and Crucible MSEL templates.
   */
  it('starts from the Crucible MSEL template', async () => {
    await renderDraftDialog(undefined, [
      { id: 'tpl-standard', name: 'Standard MSEL' },
      {
        id: 'tpl-crucible',
        name: 'Crucible MSEL',
        useCite: true,
        useGallery: true,
      },
    ]);

    expect(
      screen.getByRole('combobox', { name: 'Template' }),
    ).toHaveTextContent('Crucible MSEL');
  });

  /**
   * Verifies: a Gallery template's article marking is the starting choice, and the planner's choice goes with the design.
   * Interacts with: the Article marking and TLP level selects, MselBuildService.designMsel.
   * Data: a Gallery template marked TLP:AMBER; the planner picks a classification banner with its own text.
   */
  it('starts from the template marking and sends the chosen one', async () => {
    const { designMsel } = await renderDraftDialog(undefined, [
      {
        id: 'tpl-1',
        name: 'Template',
        useGallery: true,
        articleMarking: 'Tlp',
        articleMarkingText: 'AMBER',
      },
    ]);
    const user = userEvent.setup();

    await user.click(screen.getByText('Design choices (optional)'));
    expect(
      screen.getByRole('combobox', { name: 'Article marking' }),
    ).toHaveTextContent('TLP');
    expect(
      screen.getByRole('combobox', { name: 'TLP level' }),
    ).toHaveTextContent('TLP:AMBER');
    await user.click(screen.getByRole('combobox', { name: 'Article marking' }));
    await user.click(
      await screen.findByRole('option', { name: 'Classification banner' }),
    );
    const text = screen.getByRole('textbox', {
      name: 'Classification banner text',
    });
    await user.clear(text);
    await user.type(text, 'UNCLASSIFIED // FOUO');
    await user.type(
      screen.getByRole('textbox', { name: 'Exercise description' }),
      'A grid attack.',
    );
    await user.click(screen.getByRole('button', { name: 'Draft' }));

    expect(designMsel).toHaveBeenCalledWith(
      expect.objectContaining({
        design: expect.objectContaining({
          marking: 'Classification',
          markingText: 'UNCLASSIFIED // FOUO',
        }),
      }),
    );
  });

  /**
   * Verifies: a CITE template's teams show their CITE duties for editing.
   * Interacts with: the Teams and organizations tab, MselBuildService.createMselFromDesign.
   * Data: a CITE template; BLUE's duties edited to Lead and Scribe.
   */
  it('sends the edited CITE duties', async () => {
    const result = designResult();
    result.draft.teams[0].duties = ['Incident Lead'];
    const { createMselFromDesign } = await renderDraftDialog(
      () => of(result),
      [{ id: 'tpl-1', name: 'Template', useCite: true }],
    );
    const user = userEvent.setup();

    await user.type(
      screen.getByRole('textbox', { name: 'Exercise description' }),
      'A grid attack.',
    );
    await user.click(screen.getByRole('button', { name: 'Draft' }));

    await user.click(
      screen.getByRole('tab', { name: 'Teams and organizations (2)' }),
    );
    // the duties are chips: one removed, two added from the input, by Enter and by leaving it
    expect(screen.getByText('Incident Lead')).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Remove duty Incident Lead' }),
    );
    const add = screen.getByRole('textbox', {
      name: 'Add a CITE duty to BLUE',
    });
    await user.type(add, 'Lead{Enter}');
    await user.type(add, 'Scribe');
    await user.tab();
    await user.click(screen.getByRole('button', { name: 'Create MSEL' }));

    expect(createMselFromDesign).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({
          teams: [
            expect.objectContaining({
              shortName: 'BLUE',
              duties: ['Lead', 'Scribe'],
            }),
          ],
        }),
      }),
    );
  });

  /**
   * Verifies: the planner can add to the design as well as remove: an objective numbered after the last, a move half an hour
   * after the last and a day later on the scenario clock, a team and an organization with unique short names, and a card; a move
   * whose start is moved is put in order and the moves renumbered. What was added goes with Create MSEL.
   * Interacts with: the Add buttons on the Design, Moves, Teams and organizations and Gallery cards tabs, MselBuildService.createMselFromDesign.
   * Data: the draft with O1, moves 0 and 1 and BLUE and NEWS; the new move moved to start at 10 minutes.
   */
  it('adds objectives, moves, teams, organizations and cards to the design', async () => {
    const { createMselFromDesign } = await renderDraftDialog(
      () => of(designResult()),
      [{ id: 'tpl-1', name: 'Template', useGallery: true }],
    );
    const user = userEvent.setup();
    await user.type(
      screen.getByRole('textbox', { name: 'Exercise description' }),
      'A grid attack.',
    );
    await user.click(screen.getByRole('button', { name: 'Draft' }));

    await user.click(screen.getByRole('tab', { name: 'Design' }));
    await user.click(screen.getByRole('button', { name: 'Add objective' }));
    await user.type(
      screen.getByRole('textbox', { name: 'O2 task' }),
      'Brief the governor',
    );

    await user.click(screen.getByRole('tab', { name: /^Moves/ }));
    await user.click(screen.getByRole('button', { name: 'Add move' }));
    await user.type(
      screen.getByRole('textbox', { name: 'Move 2 title' }),
      'Restoration',
    );
    const start = screen.getByRole('spinbutton', { name: 'Move 2 starts' });
    await user.clear(start);
    await user.type(start, '10');
    start.dispatchEvent(new Event('change'));

    await user.click(
      screen.getByRole('tab', { name: /^Teams and organizations/ }),
    );
    await user.click(screen.getByRole('button', { name: 'Add team' }));
    await user.click(screen.getByRole('button', { name: 'Add organization' }));
    await user.click(screen.getByRole('tab', { name: /^Gallery cards/ }));
    await user.click(screen.getByRole('button', { name: 'Add card' }));
    await user.click(screen.getByRole('button', { name: 'Create MSEL' }));

    const draft = (
      createMselFromDesign.mock.calls[0] as unknown as [
        { draft: MselDraftResult['draft'] },
      ]
    )[0].draft;
    expect(draft.objectives.map((o) => o.id)).toEqual(['O1', 'O2']);
    expect(draft.objectives[1].task).toBe('Brief the governor');
    // the new move, moved to minute 10, comes between the two and the moves are renumbered
    expect(
      draft.moves.map((m) => [m.moveNumber, m.description, m.startMinutes]),
    ).toEqual([
      [0, 'Landfall', 0],
      [1, 'Restoration', 10],
      [2, 'Recovery', 60],
    ]);
    expect(draft.teams.map((t) => t.shortName)).toEqual(['BLUE', 'TEAM1']);
    expect(draft.organizations.map((o) => o.shortName)).toEqual([
      'NEWS',
      'ORG1',
    ]);
    expect(draft.cards).toHaveLength(2);
  });

  /**
   * Verifies: a move added after a design from the API starts half an hour after the last and plans an average move's injects,
   * though the API writes those numbers as strings.
   * Interacts with: the Add move button on the Moves tab, MselBuildService.createMselFromDesign.
   * Data: moves starting at "0" and "60" with "12" and "10" planned injects, as the API sends them.
   */
  it('adds a move after the last when the API sends its numbers as strings', async () => {
    const result = designResult();
    const asApi = (n: number) => String(n) as unknown as number;
    result.draft.moves = [
      {
        ...result.draft.moves[0],
        startMinutes: asApi(0),
        plannedInjects: asApi(12),
      },
      {
        ...result.draft.moves[1],
        startMinutes: asApi(60),
        plannedInjects: asApi(10),
      },
    ];
    const { createMselFromDesign } = await renderDraftDialog(
      () => of(result),
      [{ id: 'tpl-1', name: 'Template' }],
    );
    const user = userEvent.setup();
    await user.type(
      screen.getByRole('textbox', { name: 'Exercise description' }),
      'A grid attack.',
    );
    await user.click(screen.getByRole('button', { name: 'Draft' }));
    await user.click(screen.getByRole('tab', { name: /^Moves/ }));
    await user.click(screen.getByRole('button', { name: 'Add move' }));
    await user.click(screen.getByRole('button', { name: 'Create MSEL' }));

    const draft = (
      createMselFromDesign.mock.calls[0] as unknown as [
        { draft: MselDraftResult['draft'] },
      ]
    )[0].draft;
    expect(draft.moves[2]).toMatchObject({
      moveNumber: 2,
      startMinutes: 90,
      plannedInjects: 11,
    });
  });

  /**
   * Verifies: a team's competencies are labelled, and one of the chosen frameworks' competencies can be added as well as removed;
   * the MSEL's competencies follow.
   * Interacts with: CompetencyFrameworkService.getCompetencyFramework (stub), the Teams and organizations tab, MselBuildService.createMselFromDesign.
   * Data: the NICE framework chosen; BLUE has T0175; T0200 is added.
   */
  it('adds a competency to a team from the chosen frameworks', async () => {
    const { createMselFromDesign, frameworkApi } = await renderDraftDialog(
      () => of(designResult()),
      [{ id: 'tpl-1', name: 'Template', useCite: true }],
    );
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('combobox', { name: 'Competency frameworks' }),
    );
    await user.click(screen.getByRole('option', { name: 'NICE 2.0.0' }));
    await user.keyboard('{Escape}');
    await user.type(
      screen.getByRole('textbox', { name: 'Exercise description' }),
      'A grid attack.',
    );
    await user.click(screen.getByRole('button', { name: 'Draft' }));
    expect(frameworkApi.getCompetencyFramework).toHaveBeenCalledWith('fw-nice');

    await user.click(
      screen.getByRole('tab', { name: 'Teams and organizations (2)' }),
    );
    expect(screen.getByText('Competencies')).toBeInTheDocument();
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Add a competency to BLUE' }),
      'T0200',
    );
    expect(screen.getByText('T0200')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create MSEL' }));

    expect(createMselFromDesign).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({
          teams: [
            expect.objectContaining({
              shortName: 'BLUE',
              competencies: ['T0175', 'T0200'],
            }),
          ],
          competencies: ['T0161', 'T0175', 'T0200'],
        }),
      }),
    );
  });

  /**
   * Verifies: a template that authors its own scoring model, as the seeded Crucible MSEL does with NCISS, offers to keep it, and the
   * planner's choice to keep it goes with the design.
   * Interacts with: the CITE assessment select, MselBuildService.designMsel.
   * Data: a CITE template with hasScoringModel and no linked model.
   */
  it('offers to keep a template authored scoring model', async () => {
    const { designMsel } = await renderDraftDialog(undefined, [
      {
        id: 'tpl-1',
        name: 'Crucible MSEL',
        useCite: true,
        hasScoringModel: true,
      },
    ]);
    const user = userEvent.setup();

    await user.click(screen.getByText('Design choices (optional)'));
    expect(
      screen.getByRole('combobox', { name: 'CITE assessment' }),
    ).toHaveTextContent('Let the model choose');
    await user.click(screen.getByRole('combobox', { name: 'CITE assessment' }));
    await user.click(
      screen.getByRole('option', { name: "Keep the template's scoring model" }),
    );
    await user.type(
      screen.getByRole('textbox', { name: 'Exercise description' }),
      'Cables are cut.',
    );
    await user.click(screen.getByRole('button', { name: 'Draft' }));

    expect(designMsel).toHaveBeenCalledWith(
      expect.objectContaining({
        design: expect.objectContaining({ citeAssessment: 'Template' }),
      }),
    );
  });

  /**
   * Verifies: the planner's sectors go with the design, the review shows the scenario's sectors, and an organization's sector, size, industry and country can be set.
   * Interacts with: the Critical infrastructure sectors select, the Design and Teams and organizations tabs, MselBuildService.createMselFromDesign.
   * Data: Energy and Water chosen; a design whose scenario names Healthcare; NEWS given a sector, size, industry and country.
   */
  it('sends the sectors and the organization facts', async () => {
    const result = designResult();
    result.draft.scenario.sectors = ['Healthcare and Public Health', 'Energy'];
    const { designMsel, createMselFromDesign } = await renderDraftDialog(() =>
      of(result),
    );
    const user = userEvent.setup();

    await user.click(screen.getByText('Design choices (optional)'));
    await user.click(
      screen.getByRole('combobox', { name: 'Critical infrastructure sectors' }),
    );
    await user.click(await screen.findByRole('option', { name: 'Energy' }));
    await user.click(
      await screen.findByRole('option', {
        name: 'Water and Wastewater Systems',
      }),
    );
    await user.keyboard('{Escape}');
    await user.type(
      screen.getByRole('textbox', { name: 'Exercise description' }),
      'A hurricane closes the port.',
    );
    await user.click(screen.getByRole('button', { name: 'Draft' }));
    expect(designMsel).toHaveBeenCalledWith(
      expect.objectContaining({
        design: expect.objectContaining({
          sectors: ['Energy', 'Water and Wastewater Systems'],
        }),
      }),
    );

    await user.click(screen.getByRole('tab', { name: 'Design' }));
    expect(
      screen.getByText(/Healthcare and Public Health, Energy/),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('tab', { name: 'Teams and organizations (2)' }),
    );
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'NEWS sector' }),
      'Communications',
    );
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'NEWS size' }),
      'Medium',
    );
    await user.type(
      screen.getByRole('textbox', { name: 'NEWS industry' }),
      'Regional newspaper',
    );
    await user.type(
      screen.getByRole('textbox', { name: 'NEWS country' }),
      'Island state',
    );
    expect(
      screen.queryByRole('combobox', { name: 'BLUE sector' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create MSEL' }));

    expect(createMselFromDesign).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({
          organizations: [
            expect.objectContaining({
              shortName: 'NEWS',
              sector: 'Communications',
              size: 'Medium',
              industry: 'Regional newspaper',
              country: 'Island state',
            }),
          ],
        }),
      }),
    );
  });
});
