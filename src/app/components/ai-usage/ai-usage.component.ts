// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.

import { Component, DestroyRef, effect, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DecimalPipe } from '@angular/common';
import { Subscription } from 'rxjs';
import { debounceTime, filter, take } from 'rxjs/operators';
import { SignalRService } from 'src/app/services/signalr.service';
import {
  AiUsageService,
  AiUsageSummary,
} from 'src/app/generated/blueprint.api';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';

/**
 * What building this MSEL with AI used: every call to an AI model, while it was a draft and since, by step, with an
 * estimate of the cost from the prices in effect when each call was made. Shows nothing for a MSEL built without AI.
 */
@Component({
  selector: 'app-ai-usage',
  templateUrl: './ai-usage.component.html',
  styleUrls: ['./ai-usage.component.scss'],
  imports: [DecimalPipe],
})
export class AiUsageComponent {
  private permissionDataService = inject(PermissionDataService);

  // without ViewAICosts the API sends no costs, and the table has no cost column
  canViewAICosts(): boolean {
    return this.permissionDataService.canViewAICosts();
  }
  readonly mselId = input<string>();
  usage: AiUsageSummary;

  private static readonly labels: Record<string, string> = {
    draft: 'Draft MSEL with AI',
    design: 'Design',
    injects: 'Inject outline, CITE tasks and read-in',
    rows: 'Inject text',
    article: 'Gallery articles',
    profile: 'Team and organization profiles',
    value: 'Write with AI',
    assist: 'Ask AI',
    photo: 'News photos',
    image: 'MSEL picture',
    page: 'Pages',
    move: 'Move situations',
    metadata: 'Catalog metadata',
    script: 'Audio scripts',
    audio: 'Audio',
  };

  private aiUsageService = inject(AiUsageService);
  private signalRService = inject(SignalRService);

  constructor() {
    // the Info page renders before its MSEL loads, and keeps this panel when it switches MSEL
    effect(() => {
      const mselId = this.mselId();
      if (mselId) {
        this.load(mselId);
      }
    });
    // each AI call for the MSEL that ends is a call to count, so the table follows a build or an edit as it goes; a burst of
    // calls, such as articles written six at once, is read once
    this.signalRService.aiDraftProgress$
      .pipe(
        filter(
          (progress) =>
            progress.done &&
            !!progress.mselId &&
            progress.mselId === this.mselId(),
        ),
        debounceTime(2000),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe(() => this.load(this.mselId()));
  }

  // the read in flight; a newer one, or one for another MSEL, replaces it, so a late answer never shows over it
  private loading?: Subscription;

  private load(mselId: string) {
    this.loading?.unsubscribe();
    // another MSEL's numbers are not shown while this one's are read
    if (this.usage && this.usage.mselId !== mselId) {
      this.usage = undefined;
    }
    this.loading = this.aiUsageService
      .getMselAiUsage(mselId)
      .pipe(take(1))
      .subscribe({
        // counts can arrive as strings, so each is read as a number before the panel tests or words it
        next: (usage) => {
          if (mselId !== this.mselId()) {
            return;
          }
          const read = usage ? asNumbers(usage) : undefined;
          this.usage = read?.calls > 0 ? read : undefined;
        },
        // usage is extra information; without it the page is the same
        error: () => {
          if (mselId === this.mselId()) {
            this.usage = undefined;
          }
        },
      });
  }

  // a count read as a number, for the singular or plural noun after it
  isOne(count: number | string | null | undefined): boolean {
    return Number(count) === 1;
  }

  label(operation: string): string {
    return AiUsageComponent.labels[operation] ?? operation;
  }

  hasCost(micros: number | null | undefined): boolean {
    return micros !== null && micros !== undefined;
  }

  // the server counts in millionths of a dollar; a planner reads dollars and cents
  dollars(micros: number | null | undefined): string {
    if (!this.hasCost(micros)) {
      return '';
    }
    const value = Number(micros);
    if (value === 0) {
      return '$0.00';
    }
    return value < 10_000
      ? 'under $0.01'
      : `$${(value / 1_000_000).toFixed(2)}`;
  }
}

const COUNTS = [
  'calls',
  'refused',
  'images',
  'characters',
  'inputTokens',
  'outputTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
  'estimatedCostMicros',
] as const;

// each count as a number, the totals and each step's; an estimate that is not there stays null
function asNumbers<T extends object>(value: T): T {
  const read = { ...value } as Record<string, unknown>;
  for (const key of COUNTS) {
    if (read[key] !== null && read[key] !== undefined) {
      read[key] = Number(read[key]);
    }
  }
  if (Array.isArray(read.byOperation)) {
    read.byOperation = (read.byOperation as object[]).map((o) => asNumbers(o));
  }
  return read as T;
}
