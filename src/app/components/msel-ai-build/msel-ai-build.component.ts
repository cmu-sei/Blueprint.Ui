// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.

import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, interval, of } from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  filter,
  map,
  skip,
  switchMap,
} from 'rxjs/operators';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { CrucibleDialogService } from '@cmusei/crucible-common';
import {
  MselAiBuild,
  MselAiBuildService,
} from 'src/app/data/msel/msel-ai-build.service';
import {
  MselBuildBuilder,
  MselBuildService,
  MselBuildStatus,
} from 'src/app/generated/blueprint.api';
import { CurrentUserQuery } from 'src/app/data/user/user.query';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';

/**
 * A MSEL being drafted with AI: what is being written now, how long it has run, and Cancel; or, when a build
 * stopped, what is left, with Continue drafting, Finish without them, and Discard draft.
 */
@Component({
  selector: 'app-msel-ai-build',
  templateUrl: './msel-ai-build.component.html',
  styleUrls: ['./msel-ai-build.component.scss'],
  imports: [MatButton, MatIconButton, MatIcon, MatProgressSpinner],
})
export class MselAiBuildComponent {
  private permissionDataService = inject(PermissionDataService);

  // AI is a permission of its own, on top of editing
  canUseAi(): boolean {
    return this.permissionDataService.canUseAi();
  }
  private buildService = inject(MselAiBuildService);
  private api = inject(MselBuildService);
  private dialogService = inject(CrucibleDialogService);
  private destroyRef = inject(DestroyRef);
  private currentUserQuery = inject(CurrentUserQuery);

  readonly mselId = input.required<string>();
  readonly mselName = input<string>('');
  // the MSEL's aiDraftStage: Injects, Articles or Finish while it is not built
  readonly stage = input<string | null | undefined>(undefined);
  readonly canEdit = input<boolean>(false);
  // discarding deletes the MSEL, which only its owners and a caller with EditMsels may do
  readonly canDiscard = input<boolean>(false);
  readonly discard = output<string>();

  readonly build = signal<MselAiBuild | undefined>(undefined);
  // what is left of a build that was not run in this tab, from the API
  readonly saved = signal<MselBuildStatus | undefined>(undefined);
  private readonly now = signal(Date.now());
  // who is building the MSEL in a browser tab, this one or another
  readonly builder = signal<MselBuildBuilder | null>(null);
  // another tab has the build, so this one offers Take over rather than Continue drafting
  readonly buildingElsewhere = computed(
    () => !!this.builder() && !this.build()?.running,
  );

  // a build this tab is running, creating or finished shows; a stopped one shows only while the MSEL is not built, since
  // another tab may have finished it since this one stopped
  readonly visible = computed(() => {
    const build = this.build();
    if (
      build?.running ||
      build?.step === 'createFailed' ||
      build?.step === 'done'
    ) {
      return true;
    }
    const saved = this.saved();
    if (saved && !saved.stage) {
      return false;
    }
    return !!this.stage();
  });
  readonly remaining = computed(() => this.build()?.remaining ?? this.saved());
  readonly left = computed(
    () =>
      (this.remaining()?.injects?.length ?? 0) +
      (this.remaining()?.articles?.length ?? 0) +
      (this.remaining()?.profiles?.length ?? 0),
  );
  // the step's own time, and the whole run's after it once it has more than one step behind it
  readonly elapsed = computed(() => {
    const build = this.build();
    const now = this.now();
    const step = clock(now - (build?.stepStarted ?? build?.started ?? now));
    const total = clock(now - (build?.started ?? now));
    return build &&
      build.stepStarted &&
      build.stepStarted - build.started > 1000
      ? `${step} (${total} in all)`
      : step;
  });

  constructor() {
    toObservable(this.mselId)
      .pipe(
        switchMap((id) => this.buildService.build$(id)),
        takeUntilDestroyed(),
      )
      .subscribe((build) => this.build.set(build));
    toObservable(this.mselId)
      .pipe(
        switchMap((id) => this.buildService.builder$(id)),
        takeUntilDestroyed(),
      )
      .subscribe((builder) => this.builder.set(builder));
    // the clock ticks only while a run is writing, so an idle page has nothing pending
    toObservable(this.build)
      .pipe(
        map((build) => !!build?.running),
        distinctUntilChanged(),
        switchMap((running) => (running ? interval(1000) : EMPTY)),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.now.set(Date.now()));
    // what is left is read when the page opens, and again when the stage changes or a run here stops
    effect(() => {
      const stage = this.stage();
      if (stage && !this.build()?.running) {
        this.loadSaved();
      }
    });
    // another tab that stops building, or finishes, frees the build: what is left is read again, so a build finished
    // there no longer offers Continue drafting or Discard draft here
    toObservable(this.builder)
      .pipe(
        map((builder) => !!builder),
        distinctUntilChanged(),
        filter((building) => !building),
        skip(1),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        if (!this.build()?.running) {
          this.loadSaved();
        }
      });
  }

  get stepLabel(): string {
    switch (this.build()?.step) {
      case 'creating':
        return 'Creating the MSEL';
      case 'claiming':
        return 'Starting';
      case 'injects':
        return 'Outlining the injects, CITE tasks and read-in';
      case 'articles':
        return 'Writing each inject, Gallery article and profile';
      case 'finish':
        return 'Adding the pages, Player applications and CITE';
      default:
        return '';
    }
  }

  // what the model has written so far, from its streamed answer
  get stepDetail(): string {
    const build = this.build();
    if (build?.step === 'injects') {
      const counts = build.counts ?? {};
      // the design planned how many injects; the model's count runs up to about it
      // the plan is the design's estimate; past it, the count says so rather than "55 of about 52"
      const written = counts.injects;
      const injects =
        !build.planned || !written
          ? plural(written, 'inject')
          : written <= build.planned
            ? `${written} of about ${build.planned} injects`
            : `${written} injects (about ${build.planned} planned)`;
      // the move briefings are written first, so they are what shows for the first minutes
      const parts = [
        plural(counts.moves, 'move briefing'),
        injects,
        plural(counts.citeActions, 'CITE task'),
      ].filter((p) => p);
      return parts.length
        ? `${parts.join(', ')} so far.`
        : 'This usually takes a few minutes.';
    }
    if (build?.step === 'articles') {
      const now = build.inProgress
        ? `, ${build.inProgress} being written now`
        : '';
      const last = build.lastDone ? ` Last done: ${build.lastDone}.` : '';
      return `${build.written} of ${build.total} done${now}.${last}`;
    }
    return '';
  }

  get elsewhereText(): string {
    const builder = this.builder();
    return builder?.userId &&
      builder.userId === this.currentUserQuery.getValue()?.id
      ? 'You are building this MSEL with AI in another tab.'
      : `${builder?.userName || 'Someone else'} is building this MSEL with AI.`;
  }

  get stoppedText(): string {
    const stage = this.remaining()?.stage ?? this.stage();
    if (stage === 'Injects') {
      return 'Its injects are not outlined yet.';
    }
    if (stage === 'Articles') {
      const left = this.left();
      return left
        ? `${plural(left, 'inject, article or profile', 'injects, articles and profiles')} still to write, then the pages, Player applications and CITE.`
        : 'The pages, Player applications and CITE are still to add.';
    }
    return '';
  }

  continue() {
    this.buildService.run(this.mselId());
  }

  // builds here, and the tab that has the build stops; what it wrote is kept
  takeOver() {
    this.buildService.run(this.mselId(), true);
  }

  finishNow() {
    this.buildService.finishNow(this.mselId());
  }

  // a create that failed, sent again with the same design
  retryCreate() {
    this.buildService.retryCreate(this.mselId());
  }

  cancel() {
    this.buildService.cancel(this.mselId());
  }

  dismiss() {
    this.buildService.dismiss(this.mselId());
  }

  discardDraft() {
    this.dialogService
      .confirm({
        title: 'Discard draft',
        message: `Delete ${this.mselName() || 'this MSEL'} and everything drafted into it so far?`,
      })
      .afterClosed()
      .pipe(
        filter((confirmed) => !!confirmed),
        // the build may have been finished in another tab since this one stopped: a built MSEL is never discarded here
        switchMap(() =>
          // a status that cannot be read deletes nothing
          this.api
            .getMselBuildStatus(this.mselId())
            .pipe(catchError(() => EMPTY)),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (status) => {
          this.saved.set(status);
          if (!status?.stage) {
            this.buildService.dismiss(this.mselId());
            return;
          }
          this.buildService.cancel(this.mselId());
          this.discard.emit(this.mselId());
        },
      });
  }

  private loadSaved() {
    this.api
      .getMselBuildStatus(this.mselId())
      .pipe(
        catchError(() => of(undefined)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((status) => {
        this.saved.set(status);
        this.buildService.noteBuilder(this.mselId(), status?.builder);
      });
  }
}

function plural(count: number, one: string, many = one + 's'): string {
  return count ? `${count} ${count === 1 ? one : many}` : '';
}

function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, '0')}`;
}
