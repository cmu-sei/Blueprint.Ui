// Copyright 2024 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.
import {
  Component,
  DoCheck,
  ErrorHandler,
  OnDestroy,
  HostListener,
  inject,
  input,
} from '@angular/core';
import {
  Subject,
  Subscription,
  Observable,
  forkJoin,
  fromEvent,
  merge,
  of,
} from 'rxjs';
import {
  takeUntil,
  debounceTime,
  distinctUntilChanged,
  mergeMap,
  delay,
  take,
  map,
  catchError,
} from 'rxjs/operators';
import { Sort, MatSort, MatSortHeader } from '@angular/material/sort';
import { HttpClient } from '@angular/common/http';
import { ComnSettingsService, Theme } from '@cmusei/crucible-common';
import {
  Card,
  CiteTeamResponses,
  CiteTeamResponsesStatus,
  Competency,
  CompetencyAssertion,
  CompetencyFramework,
  DataField,
  DataValue,
  Move,
  MselCompetency,
  Organization,
  ProficiencyLevel,
  ProficiencyScale,
  ScenarioEvent,
  Team,
  TeamCompetency,
  User,
} from 'src/app/generated/blueprint.api';
import { MselDataService, MselPlus } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import { DataFieldQuery } from 'src/app/data/data-field/data-field.query';
import { DataValueQuery } from 'src/app/data/data-value/data-value.query';
import { DataValueDataService } from 'src/app/data/data-value/data-value-data.service';
import { MoveQuery } from 'src/app/data/move/move.query';
import { CardQuery } from 'src/app/data/card/card.query';
import { OrganizationQuery } from 'src/app/data/organization/organization.query';
import { TeamQuery } from 'src/app/data/team/team.query';
import { UserMselRoleQuery } from 'src/app/data/user-msel-role/user-msel-role.query';
import { UserTeamRoleQuery } from 'src/app/data/user-team-role/user-team-role.query';
import { MselCompetencyQuery } from 'src/app/data/msel-competency/msel-competency.query';
import { MselCompetencyDataService } from 'src/app/data/msel-competency/msel-competency-data.service';
import { TeamCompetencyQuery } from 'src/app/data/team-competency/team-competency.query';
import { TeamCompetencyDataService } from 'src/app/data/team-competency/team-competency-data.service';
import {
  CiteService,
  CompetencyFrameworkService,
  ProficiencyScaleService,
} from 'src/app/generated/blueprint.api/api/api';
import {
  DataValuePlus,
  ScenarioEventDataService,
  ScenarioEventView,
  ScenarioEventViewIndexing,
} from 'src/app/data/scenario-event/scenario-event-data.service';
import { ScenarioEventQuery } from 'src/app/data/scenario-event/scenario-event.query';
import { UIDataService } from 'src/app/data/ui/ui-data.service';
import { Router } from '@angular/router';
import { getTimezoneAbbr } from 'src/app/utilities/timezone-abbr';
import { MatIcon } from '@angular/material/icon';
import {
  MatFormField,
  MatLabel,
  MatInput,
  MatSuffix,
} from '@angular/material/input';
import { FormsModule } from '@angular/forms';
import { MatIconButton, MatButton } from '@angular/material/button';
import { MatSelect, MatSelectTrigger } from '@angular/material/select';
import { MatOption } from '@angular/material/autocomplete';
import { MatProgressBar } from '@angular/material/progress-bar';
import { DatePipe, DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { TimezoneAbbrPipe } from 'src/app/utilities/timezone-abbr';
import { MselImageDataService } from 'src/app/data/msel/msel-image-data.service';
import {
  formatPrintDuration,
  plainText,
  printFooterCss,
} from 'src/app/utilities/print-report';
import { MatTooltip } from '@angular/material/tooltip';
import { CdkTextareaAutosize } from '@angular/cdk/text-field';
import { DurationViewComponent } from '../shared/duration-view/duration-view.component';
import { DataValueComponent } from '../data-value/data-value.component';
import { CardEditDialogComponent } from '../card-edit-dialog/card-edit-dialog.component';
import { TeamResponsesComponent } from '../team-responses/team-responses.component';
import {
  agentIdentityKey,
  agentName,
  isAnonymousActor,
  isAnonymousAgentObject,
  XApiAgent,
} from 'src/app/utilities/xapi-agent';

/** A team's CITE answers for one move, as the Team Responses panel shows them. */
export interface TeamResponsesState {
  teamId: string;
  moveNumber: number;
  loading: boolean;
  error: string | null;
  responses: CiteTeamResponses | null;
  /** When the last read finished, in ms since the epoch; 0 before the first one. */
  fetchedAt: number;
}

/**
 * How long a team's answers or non-answer stay fresh. Teams keep submitting
 * during a move, so a panel shown again after this re-reads them.
 */
export const TEAM_RESPONSES_STALE_MS = 60_000;

/** Statuses that say what the team answered, as opposed to why there is nothing to read. */
const SETTLED_TEAM_RESPONSE_STATUSES: ReadonlySet<CiteTeamResponsesStatus> =
  new Set([
    CiteTeamResponsesStatus.Answered,
    CiteTeamResponsesStatus.NotAnswered,
  ]);

export interface XApiStatement {
  id?: string;
  actor?: XApiAgent;
  verb?: { id?: string; display?: { 'en-US'?: string } };
  /** An activity, or an Agent or Group when the statement is about a person or a team. */
  object?: XApiAgent & {
    id?: string;
    definition?: {
      name?: { 'en-US'?: string };
      type?: string;
      extensions?: Record<string, any>;
    };
  };
  result?: {
    score?: { raw?: number; scaled?: number; min?: number; max?: number };
    completion?: boolean;
    success?: boolean;
    response?: string;
  };
  timestamp?: string;
  context?: {
    team?: { name?: string; account?: { name?: string } };
    /** The assessor, on an assertion whose actor is the learner assessed. */
    instructor?: XApiAgent;
    platform?: string;
    extensions?: Record<string, any>;
    contextActivities?: {
      grouping?: {
        id?: string;
        definition?: { name?: { 'en-US'?: string }; type?: string };
      }[];
      other?: {
        id?: string;
        definition?: { name?: { 'en-US'?: string }; type?: string };
      }[];
    };
  };
}

/** An assessor's competency assertion as read from its xAPI statement. */
export interface AssessmentAssertion {
  // a scenario event id, 'move-N' or 'group-N-M', as the view keys its ratings
  contextKey: string;
  competency: Competency;
  teamId: string;
  // the member assessed; both empty on an assertion that names none (one made before assertions were per member,
  // or one whose names the API removed)
  learnerId: string;
  learnerName: string;
  scoreRaw: number | null;
  comment: string;
  assessor: string;
  timestamp: string;
}

/** A member of the assessed team, and why they cannot be rated, if they cannot. */
export interface AssessableMember {
  id: string;
  name: string;
  /** 'you' for the assessor, 'observer' for an observer, null when the member can be rated. */
  ineligibleReason: 'you' | 'observer' | null;
}

/** A team's members as Assess Team offers them. */
interface AssessableTeam {
  members: AssessableMember[];
  eligibleIds: string[];
}

/** The latest rating a member was given for a competency in a context. */
interface MemberRating {
  name: string;
  levelId: string;
  time: number;
}

/** One rating in the report, and every member it was given to. */
interface ReportAssertion extends AssessmentAssertion {
  learners: { id: string; name: string }[];
}

/** One competency rating on a row of a team's table: "T-1 Expert", and the assessor's comment if there is one. */
export interface AssessmentRating {
  competency: Competency;
  level: string;
  /** The members it was given to, when that is not the whole team; '' otherwise. */
  members: string;
  comment: string;
}

/** An inject a team was assessed on (or a move or group assessed as a whole), as one row of its table. */
export interface AssessmentReportRow {
  key: string;
  kind: 'event' | 'group' | 'move';
  title: string;
  deltaSeconds: number;
  ratings: AssessmentRating[];
}

/** A team's page of the printed report, and its row of the team summary. */
export interface AssessmentReportTeam {
  teamId: string;
  name: string;
  rows: AssessmentReportRow[];
  assessedInjectCount: number;
  // the titles of the injects with competencies the team could be assessed on but was not
  notAssessed: string[];
  // per level, in the report's level order
  levelCounts: number[];
}

/** A row of a results table: an objective or a competency, the injects that exercise it, and how it was rated. */
export interface AssessmentMeasureRow {
  code: string;
  name: string;
  injects: number;
  assessed: number;
  // per level, in the report's level order, across all teams
  levelCounts: number[];
}

/** The printed assessment report: purpose and results first, then a page per team. */
export interface AssessmentReport {
  // the data field whose values are the injects' objectives, when the MSEL has one
  objectiveField: string | null;
  objectives: AssessmentMeasureRow[];
  competencies: AssessmentMeasureRow[];
  // the proficiency levels (and any score matching none) the counts are in
  levels: string[];
  teams: AssessmentReportTeam[];
  assessors: string[];
  injectCount: number;
  statementsUnavailable: boolean;
}

/** How the xAPI Evidence lists collapse repeated statements. */
export type StatementGrouping = 'user' | 'team' | 'off';

/** Repeated statements shown as one row; a group of one is a plain statement row. */
export interface StatementGroup {
  key: string;
  /** In time order, oldest first. */
  statements: XApiStatement[];
  /** Timestamp of the group's newest statement, which places the group in the list. */
  newest: string;
  /** First statement's time, and the last one's ('' when the same minute; only the time on the same day). */
  timeStart: string;
  timeEnd: string;
  actorLabel: string;
  objectLabel: string;
}

/** One row of a statement list: a group header, or a statement (alone, or inside an expanded group). */
export interface StatementListItem {
  key: string;
  group?: StatementGroup;
  stmt?: XApiStatement;
  member?: boolean;
  /** A statement row's actor and object columns, worked out once when the list is built. */
  actorLabel?: string;
  objectLabel?: string;
}

interface StatementListCacheEntry {
  deps: unknown[];
  filtered: XApiStatement[];
  groups: StatementGroup[];
  items: StatementListItem[];
  itemsVersion: number;
}

/**
 * The statements of the MSEL's current session: those from its latest Blueprint launch on, or all of them when it was
 * never launched.
 */
export function currentSession(statements: XApiStatement[]): XApiStatement[] {
  let launchTimestamp = '';
  for (const stmt of statements) {
    const verb = stmt.verb?.id || '';
    const platform = (stmt.context?.platform || '').toLowerCase();
    if (
      platform === 'blueprint' &&
      verb.endsWith('/launched') &&
      (stmt.timestamp || '') > launchTimestamp
    ) {
      launchTimestamp = stmt.timestamp || '';
    }
  }
  return launchTimestamp
    ? statements.filter((s) => (s.timestamp || '') >= launchTimestamp)
    : statements;
}

@Component({
  selector: 'app-assessor-view',
  templateUrl: './assessor-view.component.html',
  styleUrls: ['./assessor-view.component.scss'],
  imports: [
    MatIcon,
    MatSort,
    MatFormField,
    MatLabel,
    MatInput,
    FormsModule,
    MatIconButton,
    MatSuffix,
    MatSelect,
    MatSelectTrigger,
    MatOption,
    MatSortHeader,
    MatProgressBar,
    NgTemplateOutlet,
    MatTooltip,
    MatButton,
    CdkTextareaAutosize,
    DurationViewComponent,
    DataValueComponent,
    CardEditDialogComponent,
    TeamResponsesComponent,
    DatePipe,
    TimezoneAbbrPipe,
  ],
})
export class AssessorViewComponent
  implements DoCheck, OnDestroy, ScenarioEventView
{
  private mselQuery = inject(MselQuery);
  private dataFieldQuery = inject(DataFieldQuery);
  private dataValueQuery = inject(DataValueQuery);
  private dataValueDataService = inject(DataValueDataService);
  private moveQuery = inject(MoveQuery);
  private cardQuery = inject(CardQuery);
  private organizationQuery = inject(OrganizationQuery);
  private teamQuery = inject(TeamQuery);
  private scenarioEventDataService = inject(ScenarioEventDataService);
  private scenarioEventQuery = inject(ScenarioEventQuery);
  private uiDataService = inject(UIDataService);
  private router = inject(Router);
  private http = inject(HttpClient);
  private settingsService = inject(ComnSettingsService);
  private mselCompetencyQuery = inject(MselCompetencyQuery);
  private mselCompetencyDataService = inject(MselCompetencyDataService);
  private userTeamRoleQuery = inject(UserTeamRoleQuery);
  private userMselRoleQuery = inject(UserMselRoleQuery);
  private errorHandler = inject(ErrorHandler);
  private teamCompetencyQuery = inject(TeamCompetencyQuery);
  private teamCompetencyDataService = inject(TeamCompetencyDataService);
  private competencyFrameworkService = inject(CompetencyFrameworkService);
  private proficiencyScaleService = inject(ProficiencyScaleService);
  private mselImageDataService = inject(MselImageDataService);
  private citeService = inject(CiteService);

  readonly loggedInUserId = input<string>(undefined);
  readonly userTheme = input<Theme>(undefined);
  readonly canEditCheckboxes = input(false);
  // On the standalone assessor page there is no Data Fields tab beside this view,
  // so the empty state says where the fields are chosen instead of pointing at the tab.
  readonly standalone = input(false);
  readonly canChooseFields = input(false);
  msel = new MselPlus();

  // ScenarioEventView fields
  mselScenarioEvents: ScenarioEvent[] = [];
  filterString = '';
  sort: Sort = { active: '', direction: '' };
  displayedScenarioEvents: ScenarioEvent[] = [];
  assessorDataFields: DataField[] = [];
  dataValues: DataValue[] = [];
  cardList: Card[] = [];
  mselUsers: User[] = [];
  viewIndex = new ScenarioEventViewIndexing();

  moveList: Move[] = [];
  teamList: Team[] = [];
  organizationList: Organization[] = [];
  moveAndGroupNumbers: Record<string, number[]>[] = [];
  blankDataValue = {
    id: '',
    scenarioEventId: '',
    dataFieldId: '',
    value: '',
    valueArray: [],
  } as DataValuePlus;
  darkThemeTint = this.settingsService.settings.DarkThemeTint
    ? this.settingsService.settings.DarkThemeTint
    : 0.7;
  lightThemeTint = this.settingsService.settings.LightThemeTint
    ? this.settingsService.settings.LightThemeTint
    : 0.4;

  private static FILTERABLE_TYPES = new Set([
    'Organization',
    'Team',
    'TeamsMultiple',
    'Status',
    'Card',
    'SourceType',
    'Move',
    'IntegrationTarget',
    'Checkbox',
    'Competency',
  ]);

  sortableDataTypes = this.scenarioEventDataService.sortableDataTypes;
  showRealTime = false;
  showSearch = false;
  selectedMoveNumber: number | null = null;
  topFieldFilters = new Map<string, string[]>();
  sectionTeamFilter = new Map<string, string[]>();
  sectionSourceFilter = new Map<string, string[]>();
  sectionVerbFilter = new Map<string, string[]>();
  sectionTeamInitialized = new Set<string>();
  availableVerbs: string[] = [];
  filterChange = new Subject<string>();
  private subscription: Subscription;
  expandedEventIds = new Set<string>();
  expandedMoveNumbers = new Set<number>();
  expandedGroupKeys = new Set<string>();
  eventStatements: Map<string, XApiStatement[]> = new Map();
  moveStatements: Map<number, XApiStatement[]> = new Map();
  groupStatements: Map<string, XApiStatement[]> = new Map();
  loadingStatements: Set<string> = new Set();

  // Statement grouping. The saved choice is kept while User isn't offered, so it comes back
  // on a MSEL whose statements carry names.
  private savedStatementGrouping: StatementGrouping = 'team';
  userGroupingAvailable = false;
  private expandedStatementGroups = new Set<string>();
  // Per section, bumped when one of its groups opens or closes, so only that section's rows are rebuilt.
  private statementGroupExpansionVersions = new Map<string, number>();
  // Filtered and grouped statement lists per section (move-N, group-N-M, event-<id>), rebuilt
  // only when the section's statements, filters or the grouping change, not per change detection.
  private statementListCache = new Map<string, StatementListCacheEntry>();
  private static EMPTY_STATEMENTS: XApiStatement[] = [];

  // Competency assessment
  mselCompetencies: MselCompetency[] = [];
  teamCompetencies: TeamCompetency[] = [];
  proficiencyScale: ProficiencyScale | null = null;
  /** Whether the proficiency scale has been read, or there is none to read: the report counts ratings by its levels. */
  private proficiencyScaleSettled = false;
  /** Counts the scale reads begun or abandoned, so an answer for a MSEL since left is dropped. */
  private proficiencyScaleRead = 0;
  proficiencyLevels: ProficiencyLevel[] = [];
  eventRatings = new Map<
    string,
    Map<string, { levelId: string; comment: string }>
  >();
  submittedAssertions = new Set<string>();
  submittingAssertions = new Set<string>();
  assertionTeam = new Map<string, string>();
  /**
   * Where each context's Assess Team came from:
   * - picked: chosen by hand (None included), or a rating was started under it. Nothing else
   *   changes it, so a draft rating is never hidden behind another team.
   * - filter: the one team the evidence Team filter names. It follows the filter, and is
   *   cleared when the filter no longer names exactly one team that Assess Team offers.
   * - assertion: the team of an assertion already submitted for the context. An evidence
   *   filter change replaces it; loading statements never replaces picked or filter.
   */
  private assertionTeamSource = new Map<
    string,
    'picked' | 'filter' | 'assertion'
  >();
  // Contexts whose filter preselect is up to date with the filter, the teams and the competencies.
  private assertionTeamPreselected = new Set<string>();
  // The members a rating goes to, keyed like eventRatings (context::team), once the assessor narrows them.
  // No entry means every member who can be rated.
  private assertionMembers = new Map<string, string[]>();
  // Who holds each submitted rating, keyed like submittedAssertions, then by user id.
  private memberRatings = new Map<string, Map<string, MemberRating>>();
  // Each team's members and who of them can be rated, rebuilt after the teams or the roles change. The
  // Members select is bound to the arrays in it, so they must stay the same between changes.
  private assessableTeams = new Map<string, AssessableTeam>();

  // Team Responses: each team's CITE answers, keyed by team and move
  private teamResponses = new Map<string, TeamResponsesState>();
  private teamResponseLoads = new Map<string, Subscription>();
  /** The team|move keys whose panel was on screen at the last check. */
  private shownTeamResponses = new Set<string>();
  private document = inject(DOCUMENT);

  // Precomputed competency caches — rebuilt on data change, not per change detection
  private baseEventCompetencies = new Map<string, Competency[]>();
  private baseMoveCompetencies = new Map<number, Competency[]>();
  private baseGroupCompetencies = new Map<string, Competency[]>();
  private teamCompIdSets = new Map<string, Set<string>>();
  private statementSectionsCache = new Map<
    string,
    { key: string; value: any; preview: string }[]
  >();
  private competencyFrameworkCache = new Map<string, CompetencyFramework>();
  private competencyTypeCache = new Map<string, string>();

  private apiUrl: string;
  private unsubscribe$ = new Subject();

  constructor() {
    this.apiUrl = this.settingsService.settings.ApiUrl;
    this.showRealTime = this.uiDataService.useRealTime();
    const savedGrouping = this.uiDataService.getStatementGrouping();
    if (
      savedGrouping === 'user' ||
      savedGrouping === 'team' ||
      savedGrouping === 'off'
    ) {
      this.savedStatementGrouping = savedGrouping;
    }

    // Coming back to the tab re-reads the stale answers on screen
    fromEvent(this.document, 'visibilitychange')
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe(() => {
        if (this.document.visibilityState === 'visible') {
          this.revalidateTeamResponses();
        }
      });

    (this.mselQuery.selectActive() as Observable<MselPlus>)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((msel) => {
        if (msel) {
          const mselChanged = this.msel.id !== msel.id;
          const hidingChanged =
            !mselChanged &&
            !!this.msel.hideNamesOnAssessorView !==
              !!msel.hideNamesOnAssessorView;
          this.msel = { ...msel } as MselPlus;
          if (mselChanged) {
            this.resetTeamResponses();
            this.resetAssertionTeams();
            // another MSEL's competencies may use another scale: it is read again with them
            this.proficiencyScale = null;
            this.proficiencyLevels = [];
            this.proficiencyScaleSettled = false;
            this.proficiencyScaleRead++;
          }
          if (hidingChanged) {
            this.namesSettingChanges++;
            this.reloadStatements();
          }
          if (mselChanged && msel.id) {
            this.mselCompetencyDataService.loadByMsel(msel.id);
            this.teamCompetencyDataService.loadByMsel(msel.id);
          }
        }
      });

    this.dataFieldQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((dataFields) => {
        this.allDataFields = dataFields;
        this.competencyFieldIds = dataFields
          .filter((df) => df.dataType?.toString() === 'Competency')
          .map((df) => df.id);
        this.rebuildCompetencyCaches();
        this.assessorDataFields = dataFields
          .filter((df) => df.isAssessorVisible)
          .sort((a, b) => (+a.displayOrder > +b.displayOrder ? 1 : -1));
        this.scenarioEventDataService.updateScenarioEventViewDataFields(this);
        this.scenarioEventDataService.updateScenarioEventViewDataValues(this);
        this.scenarioEventDataService.updateScenarioEventViewDisplayedEvents(
          this,
        );
        this.redistributeStatementsIfLoaded();
      });

    this.dataValueQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((dataValues) => {
        this.dataValues = [];
        dataValues.forEach((dv) => {
          this.dataValues.push({ ...dv });
        });
        this.scenarioEventDataService.updateScenarioEventViewDataValues(this);
        this.scenarioEventDataService.updateScenarioEventViewDisplayedEvents(
          this,
        );
        this.rebuildCompetencyCaches();
        this.redistributeStatementsIfLoaded();
      });

    this.scenarioEventQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((scenarioEvents) => {
        this.scenarioEventDataService.refreshScenarioEventViewEvents(
          this,
          scenarioEvents,
        );
        if (scenarioEvents && scenarioEvents.length > 0) {
          this.moveAndGroupNumbers =
            this.scenarioEventDataService.getMoveAndGroupNumbers(
              this.mselScenarioEvents,
              this.moveList,
            );
          this.scenarioEventDataService.updateScenarioEventViewDisplayedEvents(
            this,
          );
          this.rebuildCompetencyCaches();
        }
        this.redistributeStatementsIfLoaded();
      });

    this.cardQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((cards) => {
        this.cardList = cards;
        this.scenarioEventDataService.updateScenarioEventViewCards(this);
        this.redistributeStatementsIfLoaded();
      });
    this.scenarioEventDataService.updateScenarioEventViewDisplayedEvents(this);

    this.moveQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((moves) => {
        this.moveList = moves.sort((a, b) =>
          +a.moveNumber < +b.moveNumber ? -1 : 1,
        );
        this.moveAndGroupNumbers =
          this.scenarioEventDataService.getMoveAndGroupNumbers(
            this.mselScenarioEvents,
            this.moveList,
          );
        this.rebuildCompetencyCaches();
        this.redistributeStatementsIfLoaded();
      });

    this.organizationQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((organizations) => {
        this.organizationList = organizations.filter(
          (org) => !org.isTemplate && org.mselId === this.msel.id,
        );
      });

    this.teamQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((teams) => {
        this.teamList = teams;
        this.assertionTeamPreselected.clear();
        this.assessableTeams.clear();
      });

    // Both kinds of role can make a member an observer, who is not assessed.
    merge(
      this.userTeamRoleQuery.selectAll(),
      this.userMselRoleQuery.selectAll(),
    )
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe(() => this.assessableTeams.clear());

    this.mselCompetencyQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((mcs) => {
        this.mselCompetencies = mcs;
        this.loadProficiencyScale();
        this.loadCompetencyFrameworks();
        this.rebuildCompetencyCaches();
      });

    this.teamCompetencyQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((tcs) => {
        this.teamCompetencies = tcs;
        this.rebuildTeamCompIdSets();
      });

    this.subscription = this.filterChange
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        mergeMap((search) => of(search).pipe(delay(250))),
      )
      .subscribe((event) => {
        this.applyFilter(this.filterString);
      });
  }

  // ScenarioEventView interface
  get dataFields(): DataField[] {
    return this.assessorDataFields;
  }

  get userList(): User[] {
    return this.mselUsers;
  }

  get showHiddenEvents(): boolean {
    return false;
  }

  getDataValue(
    scenarioEvent: ScenarioEvent,
    dataFieldName: string,
  ): DataValuePlus {
    if (!(this.msel && scenarioEvent && scenarioEvent.id)) {
      return this.blankDataValue;
    }
    return this.scenarioEventDataService.getDataValueFromView(
      this,
      scenarioEvent,
      dataFieldName,
    );
  }

  getSortedOrganizationOptions(): string[] {
    let orgs: string[] = [];
    this.organizationList.forEach((o) => {
      orgs.push(o.shortName);
    });
    this.msel.teams?.forEach((t) => {
      orgs.push(t.shortName);
    });
    orgs = orgs.sort((a, b) => (a < b ? -1 : 1));
    return orgs;
  }

  getRowStyle(scenarioEvent: ScenarioEvent) {
    if (!scenarioEvent || !scenarioEvent.rowMetadata) {
      return '';
    }
    const rowMetadata = scenarioEvent.rowMetadata
      ? scenarioEvent.rowMetadata.split(',')
      : [];
    const color =
      rowMetadata.length >= 4
        ? rowMetadata[1] + ', ' + rowMetadata[2] + ', ' + rowMetadata[3]
        : '';
    const tint =
      this.userTheme() === 'dark-theme'
        ? this.darkThemeTint
        : this.lightThemeTint;
    const style = color
      ? { 'background-color': 'rgba(' + color + ', ' + tint + ')' }
      : {};
    return style;
  }

  getStyle(dataField: DataField): string {
    if (dataField && dataField.columnMetadata) {
      const width = Math.trunc(+dataField.columnMetadata * 7);
      return 'text-align: left; width: ' + width.toString() + 'px;';
    } else {
      return 'text-align: left; width: 90%; min-width: 40px;';
    }
  }

  sortChanged(sort: Sort) {
    this.sort = sort;
    this.scenarioEventDataService.updateScenarioEventViewDisplayedEvents(this);
  }

  applyFilter(filterValue: string) {
    this.filterString = filterValue;
    this.scenarioEventDataService.updateScenarioEventViewDisplayedEvents(this);
  }

  setSearch(value: boolean) {
    if (!value) {
      this.applyFilter('');
    }
    this.showSearch = value;
  }

  setRealTime(value: boolean) {
    this.showRealTime = value;
    this.uiDataService.setUseRealTime(value);
  }

  filterByMove(moveNumber: number | null) {
    this.selectedMoveNumber = moveNumber;
  }

  saveDataValue(event: ScenarioEvent, dataField: DataField, newValue: any) {
    const dataValue = this.getDataValue(event, dataField.name);
    if (dataValue.value === newValue) {
      return; // No change
    }
    dataValue.value = newValue;
    this.dataValueDataService.updateDataValue(dataValue);
  }

  filterByTeams(sectionKey: string, teamIds: string[]) {
    this.sectionTeamFilter.set(sectionKey, teamIds);
    this.sectionTeamInitialized.add(sectionKey);
    this.preselectAssertionTeam(this.contextKeyForSection(sectionKey), true);
  }

  filterBySources(sectionKey: string, sources: string[]) {
    this.sectionSourceFilter.set(sectionKey, sources);
  }

  filterByVerbs(sectionKey: string, verbs: string[]) {
    this.sectionVerbFilter.set(sectionKey, verbs);
  }

  getSectionTeams(sectionKey: string): string[] {
    return this.sectionTeamFilter.get(sectionKey) ?? [];
  }

  getSectionSources(sectionKey: string): string[] {
    return this.sectionSourceFilter.get(sectionKey) ?? [];
  }

  getSectionVerbs(sectionKey: string): string[] {
    return this.sectionVerbFilter.get(sectionKey) ?? [];
  }

  initEventTeamDefault(eventId: string) {
    const sectionKey = `event-${eventId}`;
    if (this.sectionTeamInitialized.has(sectionKey)) return;
    this.sectionTeamInitialized.add(sectionKey);

    const event = this.mselScenarioEvents.find((e) => e.id === eventId);
    if (!event) return;

    const orgField = this.assessorDataFields.find(
      (df) => df.dataType?.toString().toLowerCase() === 'organization',
    );
    if (!orgField) return;

    const dv = this.getDataValue(event, orgField.name);
    const orgValue = (dv.value || '').trim();
    if (!orgValue || orgValue.toUpperCase() === 'ALL') return;

    const orgNames = orgValue
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s);
    const matchedIds = this.teamList
      .filter(
        (t) =>
          orgNames.includes((t.shortName || '').toLowerCase()) ||
          orgNames.includes((t.name || '').toLowerCase()),
      )
      .map((t) => t.id);

    if (matchedIds.length > 0) {
      this.sectionTeamFilter.set(sectionKey, matchedIds);
      this.assertionTeamPreselected.delete(eventId);
    }
  }

  refreshStatements() {
    this.refreshTeamResponses();
    if (this.statementsLoading || !this.msel.id) return;
    this.statementsLoading = true;
    this.loadingStatements.add('_all');

    const baseUrl = this.apiUrl.endsWith('/') ? this.apiUrl : this.apiUrl + '/';
    const params: any = { mselId: this.msel.id };
    if (this.allMselStatements.length > 0) {
      const latest = this.allMselStatements[this.allMselStatements.length - 1];
      if (latest.timestamp) {
        params.since = latest.timestamp;
      }
    }
    this.http.get<any>(`${baseUrl}api/xapi/statements`, { params }).subscribe({
      next: (response) => {
        if (this.restartStatementsIfStale()) return;
        const statements = response?.statements || response || [];
        const newStmts: XApiStatement[] = Array.isArray(statements)
          ? statements
          : [];
        const existingIds = new Set(this.allMselStatements.map((s) => s.id));
        const added = newStmts.filter((s) => !s.id || !existingIds.has(s.id));
        if (added.length > 0) {
          this.allMselStatements.push(...added);
          this.allMselStatements.sort((a, b) =>
            (a.timestamp || '').localeCompare(b.timestamp || ''),
          );
          this.distributeStatements();
          this.buildVerbList();
        }
        this.statementsLoading = false;
        this.loadingStatements.delete('_all');
      },
      error: () => {
        if (this.restartStatementsIfStale()) return;
        this.statementsLoading = false;
        this.loadingStatements.delete('_all');
      },
    });
  }

  /** Who a statement is about, for its actor column; Unknown when the statement does not say. */
  getActorLabel(stmt: XApiStatement): string {
    return this.actorName(stmt) || 'Unknown';
  }

  /** What a statement is about, for its object column; ? when the statement does not say. */
  getObjectLabel(stmt: XApiStatement): string {
    return this.objectName(stmt) || '?';
  }

  /**
   * The actor's name, account name, email address or OpenID, whichever the API sent. On a MSEL that
   * hides names, the API removes all of them for an assessor, so a person it sent no identity for is
   * a member of the statement's team, or, with no team (a facilitator's launch, say), a hidden name.
   * '' when the statement names no one for any other reason.
   */
  private actorName(stmt: XApiStatement): string {
    const name = agentName(stmt.actor);
    if (name) return name;
    if (this.hidesNames && isAnonymousActor(stmt.actor)) {
      return stmt.context?.team?.name ? 'Team member' : 'Name hidden';
    }
    return '';
  }

  /** The activity's name or id, or the person or team the statement is about; '' when it has none. */
  private objectName(stmt: XApiStatement): string {
    const object = stmt.object;
    const name =
      object?.definition?.name?.['en-US'] || agentName(object) || object?.id;
    if (name) return name;
    return this.hidesNames && isAnonymousAgentObject(object)
      ? 'Name hidden'
      : '';
  }

  getPlatformClass(stmt: XApiStatement): string {
    const platform = (stmt.context?.platform || '').toLowerCase();
    return `platform-${platform || 'unknown'}`;
  }

  trackByFn(index, item) {
    return item.id;
  }

  private buildVerbList() {
    const verbs = new Set<string>();
    for (const stmt of this.allMselStatements) {
      const verb =
        stmt.verb?.display?.['en-US'] || stmt.verb?.id?.split('/').pop() || '';
      if (verb) verbs.add(verb);
    }
    this.availableVerbs = Array.from(verbs).sort();
  }

  // xAPI evidence
  private allMselStatements: XApiStatement[] = [];
  private statementsLoaded = false;
  statementsLoading = false;
  /** Set when names were hidden or shown while a read was under way, so its answer is out of date. */
  private statementsStale = false;

  // The printed assessment report, drawn into the print-only area only while printing
  printing = false;
  /** True from Print Assessment Report until the page prints. */
  printPending = false;
  /** Counts the MSEL hiding or showing names, so a print can tell the setting changed at any point while it ran. */
  private namesSettingChanges = 0;
  private printTimer: ReturnType<typeof setTimeout> | undefined;
  report: AssessmentReport | null = null;
  reportImageUrl: string | null = null;
  printedAt: Date | null = null;

  toggleEvent(eventId: string) {
    if (this.expandedEventIds.has(eventId)) {
      this.expandedEventIds.delete(eventId);
    } else {
      this.expandedEventIds.add(eventId);
      this.initEventTeamDefault(eventId);
      if (!this.statementsLoaded) {
        this.loadAllStatements();
      }
    }
  }

  toggleMoveExpand(moveNumber: number) {
    if (this.expandedMoveNumbers.has(moveNumber)) {
      this.expandedMoveNumbers.delete(moveNumber);
    } else {
      this.expandedMoveNumbers.add(moveNumber);
      if (!this.statementsLoaded) {
        this.loadAllStatements();
      }
    }
  }

  toggleGroupExpand(groupKey: string) {
    if (this.expandedGroupKeys.has(groupKey)) {
      this.expandedGroupKeys.delete(groupKey);
    } else {
      this.expandedGroupKeys.add(groupKey);
      if (!this.statementsLoaded) {
        this.loadAllStatements();
      }
    }
  }

  expandAll() {
    // Expand all moves, groups, and events
    const rows = this.displayRows;
    rows.forEach((row) => {
      if (row.type === 'move' && row.moveNumber !== undefined) {
        this.expandedMoveNumbers.add(row.moveNumber);
      } else if (row.type === 'group' && row.groupKey) {
        this.expandedGroupKeys.add(row.groupKey);
      } else if (row.type === 'event' && row.event?.id) {
        this.expandedEventIds.add(row.event.id);
        this.initEventTeamDefault(row.event.id);
      }
    });
    if (!this.statementsLoaded) {
      this.loadAllStatements();
    }
  }

  collapseAll() {
    this.expandedMoveNumbers.clear();
    this.expandedGroupKeys.clear();
    this.expandedEventIds.clear();
  }

  get isFullyExpanded(): boolean {
    const rows = this.displayRows;
    return rows.every((row) => {
      if (row.type === 'move' && row.moveNumber !== undefined) {
        return this.expandedMoveNumbers.has(row.moveNumber);
      } else if (row.type === 'group' && row.groupKey) {
        return this.expandedGroupKeys.has(row.groupKey);
      } else if (row.type === 'event' && row.event?.id) {
        return this.expandedEventIds.has(row.event.id);
      }
      return true;
    });
  }

  get isFullyCollapsed(): boolean {
    return (
      this.expandedMoveNumbers.size === 0 &&
      this.expandedGroupKeys.size === 0 &&
      this.expandedEventIds.size === 0
    );
  }

  expandAllInMove(moveNumber: number) {
    // Expand the move itself
    this.expandedMoveNumbers.add(moveNumber);
    // Expand all groups and events in this move
    const rows = this.displayRows;
    rows.forEach((row) => {
      if (
        row.type === 'group' &&
        row.moveNumber === moveNumber &&
        row.groupKey
      ) {
        this.expandedGroupKeys.add(row.groupKey);
      } else if (
        row.type === 'event' &&
        row.moveNumber === moveNumber &&
        row.event?.id
      ) {
        this.expandedEventIds.add(row.event.id);
        this.initEventTeamDefault(row.event.id);
      }
    });
    if (!this.statementsLoaded) {
      this.loadAllStatements();
    }
  }

  collapseAllInMove(moveNumber: number) {
    // Collapse all groups and events in this move
    const rows = this.displayRows;
    rows.forEach((row) => {
      if (
        row.type === 'group' &&
        row.moveNumber === moveNumber &&
        row.groupKey
      ) {
        this.expandedGroupKeys.delete(row.groupKey);
      } else if (
        row.type === 'event' &&
        row.moveNumber === moveNumber &&
        row.event?.id
      ) {
        this.expandedEventIds.delete(row.event.id);
      }
    });
    // Collapse the move itself
    this.expandedMoveNumbers.delete(moveNumber);
  }

  expandAllInGroup(moveNumber: number, groupOrder: number) {
    const groupKey = `${moveNumber}-${groupOrder}`;
    // Expand the group itself
    this.expandedGroupKeys.add(groupKey);
    // Expand all events in this group
    const rows = this.displayRows;
    rows.forEach((row) => {
      if (
        row.type === 'event' &&
        row.moveNumber === moveNumber &&
        row.groupNumber === groupOrder &&
        row.event?.id
      ) {
        this.expandedEventIds.add(row.event.id);
        this.initEventTeamDefault(row.event.id);
      }
    });
    if (!this.statementsLoaded) {
      this.loadAllStatements();
    }
  }

  collapseAllInGroup(moveNumber: number, groupOrder: number) {
    // Collapse all events in this group
    const rows = this.displayRows;
    rows.forEach((row) => {
      if (
        row.type === 'event' &&
        row.moveNumber === moveNumber &&
        row.groupNumber === groupOrder &&
        row.event?.id
      ) {
        this.expandedEventIds.delete(row.event.id);
      }
    });
    // Collapse the group itself
    const groupKey = `${moveNumber}-${groupOrder}`;
    this.expandedGroupKeys.delete(groupKey);
  }

  @HostListener('window:keydown', ['$event'])
  handleKeyboardEvent(event: KeyboardEvent) {
    // Ctrl+Shift+E = Expand All
    if (event.ctrlKey && event.shiftKey && event.key === 'E') {
      event.preventDefault();
      this.expandAll();
    }
    // Ctrl+Shift+C = Collapse All
    if (event.ctrlKey && event.shiftKey && event.key === 'C') {
      event.preventDefault();
      this.collapseAll();
    }
  }

  getMoveStatements(moveNumber: number): XApiStatement[] {
    return (
      this.moveStatements.get(moveNumber) ||
      AssessorViewComponent.EMPTY_STATEMENTS
    );
  }

  getGroupStatements(groupKey: string): XApiStatement[] {
    return (
      this.groupStatements.get(groupKey) ||
      AssessorViewComponent.EMPTY_STATEMENTS
    );
  }

  /** All of a section's statements; sections are keyed move-N, group-N-M and event-<id>. */
  getSectionStatements(sectionKey: string): XApiStatement[] {
    if (sectionKey.startsWith('move-'))
      return this.getMoveStatements(+sectionKey.slice('move-'.length));
    if (sectionKey.startsWith('group-'))
      return this.getGroupStatements(sectionKey.slice('group-'.length));
    return this.getStatements(sectionKey.slice('event-'.length));
  }

  /** A section's filtered statements and the rows shown for them. */
  getSectionStatementList(sectionKey: string): StatementListCacheEntry {
    return this.getStatementList(
      sectionKey,
      this.getSectionStatements(sectionKey),
      sectionKey.startsWith('event-'),
    );
  }

  /** The grouping in effect: the saved choice, or Team when User was saved but isn't offered. */
  get statementGrouping(): StatementGrouping {
    if (this.savedStatementGrouping === 'user' && !this.userGroupingAvailable)
      return 'team';
    return this.savedStatementGrouping;
  }

  setStatementGrouping(value: StatementGrouping) {
    this.savedStatementGrouping = value;
    this.uiDataService.setStatementGrouping(value);
  }

  isStatementGroupExpanded(sectionKey: string, groupKey: string): boolean {
    return this.expandedStatementGroups.has(`${sectionKey}|${groupKey}`);
  }

  toggleStatementGroup(sectionKey: string, groupKey: string) {
    const key = `${sectionKey}|${groupKey}`;
    if (this.expandedStatementGroups.has(key)) {
      this.expandedStatementGroups.delete(key);
    } else {
      this.expandedStatementGroups.add(key);
    }
    this.statementGroupExpansionVersions.set(
      sectionKey,
      (this.statementGroupExpansionVersions.get(sectionKey) ?? 0) + 1,
    );
  }

  /**
   * A section's filtered statements, their groups and the rows shown for them, cached per
   * section. Rebuilt when one of its inputs is a different object than last time: the filter
   * selects and distributeStatements always store new arrays, so a reference check is enough.
   * Opening or closing a group rebuilds only its own section's rows.
   */
  private getStatementList(
    sectionKey: string,
    source: XApiStatement[],
    isEvent = false,
  ): StatementListCacheEntry {
    const deps: unknown[] = [
      source,
      this.statementGrouping,
      this.sectionSourceFilter.get(sectionKey),
      this.sectionVerbFilter.get(sectionKey),
      this.sectionTeamFilter.get(sectionKey),
      this.teamList,
      isEvent ? this.selectedMoveNumber : null,
      // Move numbers (getMovePart, the selected-move filter) and the Team member label
      this.moveList,
      this.hidesNames,
    ];
    let entry = this.statementListCache.get(sectionKey);
    if (!entry || deps.some((dep, i) => dep !== entry.deps[i])) {
      let filtered = this.applyStatementFilters(source, sectionKey);
      if (isEvent) filtered = this.filterToSelectedMove(filtered);
      entry = {
        deps,
        filtered,
        groups: this.buildStatementGroups(filtered, this.statementGrouping),
        items: [],
        itemsVersion: -1,
      };
      this.statementListCache.set(sectionKey, entry);
    }
    const expansionVersion =
      this.statementGroupExpansionVersions.get(sectionKey) ?? 0;
    if (entry.itemsVersion !== expansionVersion) {
      entry.items = this.buildStatementItems(sectionKey, entry.groups);
      entry.itemsVersion = expansionVersion;
    }
    return entry;
  }

  /**
   * Collapses repeated statements: same platform, verb, object and team (and, by User, the
   * same actor) in the same move, group and inject, with the same result. Groups are placed
   * by their newest statement, oldest first like the list itself.
   */
  private buildStatementGroups(
    stmts: XApiStatement[],
    mode: StatementGrouping,
  ): StatementGroup[] {
    const groups: StatementGroup[] = [];
    const byKey = new Map<string, StatementGroup>();
    stmts.forEach((stmt, i) => {
      const key = mode === 'off' ? null : this.statementGroupKey(stmt, mode);
      if (key === null) {
        groups.push({
          key: `s:${i}:${stmt.id ?? ''}`,
          statements: [stmt],
          newest: '',
          timeStart: '',
          timeEnd: '',
          actorLabel: '',
          objectLabel: '',
        });
        return;
      }
      let group = byKey.get(key);
      if (!group) {
        group = {
          key: `g:${key}`,
          statements: [],
          newest: '',
          timeStart: '',
          timeEnd: '',
          actorLabel: '',
          objectLabel: '',
        };
        byKey.set(key, group);
        groups.push(group);
      }
      group.statements.push(stmt);
    });
    for (const group of groups) {
      const stmts = group.statements;
      for (const stmt of stmts) {
        if ((stmt.timestamp || '') > group.newest)
          group.newest = stmt.timestamp || '';
      }
      if (stmts.length > 1) {
        group.timeStart = this.formatTimestamp(stmts[0].timestamp);
        group.timeEnd = this.formatRangeEnd(
          stmts[0].timestamp,
          stmts[stmts.length - 1].timestamp,
        );
        group.actorLabel = this.statementGroupActorLabel(stmts, mode);
        group.objectLabel = this.getObjectLabel(stmts[0]);
      }
    }
    // Array.prototype.sort is stable, so groups with the same newest time keep their order.
    return groups.sort((a, b) => a.newest.localeCompare(b.newest));
  }

  private buildStatementItems(
    sectionKey: string,
    groups: StatementGroup[],
  ): StatementListItem[] {
    const items: StatementListItem[] = [];
    for (const group of groups) {
      if (group.statements.length === 1) {
        items.push(this.statementItem(group.key, group.statements[0]));
        continue;
      }
      items.push({ key: group.key, group });
      if (this.isStatementGroupExpanded(sectionKey, group.key)) {
        group.statements.forEach((stmt, i) =>
          items.push({
            ...this.statementItem(`${group.key}#${i}`, stmt),
            member: true,
          }),
        );
      }
    }
    return items;
  }

  private statementItem(key: string, stmt: XApiStatement): StatementListItem {
    return {
      key,
      stmt,
      actorLabel: this.getActorLabel(stmt),
      objectLabel: this.getObjectLabel(stmt),
    };
  }

  /** The key repeated statements share, or null for a statement that is always its own row. */
  private statementGroupKey(
    stmt: XApiStatement,
    mode: StatementGrouping,
  ): string | null {
    if (this.isNeverGrouped(stmt)) return null;
    const result = stmt.result;
    return JSON.stringify([
      (stmt.context?.platform || '').toLowerCase(),
      stmt.verb?.id || '',
      stmt.object?.id || '',
      stmt.context?.team?.account?.name || '',
      // A group row shows its first statement's move and group, so those must be the same for all of them.
      this.getMovePart(stmt),
      this.getGroupPart(stmt),
      this.statementEventId(stmt),
      mode === 'user' ? agentIdentityKey(stmt.actor) : '',
      // A scored statement is never grouped, so the score is not part of the key.
      result
        ? [
            result.success ?? null,
            result.completion ?? null,
            result.response ?? null,
          ]
        : null,
    ]);
  }

  /** The scenario event (inject) a statement was recorded against, or ''. */
  private statementEventId(stmt: XApiStatement): string {
    const grouping = stmt.context?.contextActivities?.grouping || [];
    const event = grouping.find((g) =>
      (g.id || '').includes('scenarioevents/'),
    );
    return event ? event.id.split('scenarioevents/').pop() : '';
  }

  /** Competency assertions, CITE submissions and scores, and scored results each keep their own row. */
  private isNeverGrouped(stmt: XApiStatement): boolean {
    const verbId = (stmt.verb?.id || '').toLowerCase();
    if (verbId.endsWith('/asserted')) return true;
    const platform = (stmt.context?.platform || '').toLowerCase();
    if (
      platform === 'cite' &&
      AssessorViewComponent.CITE_RESULT_VERB.test(verbId)
    )
      return true;
    return stmt.result?.score != null;
  }

  // CITE sends dod-isd verbs/submitted when a submission is completed and verbs/evaluated when it is scored.
  private static CITE_RESULT_VERB = /\/(submitted|scored|evaluated)$/;

  private statementGroupActorLabel(
    stmts: XApiStatement[],
    mode: StatementGrouping,
  ): string {
    if (mode === 'user') return this.getActorLabel(stmts[0]);
    const people = new Map<string, XApiStatement>();
    for (const stmt of stmts) {
      const identity = agentIdentityKey(stmt.actor);
      if (identity && !people.has(identity)) people.set(identity, stmt);
    }
    // With every name hidden there is no telling whether one person did these or several.
    if (
      people.size === 0 &&
      this.hidesNames &&
      stmts.every((stmt) => isAnonymousActor(stmt.actor))
    )
      return 'Names hidden';
    if (people.size === 0) return this.getActorLabel(stmts[0]);
    const first = this.getActorLabel(people.values().next().value);
    const others = people.size - 1;
    if (others === 0) return first;
    return `${first} + ${others} ${others === 1 ? 'other' : 'others'}`;
  }

  /** Whether the MSEL hides people's names on the Assessor View. */
  private get hidesNames(): boolean {
    return !!this.msel?.hideNamesOnAssessorView;
  }

  /**
   * User grouping is offered only when the API sent at least one agent's identity, by the same rule
   * the User grouping keys on, so it never offers to group people it cannot tell apart.
   */
  private hasAgentIdentity(stmt: XApiStatement): boolean {
    const actor = stmt.actor;
    if (!actor || (actor.objectType && actor.objectType !== 'Agent'))
      return false;
    return agentIdentityKey(actor) !== '';
  }

  getMoveDescription(moveNumber: number): string {
    const move = this.moveList.find((m) => +m.moveNumber === moveNumber);
    return move?.description || `Move ${moveNumber}`;
  }

  getGroupDescription(moveNumber: number, groupNumber: number): string {
    return `Group ${groupNumber}`;
  }

  get filterableFields(): DataField[] {
    return this.assessorDataFields.filter(
      (df) =>
        AssessorViewComponent.FILTERABLE_TYPES.has(
          df.dataType?.toString() || '',
        ) ||
        (df.isChosenFromList && df.dataOptions?.length > 0),
    );
  }

  getFieldDistinctValues(df: DataField): string[] {
    if (df.dataOptions?.length > 0) {
      return df.dataOptions
        .map((o) => o.optionName)
        .filter((n) => !!n)
        .sort();
    }
    if (df.dataType === 'Checkbox') {
      return ['Unchecked', 'Checked'];
    }
    const vals = new Set<string>();
    for (const event of this.mselScenarioEvents) {
      const dv = this.getDataValue(event, df.name);
      const v = (dv.value || '').trim();
      if (v) vals.add(v);
    }
    return Array.from(vals).sort();
  }

  getTopFieldFilter(fieldId: string): string[] {
    return this.topFieldFilters.get(fieldId) ?? [];
  }

  setTopFieldFilter(fieldId: string, values: string[]) {
    this.topFieldFilters.set(fieldId, values);
  }

  clearAllTopFilters() {
    this.topFieldFilters.clear();
    this.filterString = '';
    this.scenarioEventDataService.updateScenarioEventViewDisplayedEvents(this);
  }

  get hasActiveTopFilters(): boolean {
    for (const vals of this.topFieldFilters.values()) {
      if (vals.length > 0) return true;
    }
    return !!this.filterString;
  }

  private applyTopFieldFilters(events: ScenarioEvent[]): ScenarioEvent[] {
    for (const [fieldId, selected] of this.topFieldFilters) {
      if (selected.length === 0) continue;
      const df = this.assessorDataFields.find((d) => d.id === fieldId);
      if (!df) continue;
      events = events.filter((event) => {
        const dv = this.getDataValue(event, df.name);
        let val = (dv.value || '').trim();
        if (df.dataType === 'Checkbox') {
          val = val === 'true' ? 'true' : 'false';
          const mappedSelected = selected.map((s) =>
            s === 'Checked' ? 'true' : s === 'Unchecked' ? 'false' : s,
          );
          return mappedSelected.some(
            (s) => val.toLowerCase() === s.toLowerCase(),
          );
        }
        if (!val) return false;
        if (val.toUpperCase() === 'ALL') return true;
        return selected.some((s) =>
          val.toLowerCase().includes(s.toLowerCase()),
        );
      });
    }
    return events;
  }

  get displayRows(): {
    type: 'move' | 'group' | 'event';
    moveNumber?: number;
    groupNumber?: number;
    groupKey?: string;
    event?: ScenarioEvent;
    rowIndex?: number;
  }[] {
    const filtered = this.applyTopFieldFilters(this.displayedScenarioEvents);
    const rows: {
      type: 'move' | 'group' | 'event';
      moveNumber?: number;
      groupNumber?: number;
      groupKey?: string;
      event?: ScenarioEvent;
      rowIndex?: number;
    }[] = [];
    let lastMove = -1;
    let lastGroup = '';
    let rowIndex = 0;
    for (const event of filtered) {
      const nums = this.moveAndGroupNumbers[event.id];
      const moveNum = nums ? +nums[0] : 0;
      const groupNum = nums ? +nums[1] : 0;
      const groupKey = `${moveNum}-${groupNum}`;

      if (moveNum !== lastMove) {
        rows.push({ type: 'move', moveNumber: moveNum });
        lastMove = moveNum;
        lastGroup = '';
      }
      if (groupKey !== lastGroup) {
        rows.push({
          type: 'group',
          moveNumber: moveNum,
          groupNumber: groupNum,
          groupKey,
        });
        lastGroup = groupKey;
      }
      rows.push({
        type: 'event',
        event,
        rowIndex: ++rowIndex,
        moveNumber: moveNum,
        groupNumber: groupNum,
        groupKey,
      });
    }
    return rows;
  }

  private applyStatementFilters(
    stmts: XApiStatement[],
    sectionKey?: string,
  ): XApiStatement[] {
    if (sectionKey) {
      const sources = this.sectionSourceFilter.get(sectionKey);
      if (sources && sources.length > 0) {
        stmts = stmts.filter((s) =>
          sources.includes((s.context?.platform || '').toLowerCase()),
        );
      }
      const verbs = this.sectionVerbFilter.get(sectionKey);
      if (verbs && verbs.length > 0) {
        stmts = stmts.filter((s) => {
          const v =
            s.verb?.display?.['en-US'] || s.verb?.id?.split('/').pop() || '';
          return verbs.includes(v);
        });
      }
      const teamIds = this.sectionTeamFilter.get(sectionKey);
      if (teamIds && teamIds.length > 0) {
        const teamNames = new Set<string>();
        for (const id of teamIds) {
          const team = this.teamList.find((t) => t.id === id);
          if (team) {
            if (team.shortName) teamNames.add(team.shortName);
            if (team.name) teamNames.add(team.name);
          }
        }
        stmts = stmts.filter((s) => teamNames.has(s.context?.team?.name || ''));
      }
    }
    return stmts;
  }

  private loadAllStatements() {
    if (this.statementsLoading || !this.msel.id) return;
    this.statementsLoading = true;
    this.loadingStatements.add('_all');

    const baseUrl = this.apiUrl.endsWith('/') ? this.apiUrl : this.apiUrl + '/';
    this.http
      .get<any>(`${baseUrl}api/xapi/statements`, {
        params: { mselId: this.msel.id },
      })
      .subscribe({
        next: (response) => {
          if (this.restartStatementsIfStale()) return;
          const statements = response?.statements || response || [];
          this.allMselStatements = Array.isArray(statements) ? statements : [];
          this.allMselStatements.sort((a, b) =>
            (a.timestamp || '').localeCompare(b.timestamp || ''),
          );
          this.statementsLoaded = true;
          this.statementsLoading = false;
          this.loadingStatements.delete('_all');
          this.filterToCurrentSession();
          this.distributeStatements();
          this.buildVerbList();
        },
        error: () => {
          if (this.restartStatementsIfStale()) return;
          this.allMselStatements = [];
          this.statementsLoaded = true;
          this.statementsLoading = false;
          this.loadingStatements.delete('_all');
        },
      });
  }

  /**
   * Reads every statement again. The API decides whether to leave out names when it answers, so after
   * the MSEL starts or stops hiding them the statements on screen came back the other way, and a
   * refresh only adds newer ones. Nothing to do before the first read, which will be right.
   */
  private reloadStatements() {
    if (this.statementsLoading) {
      this.statementsStale = true;
    } else if (this.statementsLoaded) {
      this.statementsLoaded = false;
      this.loadAllStatements();
    }
  }

  /** When a read was under way as names were hidden or shown, drops its answer and reads again. */
  private restartStatementsIfStale(): boolean {
    if (!this.statementsStale) return false;
    this.statementsStale = false;
    this.statementsLoading = false;
    this.statementsLoaded = false;
    this.loadAllStatements();
    return true;
  }

  private redistributeStatementsIfLoaded() {
    if (this.statementsLoaded) {
      this.distributeStatements();
    }
  }

  private filterToCurrentSession() {
    this.allMselStatements = currentSession(this.allMselStatements);
  }

  private distributeStatements() {
    this.statementListCache.clear();
    // A reload can bring the same statements back with or without names, so the previews are rebuilt too.
    this.statementSectionsCache.clear();
    this.userGroupingAvailable = this.allMselStatements.some((s) =>
      this.hasAgentIdentity(s),
    );
    this.eventStatements.clear();
    this.moveStatements.clear();
    this.groupStatements.clear();
    for (const event of this.mselScenarioEvents) {
      this.eventStatements.set(event.id, []);
    }
    if (
      this.mselScenarioEvents.length === 0 ||
      this.allMselStatements.length === 0
    )
      return;

    const moveGroupToEvents = new Map<string, ScenarioEvent[]>();
    const knownMoveNumbers = new Set<number>();

    for (const event of this.mselScenarioEvents) {
      const nums = this.moveAndGroupNumbers[event.id];
      if (!nums) continue;
      const moveNum = +nums[0];
      const groupNum = +nums[1];
      knownMoveNumbers.add(moveNum);

      const mgKey = `${moveNum}-${groupNum}`;
      if (!moveGroupToEvents.has(mgKey)) moveGroupToEvents.set(mgKey, []);
      moveGroupToEvents.get(mgKey).push(event);
    }

    const matchedTimeline: { timestamp: string; moveNumber: number }[] = [];
    const directRouted = new Set<string>();

    for (const stmt of this.allMselStatements) {
      const grouping = stmt.context?.contextActivities?.grouping || [];
      const eventGrouping = grouping.find((g) =>
        (g.id || '').includes('scenarioevents/'),
      );
      if (eventGrouping) {
        const eventId = eventGrouping.id.split('scenarioevents/').pop();
        if (this.eventStatements.has(eventId)) {
          this.eventStatements.get(eventId).push(stmt);
          directRouted.add(stmt.id);
          continue;
        }
      }

      const moveInfo = this.extractMoveFromStatement(stmt);

      // Resolve move number (explicit, by name, or null)
      let moveNum = moveInfo.number;
      if (moveNum == null && moveInfo.name) {
        const move = this.moveList.find(
          (m) => m.description?.toLowerCase() === moveInfo.name,
        );
        if (move) moveNum = +move.moveNumber;
      }

      if (moveNum != null && knownMoveNumbers.has(moveNum)) {
        matchedTimeline.push({
          timestamp: stmt.timestamp || '',
          moveNumber: moveNum,
        });

        // If we have a group, add to group bucket only (not move)
        if (moveInfo.group != null) {
          const gk = `${moveNum}-${moveInfo.group}`;
          let matchedEvent = false;

          const stmtPlatform = (stmt.context?.platform || '').toLowerCase();
          if (moveGroupToEvents.has(gk)) {
            const event = this.getStatementEventMatch(
              moveGroupToEvents.get(gk),
              stmt,
              stmtPlatform,
            );
            if (event) {
              this.eventStatements.get(event.id).push(stmt);
              matchedEvent = true;
            }
          }

          if (!matchedEvent) {
            if (!this.groupStatements.has(gk)) this.groupStatements.set(gk, []);
            this.groupStatements.get(gk).push(stmt);
          }
        } else {
          // Move-only (no group) — add to move bucket
          if (!this.moveStatements.has(moveNum))
            this.moveStatements.set(moveNum, []);
          this.moveStatements.get(moveNum).push(stmt);
        }
      }
    }

    // Second pass: statements with no move context — infer move by timestamp
    if (matchedTimeline.length > 0) {
      matchedTimeline.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
      for (const stmt of this.allMselStatements) {
        const moveInfo = this.extractMoveFromStatement(stmt);
        let moveNum = moveInfo.number;
        if (moveNum == null && moveInfo.name) {
          const move = this.moveList.find(
            (m) => m.description?.toLowerCase() === moveInfo.name,
          );
          if (move) moveNum = +move.moveNumber;
        }
        if (moveNum != null) continue; // already handled
        if (directRouted.has(stmt.id)) continue;

        const ts = stmt.timestamp || '';
        let inferredMove = matchedTimeline[0].moveNumber;
        for (let i = matchedTimeline.length - 1; i >= 0; i--) {
          if (matchedTimeline[i].timestamp <= ts) {
            inferredMove = matchedTimeline[i].moveNumber;
            break;
          }
        }
        if (!this.moveStatements.has(inferredMove))
          this.moveStatements.set(inferredMove, []);
        this.moveStatements.get(inferredMove).push(stmt);
      }
    }

    for (const bucket of this.eventStatements.values()) {
      bucket.sort((a, b) =>
        (a.timestamp || '').localeCompare(b.timestamp || ''),
      );
    }
    for (const bucket of this.moveStatements.values()) {
      bucket.sort((a, b) =>
        (a.timestamp || '').localeCompare(b.timestamp || ''),
      );
    }
    for (const bucket of this.groupStatements.values()) {
      bucket.sort((a, b) =>
        (a.timestamp || '').localeCompare(b.timestamp || ''),
      );
    }

    this.syncAssertionsFromStatements();
  }

  private syncAssertionsFromStatements() {
    if (
      this.mselCompetencies.length === 0 ||
      this.proficiencyLevels.length === 0
    )
      return;

    // The statements are held oldest first, and the first one read for a rating is the one shown.
    for (const stmt of [...this.allMselStatements].reverse()) {
      const assertion = this.readAssertion(stmt, this.eventStatements);
      if (!assertion) continue;
      const { contextKey, teamId, scoreRaw } = assertion;
      const mc = { competency: assertion.competency };

      const matchedLevel =
        scoreRaw != null
          ? this.proficiencyLevels.find((pl) => pl.value === scoreRaw)
          : null;

      const keysToPopulate = [contextKey];
      if (!contextKey.startsWith('move-') && !contextKey.startsWith('group-')) {
        const nums = this.moveAndGroupNumbers[contextKey];
        if (nums) {
          keysToPopulate.push(`move-${+nums[0]}`);
          keysToPopulate.push(`group-${+nums[0]}-${+nums[1]}`);
        }
      }

      // before the check below: a rating already shown can have gone to other members too
      if (assertion.learnerId) {
        for (const ck of keysToPopulate) {
          this.recordMemberRating(
            `${ck}:${mc.competency.id}:${teamId}`,
            assertion.learnerId,
            {
              name: assertion.learnerName,
              levelId: matchedLevel?.id || '',
              time: Date.parse(assertion.timestamp) || 0,
            },
          );
        }
      }

      const assertKey = `${contextKey}:${mc.competency.id}:${teamId}`;

      if (this.submittedAssertions.has(assertKey)) continue;

      const ratingData = {
        levelId: matchedLevel?.id || '',
        comment: assertion.comment,
      };

      for (const ck of keysToPopulate) {
        const ratingMapKey = teamId ? `${ck}::${teamId}` : ck;
        if (!this.eventRatings.has(ratingMapKey))
          this.eventRatings.set(ratingMapKey, new Map());
        const existing = this.eventRatings
          .get(ratingMapKey)
          .get(mc.competency.id);
        if (!existing || !existing.levelId) {
          this.eventRatings.get(ratingMapKey).set(mc.competency.id, ratingData);
        }
        const ak = `${ck}:${mc.competency.id}:${teamId}`;
        this.submittedAssertions.add(ak);
      }

      if (teamId) {
        for (const ck of keysToPopulate) {
          const source = this.assertionTeamSource.get(ck);
          if (source === 'picked' || source === 'filter') continue;
          this.assertionTeam.set(ck, teamId);
          this.assertionTeamSource.set(ck, 'assertion');
        }
      }
    }
  }

  // A competency assertion statement as the view reads it: what it was made on (an event, a group or a move), the
  // MSEL competency it rates, and for which team. Anything else, or an assertion on a competency the MSEL doesn't
  // have, is null. eventIds are the events an assertion may be made on.
  private readAssertion(
    stmt: XApiStatement,
    eventIds: { has(id: string): boolean },
  ): AssessmentAssertion | null {
    const verbId = stmt.verb?.id || '';
    if (
      verbId !== 'https://w3id.org/xapi/tla/verbs/asserted' &&
      verbId !== 'https://w3id.org/xapi/dod-isd/verbs/asserted'
    )
      return null;
    const objType = stmt.object?.definition?.type || '';
    if (
      objType !== 'https://w3id.org/xapi/tla/activity-types/competency' &&
      objType !== 'http://adlnet.gov/expapi/activities/competency'
    )
      return null;

    const grouping = stmt.context?.contextActivities?.grouping || [];

    let contextKey: string | null = null;
    const eventGrouping = grouping.find((g) =>
      (g.id || '').includes('scenarioevents/'),
    );
    if (eventGrouping) {
      contextKey = eventGrouping.id.split('scenarioevents/').pop();
      if (!eventIds.has(contextKey)) contextKey = null;
    }
    if (!contextKey) {
      const groupGrouping = grouping.find((g) =>
        (g.id || '').includes('/groups/'),
      );
      const moveGrouping = grouping.find(
        (g) =>
          (g.id || '').includes('/moves/') &&
          !(g.id || '').includes('/groups/'),
      );
      if (groupGrouping) {
        const parts = groupGrouping.id.match(/moves\/(\d+)\/groups\/(\d+)/);
        if (parts) contextKey = `group-${parts[1]}-${parts[2]}`;
      } else if (moveGrouping) {
        const parts = moveGrouping.id.match(/moves\/(\d+)/);
        if (parts) contextKey = `move-${parts[1]}`;
      }
    }
    if (!contextKey) return null;

    const objectId = stmt.object?.id || '';
    const compIdentifier =
      stmt.object?.definition?.extensions?.[
        'https://w3id.org/xapi/tla/extensions/competency-identifier'
      ] || '';
    const mc = this.mselCompetencies.find((mc) => {
      const comp = mc.competency;
      if (!comp) return false;
      if (compIdentifier && comp.idNumber === compIdentifier) return true;
      if (comp.idNumber?.startsWith('http') && objectId === comp.idNumber)
        return true;
      if (objectId.includes('competencies/' + comp.id)) return true;
      return false;
    });
    if (!mc?.competency) return null;

    // An assertion carries its rating in a Crucible extension (the TLA "asserted" template excludes result),
    // names the learner as the actor and the assessor as the instructor. One made before that has no
    // extension, kept the rating in result and named the assessor as the actor. The extension says which.
    const extensions = stmt.context?.extensions;
    const assessmentKey = 'https://crucible.sei.cmu.edu/xapi/ext/assessment';
    const current =
      typeof extensions === 'object' &&
      extensions !== null &&
      assessmentKey in extensions;
    const rating =
      current && extensions[assessmentKey] !== null
        ? (extensions[assessmentKey] as { raw?: unknown; comment?: unknown })
        : undefined;

    return {
      contextKey,
      competency: mc.competency,
      teamId: stmt.context?.team?.account?.name || '',
      learnerId: current ? stmt.actor?.account?.name || '' : '',
      learnerName: current ? agentName(stmt.actor) : '',
      scoreRaw: current
        ? typeof rating?.raw === 'number' && Number.isFinite(rating.raw)
          ? rating.raw
          : null
        : (stmt.result?.score?.raw ?? null),
      comment: current
        ? typeof rating?.comment === 'string'
          ? rating.comment
          : ''
        : stmt.result?.response || '',
      assessor: current
        ? agentName(stmt.context?.instructor)
        : agentName(stmt.actor),
      timestamp: stmt.timestamp || '',
    };
  }

  private extractMoveFromStatement(stmt: XApiStatement): {
    name: string | null;
    number: number | null;
    group: number | null;
  } {
    const grouping = stmt.context?.contextActivities?.grouping || [];
    let moveNumber: number | null = null;
    let moveName: string | null = null;
    let groupNumber: number | null = null;

    for (const g of grouping) {
      const id = g.id || '';
      const name = g.definition?.name?.['en-US'] || '';
      if (id.includes('/group/')) {
        const numMatch = id.match(/\/group\/(\d+)$/);
        if (numMatch) groupNumber = parseInt(numMatch[1], 10);
      } else if (id.includes('/inject/')) {
        const numMatch = id.match(/\/inject\/(\d+)$/);
        if (numMatch) groupNumber = parseInt(numMatch[1], 10);
      } else if (id.includes('/move/')) {
        const numMatch = id.match(/\/move\/(\d+)$/);
        if (numMatch) {
          moveNumber = parseInt(numMatch[1], 10);
          moveName = name.toLowerCase() || null;
        } else {
          const uuidMatch = id.match(/\/move\/([0-9a-f-]{36})$/i);
          const move =
            (uuidMatch && this.moveList.find((m) => m.id === uuidMatch[1])) ||
            this.moveList.find(
              (m) => m.description?.toLowerCase() === name.toLowerCase(),
            );
          if (move) {
            moveNumber = +move.moveNumber;
            moveName = (move.description || '').toLowerCase() || null;
          } else {
            moveName = name.toLowerCase() || null;
          }
        }
      }
    }
    if (moveNumber != null || moveName != null) {
      return { name: moveName, number: moveNumber, group: groupNumber };
    }

    const objectName = stmt.object?.definition?.name?.['en-US'] || '';
    const prefixMatch = objectName.match(/^(\d+)-(\d+)\s/);
    if (prefixMatch) {
      return {
        name: null,
        number: parseInt(prefixMatch[1], 10),
        group: parseInt(prefixMatch[2], 10),
      };
    }
    return { name: null, number: null, group: null };
  }

  private getStatementEventMatch(
    groupEvents: ScenarioEvent[],
    stmt: XApiStatement,
    platform: string,
  ): ScenarioEvent | null {
    if (!platform) return null;

    const platformEvents = groupEvents.filter((event) =>
      this.eventTargetsPlatform(event, platform),
    );
    if (platformEvents.length === 1) return platformEvents[0];
    if (platform !== 'gallery') return null;

    const titleMatches = platformEvents.filter((event) =>
      this.eventMatchesGalleryArticleName(event, stmt),
    );
    if (titleMatches.length === 1) return titleMatches[0];
    if (titleMatches.length > 1) return null;

    const cardMatches = platformEvents.filter((event) =>
      this.eventMatchesGalleryCard(event, stmt),
    );
    return cardMatches.length === 1 ? cardMatches[0] : null;
  }

  private eventTargetsPlatform(
    event: ScenarioEvent,
    platform: string,
  ): boolean {
    return (event.integrationTarget || '')
      .split(',')
      .map((target) => target.trim().toLowerCase())
      .includes(platform);
  }

  private eventMatchesGalleryArticleName(
    event: ScenarioEvent,
    stmt: XApiStatement,
  ): boolean {
    const statementName = this.normalizeMatchText(
      stmt.object?.definition?.name?.['en-US'],
    );
    const galleryArticleName = this.getEventGalleryValue(event, 'Name');
    return (
      !!statementName &&
      statementName === this.normalizeMatchText(galleryArticleName)
    );
  }

  private eventMatchesGalleryCard(
    event: ScenarioEvent,
    stmt: XApiStatement,
  ): boolean {
    const statementCardId = this.getStatementCardId(stmt);
    const eventCardId = this.getEventGalleryCardId(event);
    return (
      !!statementCardId && !!eventCardId && statementCardId === eventCardId
    );
  }

  private getEventGalleryValue(
    event: ScenarioEvent,
    parameter: string,
  ): string {
    const dataField = this.allDataFields.find(
      (field) => field.galleryArticleParameter === parameter,
    );
    if (!dataField?.id) return '';

    return (
      this.dataValues.find(
        (value) =>
          value.scenarioEventId === event.id &&
          value.dataFieldId === dataField.id,
      )?.value || ''
    );
  }

  private getEventGalleryCardId(event: ScenarioEvent): string {
    const blueprintCardId = this.getEventGalleryValue(event, 'CardId');
    const card = this.cardList.find(
      (candidate) => candidate.id === blueprintCardId,
    );
    return this.getIdSegment(card?.galleryId || blueprintCardId);
  }

  private getStatementCardId(stmt: XApiStatement): string {
    const contextActivities = stmt.context?.contextActivities;
    const activities = [
      ...(contextActivities?.other || []),
      ...(contextActivities?.grouping || []),
    ];
    const cardActivity = activities.find((activity) =>
      (activity.id || '').includes('/card/'),
    );
    return this.getIdSegment(cardActivity?.id);
  }

  private getIdSegment(value?: string): string {
    return value ? value.split('/').pop().toLowerCase() : '';
  }

  private normalizeMatchText(value?: string): string {
    return (value || '').trim().replace(/\s+/g, ' ').toLowerCase();
  }

  getStatements(eventId: string): XApiStatement[] {
    return (
      this.eventStatements.get(eventId) ||
      AssessorViewComponent.EMPTY_STATEMENTS
    );
  }

  getFilteredStatements(eventId: string): XApiStatement[] {
    return this.getStatementList(
      `event-${eventId}`,
      this.getStatements(eventId),
      true,
    ).filtered;
  }

  private filterToSelectedMove(stmts: XApiStatement[]): XApiStatement[] {
    if (this.selectedMoveNumber != null) {
      const move = this.moveList.find(
        (m) => +m.moveNumber === +this.selectedMoveNumber,
      );
      const targetName = move?.description?.toLowerCase();
      const targetNum = +this.selectedMoveNumber;
      stmts = stmts.filter((s) => {
        const info = this.extractMoveFromStatement(s);
        return (
          (targetName && info.name === targetName) ||
          (info.number != null && info.number === targetNum)
        );
      });
    }
    return stmts;
  }

  isLoading(eventId: string): boolean {
    return this.loadingStatements.has('_all');
  }

  expandedStatementIds = new Set<string>();

  toggleStatement(stmtId: string) {
    if (this.expandedStatementIds.has(stmtId)) {
      this.expandedStatementIds.delete(stmtId);
    } else {
      this.expandedStatementIds.add(stmtId);
    }
  }

  getMovePart(stmt: XApiStatement): string {
    const grouping = stmt.context?.contextActivities?.grouping || [];
    for (const g of grouping) {
      const id = g.id || '';
      const name = g.definition?.name?.['en-US'] || '';
      if (
        id.includes('/move/') &&
        !id.includes('/group/') &&
        !id.includes('/inject/')
      ) {
        const numMatch = id.match(/\/move\/(\d+)$/);
        if (numMatch) return `M${numMatch[1]}`;
        const uuidMatch = id.match(/\/move\/([0-9a-f-]{36})$/i);
        const move =
          (uuidMatch && this.moveList.find((m) => m.id === uuidMatch[1])) ||
          this.moveList.find(
            (m) => m.description?.toLowerCase() === name.toLowerCase(),
          );
        return move ? `M${move.moveNumber}` : name;
      }
    }
    const objectName = stmt.object?.definition?.name?.['en-US'] || '';
    const prefixMatch = objectName.match(/^(\d+)-\d+\s/);
    if (prefixMatch) return `M${parseInt(prefixMatch[1], 10)}`;
    return '';
  }

  getGroupPart(stmt: XApiStatement): string {
    const grouping = stmt.context?.contextActivities?.grouping || [];
    for (const g of grouping) {
      const id = g.id || '';
      if (id.includes('/group/')) {
        const numMatch = id.match(/\/group\/(\d+)$/);
        if (numMatch) return `G${numMatch[1]}`;
      } else if (id.includes('/inject/')) {
        const numMatch = id.match(/\/inject\/(\d+)$/);
        if (numMatch) return `G${numMatch[1]}`;
      }
    }
    const objectName = stmt.object?.definition?.name?.['en-US'] || '';
    const prefixMatch = objectName.match(/^\d+-(\d+)\s/);
    if (prefixMatch) return `G${parseInt(prefixMatch[1], 10)}`;
    return '';
  }

  getObjectType(stmt: XApiStatement): string {
    return stmt.object?.definition?.type?.split('/').pop() || '';
  }

  copyStatement(stmt: XApiStatement, event: MouseEvent) {
    event.stopPropagation();
    navigator.clipboard.writeText(JSON.stringify(stmt, null, 2));
  }

  getStatementSections(
    stmt: XApiStatement,
  ): { key: string; value: any; preview: string }[] {
    if (stmt.id && this.statementSectionsCache.has(stmt.id)) {
      return this.statementSectionsCache.get(stmt.id);
    }
    const sections: { key: string; value: any; preview: string }[] = [];
    const keyOrder = [
      'actor',
      'verb',
      'object',
      'result',
      'context',
      'timestamp',
      'id',
    ];
    const raw = stmt as Record<string, any>;
    for (const key of keyOrder) {
      if (raw[key] === undefined) continue;
      const val = raw[key];
      let preview = '';
      if (typeof val === 'string') {
        preview = val;
      } else if (key === 'actor') {
        preview = this.actorName(stmt);
      } else if (key === 'verb') {
        preview = val?.display?.['en-US'] || val?.id?.split('/').pop() || '';
      } else if (key === 'object') {
        preview = this.objectName(stmt);
      } else if (key === 'result') {
        const parts: string[] = [];
        if (val?.score?.raw != null) parts.push(`score: ${val.score.raw}`);
        if (val?.response)
          parts.push(
            `"${val.response.substring(0, 40)}${val.response.length > 40 ? '...' : ''}"`,
          );
        if (val?.completion != null)
          parts.push(val.completion ? 'complete' : 'incomplete');
        preview = parts.join(', ');
      } else if (key === 'context') {
        const parts: string[] = [];
        if (val?.platform) parts.push(val.platform);
        if (val?.team?.name) parts.push(val.team.name);
        preview = parts.join(', ');
      }
      sections.push({ key, value: val, preview });
    }
    for (const key of Object.keys(raw)) {
      if (!keyOrder.includes(key)) {
        sections.push({ key, value: raw[key], preview: '' });
      }
    }
    if (stmt.id) {
      this.statementSectionsCache.set(stmt.id, sections);
    }
    return sections;
  }

  expandedJsonSections = new Map<string, Set<string>>();

  isJsonSectionExpanded(stmtId: string, key: string): boolean {
    return this.expandedJsonSections.get(stmtId)?.has(key) || false;
  }

  toggleJsonSection(stmtId: string, key: string) {
    if (!this.expandedJsonSections.has(stmtId))
      this.expandedJsonSections.set(stmtId, new Set());
    const set = this.expandedJsonSections.get(stmtId);
    if (set.has(key)) set.delete(key);
    else set.add(key);
  }

  formatJson(value: any): string {
    return JSON.stringify(value, null, 2);
  }

  formatTimestamp(timestamp: string): string {
    if (!timestamp) return '';
    const { date, time } = this.timestampParts(timestamp);
    return `${date} ${time}`;
  }

  /**
   * The end of a time range that starts at `start`: just the time when it is on the same
   * day, so a group's range is no wider than one timestamp; '' when it is the same minute.
   */
  private formatRangeEnd(start: string, end: string): string {
    if (!end) return '';
    const first = this.timestampParts(start);
    const last = this.timestampParts(end);
    if (first.date === last.date) {
      return first.time === last.time ? '' : last.time;
    }
    return `${last.date} ${last.time}`;
  }

  /** '20 Oct 2026' and '12:00 EDT', in the browser's time zone. */
  private timestampParts(timestamp: string): { date: string; time: string } {
    const d = new Date(timestamp);
    const day = String(d.getDate()).padStart(2, '0');
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    return {
      date: `${day} ${months[d.getMonth()]} ${d.getFullYear()}`,
      time: `${hours}:${minutes} ${getTimezoneAbbr(d)}`,
    };
  }

  // --- Competency assessment methods ---

  private loadProficiencyScale() {
    if (this.mselCompetencies.length === 0 || this.proficiencyScale) return;
    const firstComp = this.mselCompetencies[0]?.competency;
    if (!firstComp?.competencyFrameworkId) {
      this.proficiencyScaleSettled = true;
      return;
    }

    const read = ++this.proficiencyScaleRead;
    const current = () => read === this.proficiencyScaleRead;
    const settle = () => {
      if (current()) this.proficiencyScaleSettled = true;
    };
    this.competencyFrameworkService
      .getCompetencyFramework(firstComp.competencyFrameworkId)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe({
        next: (fw) => {
          if (!current()) return;
          if (!fw?.defaultProficiencyScaleId) {
            settle();
            return;
          }
          this.proficiencyScaleService
            .getProficiencyScale(fw.defaultProficiencyScaleId)
            .pipe(takeUntil(this.unsubscribe$))
            .subscribe({
              next: (scale) => {
                if (!current()) return;
                this.proficiencyScale = scale;
                this.proficiencyLevels = (scale?.proficiencyLevels || []).sort(
                  (a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0),
                );
                settle();
              },
              error: settle,
            });
        },
        error: settle,
      });
  }

  /**
   * Whether the MSEL's competencies and their proficiency scale are in, which the report reads ratings by: until then a
   * print would find no competency for any rating.
   */
  reportDataReady(): boolean {
    if (this.mselCompetencyQuery.getValue().loading) return false;
    return this.mselCompetencies.length === 0 || this.proficiencyScaleSettled;
  }

  private loadCompetencyFrameworks() {
    // Get unique framework IDs from competencies
    const frameworkIds = new Set<string>();
    for (const mc of this.mselCompetencies) {
      if (mc.competency?.competencyFrameworkId) {
        frameworkIds.add(mc.competency.competencyFrameworkId);
      }
    }

    // Load frameworks that aren't already cached
    for (const fwId of frameworkIds) {
      if (!this.competencyFrameworkCache.has(fwId)) {
        this.competencyFrameworkService
          .getCompetencyFramework(fwId)
          .pipe(takeUntil(this.unsubscribe$))
          .subscribe((fw) => {
            if (fw) {
              this.competencyFrameworkCache.set(fwId, fw);
            }
          });
      }
    }
  }

  private allDataFields: DataField[] = [];
  private competencyFieldIds: string[] = [];
  private static EMPTY_COMPETENCIES: Competency[] = [];

  private rebuildCompetencyCaches() {
    this.assertionTeamPreselected.clear();
    this.baseEventCompetencies.clear();
    this.baseMoveCompetencies.clear();
    this.baseGroupCompetencies.clear();

    if (
      this.competencyFieldIds.length === 0 ||
      this.mselCompetencies.length === 0
    )
      return;

    const idNumberToComp = new Map<string, Competency>();
    for (const mc of this.mselCompetencies) {
      if (mc.competency?.idNumber) {
        idNumberToComp.set(mc.competency.idNumber, mc.competency);
      }
    }

    for (const event of this.mselScenarioEvents) {
      const comps: Competency[] = [];
      const seen = new Set<string>();
      for (const fieldId of this.competencyFieldIds) {
        const dv = this.dataValues.find(
          (v) => v.scenarioEventId === event.id && v.dataFieldId === fieldId,
        );
        if (dv?.value) {
          for (const raw of dv.value.split(',')) {
            const idNum = raw.trim();
            if (idNum && !seen.has(idNum)) {
              seen.add(idNum);
              const comp = idNumberToComp.get(idNum);
              if (comp) comps.push(comp);
            }
          }
        }
      }
      if (comps.length > 0) {
        this.baseEventCompetencies.set(event.id, comps);
      }
    }

    const moveComps = new Map<number, Map<string, Competency>>();
    const groupComps = new Map<string, Map<string, Competency>>();

    for (const event of this.mselScenarioEvents) {
      const eventComps = this.baseEventCompetencies.get(event.id);
      if (!eventComps) continue;
      const nums = this.moveAndGroupNumbers[event.id];
      if (!nums) continue;
      const moveNum = +nums[0];
      const groupKey = `${moveNum}-${+nums[1]}`;

      if (!moveComps.has(moveNum)) moveComps.set(moveNum, new Map());
      if (!groupComps.has(groupKey)) groupComps.set(groupKey, new Map());

      for (const comp of eventComps) {
        moveComps.get(moveNum).set(comp.id, comp);
        groupComps.get(groupKey).set(comp.id, comp);
      }
    }

    for (const [moveNum, compMap] of moveComps) {
      this.baseMoveCompetencies.set(moveNum, Array.from(compMap.values()));
    }
    for (const [groupKey, compMap] of groupComps) {
      this.baseGroupCompetencies.set(groupKey, Array.from(compMap.values()));
    }
  }

  private rebuildTeamCompIdSets() {
    this.assertionTeamPreselected.clear();
    this.teamCompIdSets.clear();
    for (const tc of this.teamCompetencies) {
      if (!this.teamCompIdSets.has(tc.teamId))
        this.teamCompIdSets.set(tc.teamId, new Set());
      this.teamCompIdSets.get(tc.teamId).add(tc.competencyId);
    }
  }

  private filterByTeam(comps: Competency[], contextKey: string): Competency[] {
    const teamId = this.getAssertionTeam(contextKey);
    if (!teamId || this.teamCompIdSets.size === 0) return comps;
    const compIds = this.teamCompIdSets.get(teamId);
    if (!compIds) return comps;
    const filtered = comps.filter((c) => compIds.has(c.id));
    return filtered.length > 0 ? filtered : comps;
  }

  getEventCompetencies(eventId: string): Competency[] {
    const base = this.baseEventCompetencies.get(eventId);
    if (!base) return AssessorViewComponent.EMPTY_COMPETENCIES;
    return this.filterByTeam(base, eventId);
  }

  getMoveCompetencies(moveNumber: number): Competency[] {
    const base = this.baseMoveCompetencies.get(moveNumber);
    if (!base) return AssessorViewComponent.EMPTY_COMPETENCIES;
    return this.filterByTeam(base, 'move-' + moveNumber);
  }

  getGroupCompetencies(groupKey: string): Competency[] {
    const base = this.baseGroupCompetencies.get(groupKey);
    if (!base) return AssessorViewComponent.EMPTY_COMPETENCIES;
    return this.filterByTeam(base, 'group-' + groupKey);
  }

  getCompetencyTooltip(comp: Competency): string {
    return comp?.shortName || '';
  }

  private getCompetencyType(comp: Competency): string {
    if (!comp || !comp.id) return '';

    // Check cache first
    if (this.competencyTypeCache.has(comp.id)) {
      return this.competencyTypeCache.get(comp.id) || '';
    }

    // Derive from ID pattern
    const idNumber = comp.idNumber || '';
    let type = '';

    if (idNumber.includes('WRL')) {
      type = 'Work Role';
    } else if (/^[TKSA][\d-]/.test(idNumber)) {
      const prefixMap: Record<string, string> = {
        T: 'Task',
        K: 'Knowledge',
        S: 'Skill',
        A: 'Ability',
      };
      type = prefixMap[idNumber.charAt(0)] || '';
    } else if (/^[A-Z]{2}-[A-Z]{3}-\d+$/.test(idNumber)) {
      type = 'Work Role';
    } else if (/^[A-Z]{2}-\d+[A-Z]?$/.test(idNumber)) {
      type = 'Work Role';
    } else if (/^[A-Z]{3}$/.test(idNumber)) {
      type = 'Specialty Area';
    } else if (/^[A-Z]{2}$/.test(idNumber)) {
      type = 'Category';
    }

    this.competencyTypeCache.set(comp.id, type);
    return type;
  }

  private ratingKey(contextKey: string): string {
    const teamId = this.getAssertionTeam(contextKey);
    return teamId ? `${contextKey}::${teamId}` : contextKey;
  }

  getRating(
    contextKey: string,
    competencyId: string,
  ): { levelId: string; comment: string } {
    const key = this.ratingKey(contextKey);
    const map = this.eventRatings.get(key);
    return map?.get(competencyId) ?? { levelId: '', comment: '' };
  }

  setRatingLevel(contextKey: string, competencyId: string, levelId: string) {
    this.keepAssertionTeam(contextKey);
    const key = this.ratingKey(contextKey);
    if (!this.eventRatings.has(key)) this.eventRatings.set(key, new Map());
    const existing = this.getRating(contextKey, competencyId);
    this.eventRatings.get(key).set(competencyId, { ...existing, levelId });
  }

  setRatingComment(contextKey: string, competencyId: string, comment: string) {
    this.keepAssertionTeam(contextKey);
    const key = this.ratingKey(contextKey);
    if (!this.eventRatings.has(key)) this.eventRatings.set(key, new Map());
    const existing = this.getRating(contextKey, competencyId);
    this.eventRatings.get(key).set(competencyId, { ...existing, comment });
  }

  /**
   * The context's Assess Team. Called many times per change detection, so the filter
   * preselect runs only after one of its inputs changed.
   */
  getAssertionTeam(contextKey: string): string {
    if (!this.assertionTeamPreselected.has(contextKey)) {
      this.preselectAssertionTeam(contextKey);
    }
    return this.assertionTeam.get(contextKey) ?? '';
  }

  /** Called when the user picks a team in Assess Team. */
  setAssertionTeam(contextKey: string, teamId: string) {
    this.assertionTeam.set(contextKey, teamId);
    this.assertionTeamSource.set(contextKey, 'picked');
  }

  /** Keeps the team a rating is being written for, whatever the filter does next. */
  private keepAssertionTeam(contextKey: string) {
    this.assertionTeam.set(contextKey, this.getAssertionTeam(contextKey));
    this.assertionTeamSource.set(contextKey, 'picked');
  }

  /**
   * Makes Assess Team follow the evidence Team filter when that names exactly one team
   * Assess Team offers (see assertionTeamSource). An assertion's team gives way only to a
   * filter the user changed, not to the filter an event starts with.
   */
  private preselectAssertionTeam(contextKey: string, filterChanged = false) {
    this.assertionTeamPreselected.add(contextKey);
    const source = this.assertionTeamSource.get(contextKey);
    if (source === 'picked' || (source === 'assertion' && !filterChanged))
      return;
    const teamIds = this.getSectionTeams(this.sectionKeyForContext(contextKey));
    const offered =
      teamIds.length === 1 &&
      this.getTeamsForContext(contextKey).some((t) => t.id === teamIds[0]);
    if (offered) {
      this.assertionTeam.set(contextKey, teamIds[0]);
      this.assertionTeamSource.set(contextKey, 'filter');
    } else if (source === 'filter') {
      this.assertionTeam.delete(contextKey);
      this.assertionTeamSource.delete(contextKey);
    }
  }

  /**
   * Whether the assessor can choose who on the context's team is rated: a team is chosen, its members are
   * known, and the MSEL does not hide names. Without the choice a rating goes to the whole team.
   */
  canChooseMembers(contextKey: string): boolean {
    if (this.hidesNames) return false;
    const teamId = this.getAssertionTeam(contextKey);
    return !!this.teamList.find((t) => t.id === teamId)?.users;
  }

  /** The members of the context's Assess Team, by name, those who cannot be rated included. */
  getTeamMembers(contextKey: string): AssessableMember[] {
    return this.assessableTeam(this.getAssertionTeam(contextKey)).members;
  }

  /** Whether the team has anyone who can be rated: a member who is neither the assessor nor an observer. */
  canRateAnyMember(contextKey: string): boolean {
    return (
      this.assessableTeam(this.getAssertionTeam(contextKey)).eligibleIds
        .length > 0
    );
  }

  /** The ids of the members a rating in this context goes to: everyone who can be rated, until narrowed. */
  getSelectedMembers(contextKey: string): string[] {
    const { eligibleIds } = this.assessableTeam(
      this.getAssertionTeam(contextKey),
    );
    return this.assertionMembers.get(this.ratingKey(contextKey)) ?? eligibleIds;
  }

  setSelectedMembers(contextKey: string, userIds: string[]) {
    this.keepAssertionTeam(contextKey);
    const { eligibleIds } = this.assessableTeam(
      this.getAssertionTeam(contextKey),
    );
    const key = this.ratingKey(contextKey);
    const selected = eligibleIds.filter((id) => userIds.includes(id));
    if (selected.length === eligibleIds.length) {
      this.assertionMembers.delete(key);
    } else {
      this.assertionMembers.set(key, selected);
    }
  }

  /** The Members field's text: "All members", or the names selected. */
  getSelectedMembersText(contextKey: string): string {
    const selected = this.getSelectedMembers(contextKey);
    return (
      this.membersText(
        this.getAssertionTeam(contextKey),
        selected.map((id) => ({ id, name: '' })),
      ) || 'All members'
    );
  }

  /**
   * Who a submitted rating went to: '' when nobody is named, "all members", names, or, when members were
   * rated differently, the names at each level: "Novice: Bob; Expert: Alice".
   */
  getRatedMembersText(contextKey: string, competencyId: string): string {
    if (this.hidesNames) return '';
    const rated = this.memberRatings.get(
      this.assertionKey(contextKey, competencyId),
    );
    if (!rated?.size) return '';
    const teamId = this.getAssertionTeam(contextKey);
    const byLevel = new Map<string, { id: string; name: string }[]>();
    for (const [id, { name, levelId }] of rated) {
      byLevel.set(levelId, [...(byLevel.get(levelId) ?? []), { id, name }]);
    }
    if (byLevel.size === 1) {
      const [members] = byLevel.values();
      return `to ${this.membersText(teamId, members) || 'all members'}`;
    }
    const levels = this.proficiencyLevels.filter((l) => byLevel.has(l.id));
    return [
      ...levels.map((l) => ({ id: l.id, name: l.name })),
      ...(byLevel.has('') ? [{ id: '', name: 'No rating' }] : []),
    ]
      .map((l) => `${l.name}: ${this.memberNames(teamId, byLevel.get(l.id))}`)
      .join('; ');
  }

  /** The members' names, or '' when they are everyone on the team who can be rated. */
  private membersText(
    teamId: string,
    members: { id: string; name: string }[],
  ): string {
    const { eligibleIds } = this.assessableTeam(teamId);
    const ids = new Set(members.map((m) => m.id));
    if (eligibleIds.length > 0 && eligibleIds.every((id) => ids.has(id)))
      return '';
    return this.memberNames(teamId, members);
  }

  // A member who has left the team keeps the name the statement gave them.
  private memberNames(
    teamId: string,
    members: { id: string; name: string }[],
  ): string {
    const onTeam = this.assessableTeam(teamId).members;
    return members
      .map((m) => onTeam.find((t) => t.id === m.id)?.name || m.name || m.id)
      .sort((a, b) => a.localeCompare(b))
      .join(', ');
  }

  /** Keeps a member's latest rating. */
  private recordMemberRating(
    assertionKey: string,
    userId: string,
    rating: MemberRating,
  ) {
    if (!this.memberRatings.has(assertionKey))
      this.memberRatings.set(assertionKey, new Map());
    const members = this.memberRatings.get(assertionKey);
    const known = members.get(userId);
    if (!known || rating.time > known.time) members.set(userId, rating);
  }

  /**
   * The team's members and who of them can be rated, by the API's rule: not the assessor, nor an observer
   * by team role or by Gallery role.
   */
  private assessableTeam(teamId: string): AssessableTeam {
    const assessorId = this.loggedInUserId();
    const cacheKey = `${teamId}|${assessorId ?? ''}`;
    const cached = this.assessableTeams.get(cacheKey);
    if (cached) return cached;

    const observerIds = new Set([
      ...this.userTeamRoleQuery
        .getAll()
        .filter(
          (r) => r.teamId === teamId && r.role?.toLowerCase() === 'observer',
        )
        .map((r) => r.userId),
      ...this.userMselRoleQuery
        .getAll()
        .filter(
          (r) =>
            r.mselId === this.msel.id && r.galleryExhibitRole === 'Observer',
        )
        .map((r) => r.userId),
    ]);
    const members = (this.teamList.find((t) => t.id === teamId)?.users ?? [])
      .map((user): AssessableMember => ({
        id: user.id,
        name: user.name || '',
        ineligibleReason:
          user.id === assessorId
            ? 'you'
            : observerIds.has(user.id)
              ? 'observer'
              : null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const eligibleIds = members
      .filter((m) => !m.ineligibleReason)
      .map((m) => m.id);
    const team = { members, eligibleIds };
    this.assessableTeams.set(cacheKey, team);

    // someone chosen may have left the team or become an observer since
    for (const [key, selected] of this.assertionMembers) {
      if (key.endsWith(`::${teamId}`))
        this.assertionMembers.set(
          key,
          selected.filter((id) => eligibleIds.includes(id)),
        );
    }
    return team;
  }

  /** Forgets every context's Assess Team, for another MSEL: its moves and events reuse the keys. */
  private resetAssertionTeams() {
    this.assertionMembers.clear();
    this.memberRatings.clear();
    this.assessableTeams.clear();
    this.assertionTeam.clear();
    this.assertionTeamSource.clear();
    this.assertionTeamPreselected.clear();
  }

  // Filter sections are keyed move-N, group-N-M and event-<id>; assessment contexts
  // are move-N, group-N-M and the bare event id.
  private sectionKeyForContext(contextKey: string): string {
    return contextKey.startsWith('move-') || contextKey.startsWith('group-')
      ? contextKey
      : `event-${contextKey}`;
  }

  private contextKeyForSection(sectionKey: string): string {
    return sectionKey.startsWith('event-')
      ? sectionKey.slice('event-'.length)
      : sectionKey;
  }

  /**
   * The CITE answers of the team chosen in Assess Team for this context, for
   * the move the context is in. Group and event rows show their move's answers.
   * A lookup only: ngDoCheck starts the loads. Null when no team is chosen.
   */
  getTeamResponses(
    contextKey: string,
    moveNumber: number,
  ): TeamResponsesState | null {
    const teamId = this.getAssertionTeam(contextKey);
    if (!teamId || moveNumber === null || moveNumber === undefined) {
      return null;
    }
    return (
      this.teamResponses.get(this.teamResponsesKey(teamId, moveNumber)) ?? null
    );
  }

  getTeamShortName(teamId: string): string {
    return this.teamList.find((t) => t.id === teamId)?.shortName ?? '';
  }

  /**
   * Loads the answers of every panel on screen that has none yet, and
   * re-reads a stale one when its panel comes back into view: a row
   * expanded, a team chosen, a filter cleared. Runs before the view is
   * checked, so the template only looks the answers up.
   */
  ngDoCheck() {
    const visible = this.visibleTeamResponses();
    for (const [key, target] of visible) {
      const state = this.teamResponses.get(key);
      if (
        !state ||
        (!this.shownTeamResponses.has(key) && this.isStale(state))
      ) {
        this.loadTeamResponses(key, target);
      }
    }
    this.shownTeamResponses = new Set(visible.keys());
  }

  /**
   * Reloads the answers on screen, alongside the xAPI statements, and drops
   * the rest so they load fresh when shown again.
   */
  refreshTeamResponses() {
    const visible = this.visibleTeamResponses();
    for (const key of [...this.teamResponses.keys()]) {
      if (!visible.has(key)) {
        this.dropTeamResponses(key);
      }
    }
    for (const [key, target] of visible) {
      if (!this.teamResponses.get(key)?.loading) {
        this.loadTeamResponses(key, target);
      }
    }
  }

  /** Re-reads the stale answers on screen. */
  private revalidateTeamResponses() {
    for (const [key, target] of this.visibleTeamResponses()) {
      const state = this.teamResponses.get(key);
      if (!state || this.isStale(state)) {
        this.loadTeamResponses(key, target);
      }
    }
  }

  /**
   * A non-answer (the move has not started, CITE could not be read, ...) or a
   * failed load is stale at once: whatever caused it may be fixed by now.
   * Answers are stale after TEAM_RESPONSES_STALE_MS.
   */
  private isStale(state: TeamResponsesState): boolean {
    if (state.loading) return false;
    if (
      state.error ||
      !state.responses?.status ||
      !SETTLED_TEAM_RESPONSE_STATUSES.has(state.responses.status)
    ) {
      return true;
    }
    return Date.now() - state.fetchedAt > TEAM_RESPONSES_STALE_MS;
  }

  /**
   * The team and move of every Team Responses panel the template renders: an
   * expanded row on a MSEL using CITE, with competencies and a team chosen.
   * Panels for the same team and move share one entry.
   */
  private visibleTeamResponses(): Map<
    string,
    { teamId: string; moveNumber: number }
  > {
    const visible = new Map<string, { teamId: string; moveNumber: number }>();
    if (
      !this.msel.id ||
      !this.msel.useCite ||
      this.teamList.length === 0 ||
      this.isFullyCollapsed
    ) {
      return visible;
    }
    const add = (contextKey: string, moveNumber: number) => {
      const teamId = this.getAssertionTeam(contextKey);
      if (teamId && moveNumber !== null && moveNumber !== undefined) {
        visible.set(this.teamResponsesKey(teamId, moveNumber), {
          teamId,
          moveNumber,
        });
      }
    };
    for (const row of this.displayRows) {
      if (row.type === 'move') {
        if (
          this.expandedMoveNumbers.has(row.moveNumber) &&
          this.getMoveCompetencies(row.moveNumber).length > 0
        ) {
          add('move-' + row.moveNumber, row.moveNumber);
        }
      } else if (row.type === 'group') {
        if (
          this.expandedGroupKeys.has(row.groupKey) &&
          this.getGroupCompetencies(row.groupKey).length > 0
        ) {
          add('group-' + row.groupKey, row.moveNumber);
        }
      } else if (row.event?.id) {
        if (
          this.expandedEventIds.has(row.event.id) &&
          this.getEventCompetencies(row.event.id).length > 0
        ) {
          add(row.event.id, row.moveNumber);
        }
      }
    }
    return visible;
  }

  private teamResponsesKey(teamId: string, moveNumber: number): string {
    return `${teamId}|${moveNumber}`;
  }

  /** Reads one team's answers, keeping the previous ones on screen meanwhile. */
  private loadTeamResponses(
    key: string,
    target: { teamId: string; moveNumber: number },
  ) {
    this.teamResponseLoads.get(key)?.unsubscribe();
    const previous = this.teamResponses.get(key);
    this.teamResponses.set(key, {
      ...target,
      loading: true,
      error: null,
      responses: previous?.responses ?? null,
      fetchedAt: previous?.fetchedAt ?? 0,
    });
    const mselId = this.msel.id;
    const load = this.citeService
      .getMselCiteTeamResponses(mselId, target.moveNumber, target.teamId)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe({
        next: (responses) => {
          if (this.msel.id !== mselId) return;
          this.teamResponses.set(key, {
            ...target,
            loading: false,
            error: null,
            responses,
            fetchedAt: Date.now(),
          });
        },
        error: () => {
          if (this.msel.id !== mselId) return;
          this.teamResponses.set(key, {
            ...target,
            loading: false,
            error: 'Team responses could not be loaded.',
            responses: this.teamResponses.get(key)?.responses ?? null,
            fetchedAt: Date.now(),
          });
        },
      });
    this.teamResponseLoads.set(key, load);
  }

  /** Forgets one team's answers, cancelling a read still in flight. */
  private dropTeamResponses(key: string) {
    this.teamResponseLoads.get(key)?.unsubscribe();
    this.teamResponseLoads.delete(key);
    this.teamResponses.delete(key);
  }

  /** Forgets every team's answers, for another MSEL. */
  private resetTeamResponses() {
    for (const load of this.teamResponseLoads.values()) {
      load.unsubscribe();
    }
    this.teamResponseLoads.clear();
    this.teamResponses.clear();
    this.shownTeamResponses.clear();
  }

  getTeamsForContext(contextKey: string): Team[] {
    // Get competencies for this context
    let competencies: Competency[] = [];
    if (contextKey.startsWith('move-')) {
      const moveNumber = parseInt(contextKey.replace('move-', ''), 10);
      competencies = this.baseMoveCompetencies.get(moveNumber) || [];
    } else if (contextKey.startsWith('group-')) {
      const groupKey = contextKey.replace('group-', '');
      competencies = this.baseGroupCompetencies.get(groupKey) || [];
    } else {
      competencies = this.baseEventCompetencies.get(contextKey) || [];
    }

    // If no team assignments exist or no competencies in context, return empty
    if (this.teamCompIdSets.size === 0 || competencies.length === 0) {
      return [];
    }

    // Get competency IDs in this context
    const contextCompIds = new Set(competencies.map((c) => c.id));

    // Filter teams to only those with assignments to these competencies
    const filteredTeams = this.teamList.filter((team) => {
      const teamCompIds = this.teamCompIdSets.get(team.id);
      if (!teamCompIds) return false;
      // Team has assignment if it has at least one competency from this context
      for (const compId of contextCompIds) {
        if (teamCompIds.has(compId)) return true;
      }
      return false;
    });

    // Return filtered list (empty if no teams have assignments)
    return filteredTeams;
  }

  assertionKey(eventId: string, competencyId: string): string {
    const teamId = this.getAssertionTeam(eventId);
    return `${eventId}:${competencyId}:${teamId}`;
  }

  canSubmitRating(eventId: string, competencyId: string): boolean {
    const rating = this.getRating(eventId, competencyId);
    const teamId = this.getAssertionTeam(eventId);
    return (
      !!rating.levelId &&
      !!teamId &&
      (!this.canChooseMembers(eventId) ||
        this.getSelectedMembers(eventId).length > 0) &&
      !this.submittingAssertions.has(this.assertionKey(eventId, competencyId))
    );
  }

  isRatingSubmitted(eventId: string, competencyId: string): boolean {
    return this.submittedAssertions.has(
      this.assertionKey(eventId, competencyId),
    );
  }

  submitRating(contextKey: string, competencyId: string) {
    const rating = this.getRating(contextKey, competencyId);
    if (!rating.levelId) return;
    const teamId = this.getAssertionTeam(contextKey);
    if (!teamId) {
      alert('Please select a team before submitting a competency assertion.');
      return;
    }
    const choosing = this.canChooseMembers(contextKey);
    const memberIds = choosing ? this.getSelectedMembers(contextKey) : [];
    if (choosing && memberIds.length === 0) return;
    const key = this.assertionKey(contextKey, competencyId);
    this.submittingAssertions.add(key);

    const baseUrl = this.apiUrl.endsWith('/') ? this.apiUrl : this.apiUrl + '/';
    const body: CompetencyAssertion = {
      mselId: this.msel.id,
      competencyId: competencyId,
      teamId: teamId || null,
      proficiencyLevelId: rating.levelId,
      comment: rating.comment || null,
    };

    // with no ids the API rates everyone on the team who can be, so they are sent only once narrowed
    if (choosing && this.assertionMembers.has(this.ratingKey(contextKey))) {
      body.userIds = memberIds;
    }

    if (contextKey.startsWith('move-')) {
      body.moveNumber = parseInt(contextKey.replace('move-', ''), 10);
    } else if (contextKey.startsWith('group-')) {
      const parts = contextKey.replace('group-', '').split('-');
      body.moveNumber = parseInt(parts[0], 10);
      body.groupNumber = parseInt(parts[1], 10);
    } else {
      body.scenarioEventId = contextKey;
    }

    this.http.post(`${baseUrl}api/xapi/assertions`, body).subscribe({
      next: () => {
        this.submittingAssertions.delete(key);
        this.submittedAssertions.add(key);
        for (const id of memberIds) {
          this.recordMemberRating(key, id, {
            name: '',
            levelId: rating.levelId,
            time: Date.now(),
          });
        }
      },
      error: (err) => {
        this.submittingAssertions.delete(key);
        // the API says why, for one a member who has just left the team
        this.errorHandler.handleError(err);
      },
    });
  }

  submitAllRatings(contextKey: string) {
    const comps = this.getContextCompetencies(contextKey);
    for (const comp of comps) {
      if (this.canSubmitRating(contextKey, comp.id)) {
        this.submitRating(contextKey, comp.id);
      }
    }
  }

  getContextCompetencies(contextKey: string): Competency[] {
    if (contextKey.startsWith('move-')) {
      return this.getMoveCompetencies(
        parseInt(contextKey.replace('move-', ''), 10),
      );
    } else if (contextKey.startsWith('group-')) {
      return this.getGroupCompetencies(contextKey.replace('group-', ''));
    }
    return this.getEventCompetencies(contextKey);
  }

  hasAnyRatings(contextKey: string): boolean {
    const key = this.ratingKey(contextKey);
    const map = this.eventRatings.get(key);
    if (!map) return false;
    for (const r of map.values()) {
      if (r.levelId) return true;
    }
    return false;
  }

  hasAnySubmittableRatings(contextKey: string): boolean {
    const comps = this.getContextCompetencies(contextKey);
    const teamId = this.getAssertionTeam(contextKey);
    if (!teamId) return false;
    for (const comp of comps) {
      if (this.canSubmitRating(contextKey, comp.id)) {
        return true;
      }
    }
    return false;
  }

  getLevelName(levelId: string): string {
    const level = this.proficiencyLevels.find((l) => l.id === levelId);
    return level ? `${level.name} (${level.value})` : '';
  }

  // The MSEL editor opens on the tab saved in the UI state, so save Data Fields first.
  openDataFields() {
    this.uiDataService.setMselTab('Data Fields');
    this.router.navigate(['/build'], { queryParams: { msel: this.msel.id } });
  }

  // --- Printed assessment report ---

  /**
   * Prints the assessment report. The print reads its own statements, whatever the view has read, so ratings saved
   * since are in it, and the MSEL image beside them. It then draws the report into the print-only area and prints it
   * the way the MSEL Playbook does: the area is copied into the page body, printed, and the page reloads. The API
   * leaves names out of the statements for whoever the MSEL hides them from, so if the MSEL hides or shows names at
   * any point before the page prints, the print starts again rather than print names read the other way.
   */
  printReport() {
    if (this.printPending || !this.msel?.id || !this.reportDataReady()) return;
    this.printPending = true;
    const setting = this.namesSettingChanges;
    // a print is of the MSEL it was asked for: if another MSEL is shown meanwhile, it is dropped
    const mselId = this.msel.id;
    const stop = () => {
      this.printing = false;
      this.printPending = false;
    };
    const startAgain = () => {
      stop();
      this.printReport();
    };
    const baseUrl = this.apiUrl.endsWith('/') ? this.apiUrl : this.apiUrl + '/';
    forkJoin({
      statements: this.http
        .get<{ statements?: XApiStatement[] } | XApiStatement[] | null>(
          `${baseUrl}api/xapi/statements`,
          {
            params: { mselId: this.msel.id },
          },
        )
        .pipe(
          // an answer with no list of statements is read as unreadable, so the report says so rather than show none
          map((response): XApiStatement[] | null => {
            const list = Array.isArray(response)
              ? response
              : response?.statements;
            return Array.isArray(list) ? list : null;
          }),
          catchError(() => of(null)),
        ),
      image: this.mselImageDataService.imageUrl(this.msel).pipe(
        take(1),
        catchError(() => of(null)),
      ),
    })
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe(({ statements, image }) => {
        if (this.msel?.id !== mselId) {
          stop();
          return;
        }
        if (this.namesSettingChanges !== setting) {
          startAgain();
          return;
        }
        this.reportImageUrl = image;
        this.report = this.buildAssessmentReport(statements);
        this.printedAt = new Date();
        this.printing = true;
        // a short wait so Angular draws the report before it is copied; cancelled if the view goes first
        this.printTimer = setTimeout(() => {
          this.printTimer = undefined;
          if (this.msel?.id !== mselId) {
            stop();
            return;
          }
          if (this.namesSettingChanges !== setting) {
            startAgain();
            return;
          }
          this.printDocument();
        }, 250);
      });
  }

  protected printDocument() {
    this.setPrintFooter();
    const printContents =
      this.document.getElementById('assessment-print-area')?.innerHTML ?? '';
    this.document.body.innerHTML = printContents;
    window.print();
    window.location.reload();
  }

  // Puts the MSEL name in the print footer; the page number is in the scss.
  private setPrintFooter() {
    const id = 'assessment-print-footer';
    let style = this.document.getElementById(id) as HTMLStyleElement | null;
    if (!style) {
      style = this.document.createElement('style');
      style.id = id;
      this.document.head.appendChild(style);
    }
    style.textContent = printFooterCss('assessment', this.msel.name);
  }

  formatDuration(totalSeconds: number): string {
    return formatPrintDuration(totalSeconds);
  }

  /**
   * The report as the view records it, summary first. Results roll the latest assertion of each competency, for each
   * team and inject (or move or group), up by objective, when the MSEL has a data field named for objectives, and by
   * competency. Then each of the MSEL's teams gets its assessed injects in time order and the injects it was not
   * assessed on.
   */
  buildAssessmentReport(statements: XApiStatement[] | null): AssessmentReport {
    // the current session's statements in time order, so the last one read for a competency, team and context is
    // the latest; null when they could not be read
    const read = currentSession(
      [...(statements ?? [])].sort((a, b) =>
        (a.timestamp || '').localeCompare(b.timestamp || ''),
      ),
    );
    const mselEventIds = new Set(this.mselScenarioEvents.map((e) => e.id));
    // the latest rating of each member; one that names no member is the whole team's, so it and the members'
    // ratings replace each other
    const latestByKey = new Map<string, Map<string, AssessmentAssertion>>();
    for (const stmt of read) {
      const assertion = this.readAssertion(stmt, mselEventIds);
      if (assertion) {
        const key = `${assertion.contextKey}:${assertion.competency.id}:${assertion.teamId}`;
        const latest =
          latestByKey.get(key) ?? new Map<string, AssessmentAssertion>();
        if (assertion.learnerId) latest.delete('');
        else latest.clear();
        latest.set(assertion.learnerId, assertion);
        latestByKey.set(key, latest);
      }
    }
    const assertions = [...latestByKey.values()].flatMap((latest) =>
      this.shareRatings([...latest.values()]),
    );

    const levelName = (scoreRaw: number | null): string => {
      if (scoreRaw == null) return 'No rating';
      return (
        this.proficiencyLevels.find((l) => l.value === scoreRaw)?.name ||
        `Score ${scoreRaw}`
      );
    };
    const usedLevels = new Set(assertions.map((a) => levelName(a.scoreRaw)));
    const scaleNames = this.proficiencyLevels.map((l) => l.name || '');
    const levels = [
      ...scaleNames.filter((n) => usedLevels.has(n)),
      ...[...usedLevels].filter((n) => !scaleNames.includes(n)).sort(),
    ];
    // a team counts once at a level for a competency on an inject, however many members or comments that took
    const countLevels = (list: AssessmentAssertion[]) =>
      levels.map(
        (level) =>
          new Set(
            list
              .filter((a) => levelName(a.scoreRaw) === level)
              .map((a) => `${a.contextKey}:${a.competency.id}:${a.teamId}`),
          ).size,
      );

    const events = [...this.mselScenarioEvents]
      .filter((e) => !this.msel.id || !e.mselId || e.mselId === this.msel.id)
      .sort((a, b) => (+a.deltaSeconds || 0) - (+b.deltaSeconds || 0));
    const eventIds = new Set(events.map((e) => e.id));

    // --- results by competency: every competency an inject exercises or an assertion rates ---
    const competencies = new Map<string, Competency>();
    for (const event of events) {
      for (const comp of this.baseEventCompetencies.get(event.id) ?? [])
        competencies.set(comp.id, comp);
    }
    for (const a of assertions) competencies.set(a.competency.id, a.competency);
    const competencyRows: AssessmentMeasureRow[] = [...competencies.values()]
      .sort((a, b) =>
        (a.idNumber ?? '').localeCompare(b.idNumber ?? '', undefined, {
          numeric: true,
          sensitivity: 'base',
        }),
      )
      .map((comp) => {
        const injects = events.filter((e) =>
          (this.baseEventCompetencies.get(e.id) ?? []).some(
            (c) => c.id === comp.id,
          ),
        );
        const rated = assertions.filter((a) => a.competency.id === comp.id);
        return {
          code: comp.idNumber || '',
          name: comp.shortName || comp.description || '',
          injects: injects.length,
          assessed: injects.filter((e) =>
            rated.some((a) => a.contextKey === e.id),
          ).length,
          levelCounts: countLevels(rated),
        };
      });

    // --- results by objective, when the MSEL has an objective data field ---
    const objectiveField = this.allDataFields.find(
      (df) =>
        /objective/i.test(df.name || '') &&
        df.dataType?.toString() !== 'Competency',
    );
    const objectiveRows: AssessmentMeasureRow[] = [];
    if (objectiveField) {
      const byObjective = new Map<string, string[]>();
      for (const event of events) {
        // read straight from the values: the field need not be one the assessors see
        const objective = plainText(
          this.dataValues.find(
            (v) =>
              v.scenarioEventId === event.id &&
              v.dataFieldId === objectiveField.id,
          )?.value,
        );
        if (objective)
          byObjective.set(objective, [
            ...(byObjective.get(objective) ?? []),
            event.id,
          ]);
      }
      for (const [objective, ids] of byObjective) {
        // a rating of a whole move or group counts for an objective when one of the objective's injects in it
        // exercises the competency rated
        const competenciesIn = new Map<string, Set<string>>();
        for (const id of ids) {
          const nums = this.eventMoveAndGroup[id];
          if (!nums) continue;
          const exercised = (this.baseEventCompetencies.get(id) ?? []).map(
            (c) => c.id,
          );
          for (const key of [
            `move-${+nums[0]}`,
            `group-${+nums[0]}-${+nums[1]}`,
          ]) {
            const set = competenciesIn.get(key) ?? new Set<string>();
            exercised.forEach((c) => set.add(c));
            competenciesIn.set(key, set);
          }
        }
        const rated = assertions.filter(
          (a) =>
            ids.includes(a.contextKey) ||
            !!competenciesIn.get(a.contextKey)?.has(a.competency.id),
        );
        objectiveRows.push({
          code: '',
          name: objective,
          injects: ids.length,
          assessed: ids.filter((id) => rated.some((a) => a.contextKey === id))
            .length,
          levelCounts: countLevels(rated),
        });
      }
    }

    // --- one page per team, plus "No team" for assertions on no team of the MSEL ---
    const teams = this.reportTeams();
    const teamIds = new Set(teams.map((t) => t.id));
    const sections = teams.map((t) => ({
      teamId: t.id,
      name: t.name || t.shortName || '',
    }));
    if (assertions.some((a) => !teamIds.has(a.teamId))) {
      sections.push({ teamId: '', name: 'No team' });
    }
    const kindOrder = { move: 0, group: 1, event: 2 };
    const reportTeams = sections.map((section) => {
      const mine = assertions.filter((a) =>
        section.teamId ? a.teamId === section.teamId : !teamIds.has(a.teamId),
      );
      const byContext = new Map<string, ReportAssertion[]>();
      for (const a of mine)
        byContext.set(a.contextKey, [
          ...(byContext.get(a.contextKey) ?? []),
          a,
        ]);

      const rows: AssessmentReportRow[] = [];
      for (const [contextKey, list] of byContext) {
        const row = this.reportRow(contextKey, events);
        if (!row) continue;
        row.ratings = list
          .map((a) => ({
            competency: a.competency,
            level: levelName(a.scoreRaw),
            members: a.learners.length
              ? this.membersText(a.teamId, a.learners)
              : '',
            comment: a.comment,
          }))
          .sort((x, y) =>
            (x.competency.idNumber ?? '').localeCompare(
              y.competency.idNumber ?? '',
              undefined,
              { numeric: true },
            ),
          );
        rows.push(row);
      }
      rows.sort(
        (a, b) =>
          a.deltaSeconds - b.deltaSeconds ||
          kindOrder[a.kind] - kindOrder[b.kind],
      );

      const team: AssessmentReportTeam = {
        teamId: section.teamId,
        name: section.name,
        rows,
        assessedInjectCount: rows.filter(
          (r) => r.kind === 'event' && eventIds.has(r.key),
        ).length,
        notAssessed: section.teamId
          ? events
              .filter(
                (e) =>
                  !byContext.has(e.id) &&
                  this.isAssessableFor(e.id, section.teamId),
              )
              .map((e) => this.injectTitle(e))
          : [],
        levelCounts: countLevels(mine),
      };
      return team;
    });

    return {
      objectiveField: objectiveRows.length ? objectiveField.name : null,
      objectives: objectiveRows,
      competencies: competencyRows,
      levels,
      teams: reportTeams,
      // as the statements name them: the API leaves names out for whoever the MSEL hides them from
      assessors: [
        ...new Set(assertions.map((a) => a.assessor).filter((a) => a)),
      ].sort(),
      injectCount: events.length,
      statementsUnavailable: statements === null,
    };
  }

  // Members given the same rating and comment share one, as they did when the assessor submitted it.
  private shareRatings(latest: AssessmentAssertion[]): ReportAssertion[] {
    const shared = new Map<string, ReportAssertion>();
    for (const a of latest) {
      const key = JSON.stringify([a.scoreRaw, a.comment]);
      if (!shared.has(key)) shared.set(key, { ...a, learners: [] });
      if (a.learnerId)
        shared.get(key).learners.push({ id: a.learnerId, name: a.learnerName });
    }
    return [...shared.values()];
  }

  // the moves that have a description, which says what each move is for
  get reportMoves(): Move[] {
    return this.moveList.filter((m) => (m.description || '').trim());
  }

  // the MSEL's teams, by name
  private reportTeams(): Team[] {
    const teams = this.msel.teams?.length
      ? this.msel.teams
      : this.teamList.filter((t) => t.mselId === this.msel.id);
    return [...teams].sort((a, b) =>
      (a.name || a.shortName || '').localeCompare(b.name || b.shortName || ''),
    );
  }

  // Whether the view would ask for this team's assessment on the event: it has competencies, and the team has one of
  // them assigned (or the MSEL assigns competencies to no team).
  private isAssessableFor(eventId: string, teamId: string): boolean {
    const comps = this.baseEventCompetencies.get(eventId);
    if (!comps?.length) return false;
    if (this.teamCompIdSets.size === 0) return true;
    const teamComps = this.teamCompIdSets.get(teamId);
    return !!teamComps && comps.some((c) => teamComps.has(c.id));
  }

  // read straight from the values, as the objective is: the Title field need not be one the assessors see
  private injectTitle(event: ScenarioEvent): string {
    const titleField = this.allDataFields.find((df) => df.name === 'Title');
    const value = titleField
      ? this.dataValues.find(
          (v) =>
            v.scenarioEventId === event.id && v.dataFieldId === titleField.id,
        )?.value
      : undefined;
    return plainText(value) || 'Untitled inject';
  }

  // each event's move and group numbers by event id: what getMoveAndGroupNumbers returns, whatever its declared type
  private get eventMoveAndGroup(): Record<string, number[]> {
    return this.moveAndGroupNumbers as unknown as Record<string, number[]>;
  }

  private reportRow(
    contextKey: string,
    events: ScenarioEvent[],
  ): AssessmentReportRow | null {
    const moveMatch = /^move-(\d+)$/.exec(contextKey);
    if (moveMatch) {
      const moveNumber = +moveMatch[1];
      const move = this.moveList.find((m) => +m.moveNumber === moveNumber);
      return {
        key: contextKey,
        kind: 'move',
        title: `Move ${moveNumber} (whole move)`,
        deltaSeconds: +(move?.deltaSeconds ?? 0) || 0,
        ratings: [],
      };
    }
    const groupMatch = /^group-(\d+)-(\d+)$/.exec(contextKey);
    if (groupMatch) {
      const moveNumber = +groupMatch[1];
      const groupNumber = +groupMatch[2];
      const first = events.find((e) => {
        const nums = this.eventMoveAndGroup[e.id];
        return nums && +nums[0] === moveNumber && +nums[1] === groupNumber;
      });
      return {
        key: contextKey,
        kind: 'group',
        title: `Move ${moveNumber}, Group ${groupNumber} (whole group)`,
        deltaSeconds: +(first?.deltaSeconds ?? 0) || 0,
        ratings: [],
      };
    }
    const event = events.find((e) => e.id === contextKey);
    if (!event) return null;
    return {
      key: contextKey,
      kind: 'event',
      title: this.injectTitle(event),
      deltaSeconds: +event.deltaSeconds || 0,
      ratings: [],
    };
  }
  ngOnDestroy() {
    clearTimeout(this.printTimer);
    this.unsubscribe$.next(null);
    this.unsubscribe$.complete();
  }
}
