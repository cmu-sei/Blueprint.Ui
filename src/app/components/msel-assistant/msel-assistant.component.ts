// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.

import {
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  output,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { take } from 'rxjs/operators';
import { svgImagesToPng } from 'src/app/utilities/svg-to-png';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MselDataService } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import { CardDataService } from 'src/app/data/card/card-data.service';
import { CardTeamDataService } from 'src/app/data/team/card-team-data.service';
import { MselCompetencyDataService } from 'src/app/data/msel-competency/msel-competency-data.service';
import { OrganizationDataService } from 'src/app/data/organization/organization-data.service';
import { TeamCompetencyDataService } from 'src/app/data/team-competency/team-competency-data.service';
import { TeamDataService } from 'src/app/data/team/team-data.service';
import { MoveDataService } from 'src/app/data/move/move-data.service';
import { ScenarioEventDataService } from 'src/app/data/scenario-event/scenario-event-data.service';
import { DataValueDataService } from 'src/app/data/data-value/data-value-data.service';
import { DataFieldDataService } from 'src/app/data/data-field/data-field-data.service';
import { MselTechniqueDataService } from 'src/app/data/msel-technique/msel-technique-data.service';
import { MselPageDataService } from 'src/app/data/msel-page/msel-page-data.service';
import {
  MselAssistMessage,
  MselChange,
  MselChangeResult,
} from 'src/app/generated/blueprint.api';

/** One turn of the conversation, with what the assistant proposed and what came of applying it. */
export interface AssistTurn {
  // the MSEL an assistant's proposals are for
  mselId?: string;
  role: 'planner' | 'assistant';
  text: string;
  question?: string;
  // each change with what it writes, read once when the answer comes, not on every check of the view
  changes?: {
    change: MselChange;
    keep: boolean;
    preview: { label: string; text: string }[];
  }[];
  warnings?: string[];
  results?: MselChangeResult[];
  error?: string;
}

@Component({
  selector: 'app-msel-assistant',
  templateUrl: './msel-assistant.component.html',
  styleUrls: ['./msel-assistant.component.scss'],
  imports: [
    FormsModule,
    MatButton,
    MatIconButton,
    MatCheckbox,
    MatFormField,
    MatLabel,
    MatIcon,
    MatInput,
    MatProgressSpinner,
  ],
})
export class MselAssistantComponent {
  private mselDataService = inject(MselDataService);
  private mselQuery = inject(MselQuery);
  private mselTechniqueDataService = inject(MselTechniqueDataService);
  private teamDataService = inject(TeamDataService);
  private organizationDataService = inject(OrganizationDataService);
  private cardDataService = inject(CardDataService);
  private cardTeamDataService = inject(CardTeamDataService);
  private mselCompetencyDataService = inject(MselCompetencyDataService);
  private teamCompetencyDataService = inject(TeamCompetencyDataService);
  private moveDataService = inject(MoveDataService);
  private scenarioEventDataService = inject(ScenarioEventDataService);
  private dataValueDataService = inject(DataValueDataService);
  private dataFieldDataService = inject(DataFieldDataService);
  private mselPageDataService = inject(MselPageDataService);

  readonly mselId = input.required<string>();
  readonly closePanel = output<void>();

  turns: AssistTurn[] = [];
  prompt = '';
  isAsking = false;
  isApplying = false;
  // the MSEL this conversation is about; the panel stays open when the planner opens another MSEL, so its proposals
  // must not be asked about or applied to that one
  private conversationMselId: string | undefined;
  // the panel was closed: its conversation is gone, but an apply still in flight was saved
  private closed = false;

  constructor() {
    // a panel that is closed shows no more answers: they belong to a conversation that is gone
    inject(DestroyRef).onDestroy(() => {
      this.closed = true;
      this.turns = [];
    });
    effect(() => {
      const mselId = this.mselId();
      if (mselId !== this.conversationMselId) {
        this.conversationMselId = mselId;
        this.turns = [];
        this.prompt = '';
        this.isAsking = false;
        this.isApplying = false;
      }
    });
  }

  readonly examples = [
    'Add a CERT team and a legal team, each with its own Gallery card',
    'Give BLUE the Cyber Defense Analyst work role',
    'Add the national cyber agency and two news outlets as organizations',
    'Add a move where a partner nation leaks the patch early, with three injects',
    'Make the injects in move 2 more urgent',
  ];

  get canAsk(): boolean {
    return !!this.prompt.trim() && !this.isAsking && !this.isApplying;
  }

  ask(text = this.prompt) {
    text = text.trim();
    if (!text || this.isAsking) {
      return;
    }
    const history: MselAssistMessage[] = this.turns.map((t) => ({
      role: t.role,
      text:
        t.role === 'assistant'
          ? [t.text, t.question].filter(Boolean).join(' ')
          : t.text,
    }));
    this.turns.push({ role: 'planner', text });
    this.prompt = '';
    this.isAsking = true;
    const mselId = this.mselId();
    const turns = this.turns;
    this.mselDataService
      .askAssistant(mselId, { prompt: text, history })
      .pipe(take(1))
      .subscribe({
        next: (result) => {
          // an answer for a MSEL the planner has since left belongs to a conversation that is gone
          if (this.turns !== turns) {
            return;
          }
          this.turns.push({
            mselId,
            role: 'assistant',
            text: result.reply || '',
            question: result.question || undefined,
            changes: (result.changes ?? []).map((change) => ({
              change,
              keep: true,
              preview: this.preview(change),
            })),
            warnings: result.warnings ?? [],
          });
          this.isAsking = false;
        },
        error: (err) => {
          if (this.turns !== turns) {
            return;
          }
          this.turns.push({
            role: 'assistant',
            text: '',
            error: this.getErrorMessage(err, 'The request failed.'),
          });
          this.isAsking = false;
        },
      });
  }

  // each value the change writes, as plain text: an article or page is read before it replaces the one there
  preview(change: MselChange): { label: string; text: string }[] {
    const parts: { label: string; text: string }[] = [];
    const add = (label: string, value: string | null | undefined) => {
      const text = plainText(value);
      if (text) {
        parts.push({ label, text });
      }
    };
    add('Description', change.description);
    add('Summary', change.summary);
    add('Situation', change.situation);
    add('Content', change.content);
    for (const [column, value] of Object.entries(change.values ?? {})) {
      add(column, value);
    }
    return parts;
  }

  keptChanges(turn: AssistTurn): MselChange[] {
    return (turn.changes ?? []).filter((c) => c.keep).map((c) => c.change);
  }

  // drawn on a canvas in the browser; tests give their own
  toPng = svgImagesToPng;

  async apply(turn: AssistTurn) {
    const changes = this.keptChanges(turn);
    const mselId = turn.mselId;
    if (!changes.length || this.isApplying || mselId !== this.mselId()) {
      return;
    }
    this.isApplying = true;
    // the conversation this apply belongs to; once the planner opens another MSEL it is gone, and so is its busy flag
    const turns = this.turns;
    // an article's SVG graphics become PNG, which Blueprint's own views show
    for (const change of changes) {
      for (const [column, value] of Object.entries(change.values ?? {})) {
        change.values[column] = await this.toPng(value);
      }
    }
    // the planner may have opened another MSEL while the graphics were drawn
    if (this.turns !== turns) {
      return;
    }
    this.mselDataService
      .applyAssistantChanges(mselId, { changes })
      .pipe(take(1))
      .subscribe({
        next: (result) => {
          turn.results = result.results ?? [];
          // an answer for a MSEL the planner has left loads nothing into the stores the open MSEL shows; one that comes
          // after the panel closed still reloads the MSEL it changed while that MSEL is the one open, or its tabs would
          // show what was there before the apply
          if (this.turns !== turns) {
            if (this.closed && this.mselQuery.getActiveId() === mselId) {
              this.reload(mselId, changes);
            }
            return;
          }
          this.isApplying = false;
          this.reload(mselId, changes);
        },
        error: (err) => {
          if (this.turns !== turns) {
            return;
          }
          turn.error = this.getErrorMessage(
            err,
            'The changes could not be applied.',
          );
          this.isApplying = false;
        },
      });
  }

  // the lists the changes touch, so every tab shows them without a page refresh
  private reload(mselId: string, changes: MselChange[]) {
    // an integration turned on shows on the Info tab and in the rail
    this.mselDataService.loadById(mselId);
    this.teamDataService.loadByMsel(mselId);
    this.organizationDataService.loadByMsel(mselId);
    this.cardDataService.loadByMsel(mselId);
    this.cardTeamDataService.getCardTeamsFromApi(mselId);
    this.moveDataService.loadByMsel(mselId);
    // a column added or changed comes before the values written to it
    this.dataFieldDataService.loadByMsel(mselId);
    this.scenarioEventDataService.loadByMsel(mselId);
    this.dataValueDataService.loadByMsel(mselId);
    this.mselCompetencyDataService.loadByMsel(mselId);
    this.teamCompetencyDataService.loadByMsel(mselId);
    // techniques added, or a column turned into a technique column, show on the Techniques tab
    this.mselTechniqueDataService.loadByMsel(mselId);
    // pages added or rewritten, and a scoring model authored, show on the Info and Scoring Model tabs
    this.mselPageDataService.loadByMsel(mselId);
    // networks and hosts are not in a store, so the Networks tab is told to load them again
    if (
      changes.some(
        (c) => c.op?.startsWith('network.') || c.op?.startsWith('host.'),
      )
    ) {
      this.mselDataService.rangeChanged$.next(mselId);
    }
    // only a change that can author the scoring model reloads it, since reloading drops an editor's unsaved edits
    if (changes.some((c) => c.op === 'integration.add' || !!c.preset)) {
      this.mselDataService.scoringModelChanged$.next(mselId);
    }
  }

  onKeydown(event: KeyboardEvent) {
    // Enter sends; Shift+Enter starts a new line
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (this.canAsk) {
        this.ask();
      }
    }
  }

  private getErrorMessage(err: any, fallback: string): string {
    if (err instanceof HttpErrorResponse && err.status === 0) {
      return 'The API could not be reached.';
    }
    const title = err?.error?.title;
    const detail = err?.error?.detail;
    if (title) {
      return detail ? `${title} ${detail}` : title;
    }
    return err?.error?.message || err?.message || fallback;
  }
}

// the text an HTML value shows, read by the browser's parser and never put into the page as HTML
function plainText(value: string | null | undefined): string {
  if (!value?.trim()) {
    return '';
  }
  const template = document.createElement('template');
  // a block's end is a space between it and the next, as the page shows them apart
  template.innerHTML = value.replace(
    /<\/(p|h[1-6]|li|div|tr|td|th|blockquote)>|<br\s*\/?>/gi,
    '$& ',
  );
  template.content
    .querySelectorAll('script, style')
    .forEach((element) => element.remove());
  return (template.content.textContent ?? '').replace(/\s+/g, ' ').trim();
}
