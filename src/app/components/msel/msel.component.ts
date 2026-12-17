// Copyright 2022 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.
import {
  Component,
  OnDestroy,
  effect,
  inject,
  input,
  output,
  viewChild,
  viewChildren,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { CrucibleDialogService } from '@cmusei/crucible-common';
import { MselInfoComponent } from '../msel-info/msel-info.component';
import { MselPagesComponent } from '../msel-pages/msel-pages.component';
import { Subject, Observable } from 'rxjs';
import { filter, map, takeUntil } from 'rxjs/operators';
import { Theme, ComnAuthQuery } from '@cmusei/crucible-common';
import {
  AutomationRunKind,
  CatalogUnit,
  Msel,
  SystemPermission,
} from 'src/app/generated/blueprint.api';
import { AutomationRunDataService } from 'src/app/data/automation-run/automation-run-data.service';
import { AutomationTaskDataService } from 'src/app/data/automation-task/automation-task-data.service';
import { MselExecutionDataService } from 'src/app/data/msel-execution/msel-execution-data.service';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { UserMselRoleQuery } from 'src/app/data/user-msel-role/user-msel-role.query';
import {
  canFacilitate,
  canViewFacilitator,
} from 'src/app/utilities/facilitator-msels';
import { FacilitatorViewComponent } from '../facilitator-view/facilitator-view.component';
import { CardDataService } from 'src/app/data/card/card-data.service';
import { CardTeamDataService } from 'src/app/data/team/card-team-data.service';
import { CatalogDataService } from 'src/app/data/catalog/catalog-data.service';
import { CatalogUnitDataService } from 'src/app/data/catalog-unit/catalog-unit-data.service';
import { CiteActionDataService } from 'src/app/data/cite-action/cite-action-data.service';
import { CiteDutyDataService } from 'src/app/data/cite-duty/cite-duty-data.service';
import { DataFieldDataService } from 'src/app/data/data-field/data-field-data.service';
import { DataOptionDataService } from 'src/app/data/data-option/data-option-data.service';
import { DataValueDataService } from 'src/app/data/data-value/data-value-data.service';
import { InvitationDataService } from 'src/app/data/invitation/invitation-data.service';
import { MoveDataService } from 'src/app/data/move/move-data.service';
import { MselDataService, MselPlus } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import { MselPageDataService } from 'src/app/data/msel-page/msel-page-data.service';
import { MselTechniqueDataService } from 'src/app/data/msel-technique/msel-technique-data.service';
import { MselCountermeasureDataService } from 'src/app/data/msel-technique/msel-countermeasure-data.service';
import { MatTabGroup, MatTab } from '@angular/material/tabs';
import { MselUnitDataService } from 'src/app/data/msel-unit/msel-unit-data.service';
import { MselUnitQuery } from 'src/app/data/msel-unit/msel-unit.query';
import { OrganizationDataService } from 'src/app/data/organization/organization-data.service';
import { ScenarioEventDataService } from 'src/app/data/scenario-event/scenario-event-data.service';
import { TeamDataService } from 'src/app/data/team/team-data.service';
import { TeamUserDataService } from 'src/app/data/team-user/team-user-data.service';
import { UnitDataService } from 'src/app/data/unit/unit-data.service';
import { UIDataService } from 'src/app/data/ui/ui-data.service';
import { UserDataService } from 'src/app/data/user/user-data.service';
import { UserMselRoleDataService } from 'src/app/data/user-msel-role/user-msel-role-data.service';
import { UserTeamRoleDataService } from 'src/app/data/user-team-role/user-team-role-data.service';
import { XApiService } from 'src/app/services/xapi/xapi.service';
import {
  MatDrawerContainer,
  MatDrawer,
  MatDrawerContent,
} from '@angular/material/sidenav';
import {
  ResizableDirective,
  ResizeHandleDirective,
} from 'angular-resizable-element';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatList, MatDivider, MatListItem } from '@angular/material/list';
import { AsyncPipe } from '@angular/common';
import { MselContributorsComponent } from '../msel-contributors/msel-contributors.component';
import { MselTeamsComponent } from '../msel-teams/msel-teams.component';
import { DataFieldListComponent } from '../data-field-list/data-field-list.component';
import { OrganizationListComponent } from '../organization-list/organization-list.component';
import { MselNetworksComponent } from '../msel-networks/msel-networks.component';
import { MoveListComponent } from '../move-list/move-list.component';
import { MselPlayerTabComponent } from '../msel-player-tab/msel-player-tab.component';
import { CardListComponent } from '../card-list/card-list.component';
import { CiteActionListComponent } from '../cite-action-list/cite-action-list.component';
import { CiteDutyListComponent } from '../cite-duty-list/cite-duty-list.component';
import { MselCompetenciesComponent } from '../msel-competencies/msel-competencies.component';
import { MselTechniquesComponent } from '../msel-techniques/msel-techniques.component';
import { ScenarioEventListComponent } from '../scenario-event-list/scenario-event-list.component';
import { MselViewComponent } from '../msel-view/msel-view.component';
import { AssessorViewComponent } from '../assessor-view/assessor-view.component';
import { InvitationListComponent } from '../invitation-list/invitation-list.component';
import { MselPlaybookComponent } from '../msel-playbook/msel-playbook.component';
import { MselAssistantComponent } from '../msel-assistant/msel-assistant.component';
import { MselAiBuildComponent } from '../msel-ai-build/msel-ai-build.component';
import { MselAiBuildService } from 'src/app/data/msel/msel-ai-build.service';
import { MselScoringModelTabComponent } from '../msel-scoring-model-tab/msel-scoring-model-tab.component';
import { MselCasterTabComponent } from '../msel-caster-tab/msel-caster-tab.component';
import { reloadOnReconnect } from 'src/app/services/hub-reconnect.service';
import { PlayerApplicationDataService } from 'src/app/data/player-application/player-application-data.service';
import { SignalRService } from 'src/app/services/signalr.service';

const ASSISTANT_DEFAULT_WIDTH = 420;
const ASSISTANT_MIN_WIDTH = 320;
// never so wide the tabs have no room
const ASSISTANT_MAX_VIEWPORT_SHARE = 0.8;
const ASSISTANT_WIDTH_KEY = 'blueprint.askAiPanelWidth';

@Component({
  selector: 'app-msel',
  templateUrl: './msel.component.html',
  styleUrls: ['./msel.component.scss'],
  imports: [
    MatDrawerContainer,
    MatDrawer,
    MatIconButton,
    MatIcon,
    MatList,
    MatDivider,
    MatListItem,
    MatDrawerContent,
    MselInfoComponent,
    MselPagesComponent,
    MselContributorsComponent,
    MselTeamsComponent,
    DataFieldListComponent,
    OrganizationListComponent,
    MselNetworksComponent,
    MoveListComponent,
    MselPlayerTabComponent,
    CardListComponent,
    CiteActionListComponent,
    CiteDutyListComponent,
    MselCompetenciesComponent,
    MselTechniquesComponent,
    ScenarioEventListComponent,
    MselViewComponent,
    AssessorViewComponent,
    FacilitatorViewComponent,
    InvitationListComponent,
    MselPlaybookComponent,
    MselScoringModelTabComponent,
    MselAssistantComponent,
    MselAiBuildComponent,
    ResizableDirective,
    ResizeHandleDirective,
    MselCasterTabComponent,
    AsyncPipe,
  ],
})
export class MselComponent implements OnDestroy {
  private permissionDataService = inject(PermissionDataService);

  // AI is a permission of its own, on top of editing
  canUseAi(): boolean {
    return this.permissionDataService.canUseAi();
  }

  // continuing, taking over or discarding an AI build, which deletes the MSEL, the API leaves to its owners and to a caller
  // with EditMsels
  canBuildThisMsel(): boolean {
    return (
      !!this.canEditMsel() ||
      this.mselRoles.hasRole(this.loggedInUserId(), '').owner
    );
  }

  // Ask AI changes the MSEL, so its owners and editors may use it, as the API allows, as well as a caller with EditMsels
  canChangeThisMsel(): boolean {
    if (this.canEditMsel()) {
      return true;
    }
    return this.mselRoles.hasRole(this.loggedInUserId(), '').editor;
  }
  private activatedRoute = inject(ActivatedRoute);
  private router = inject(Router);
  private cardDataService = inject(CardDataService);
  private cardTeamDataService = inject(CardTeamDataService);
  private catalogDataService = inject(CatalogDataService);
  private catalogUnitDataService = inject(CatalogUnitDataService);
  private citeActionDataService = inject(CiteActionDataService);
  private citeDutyDataService = inject(CiteDutyDataService);
  private dataFieldDataService = inject(DataFieldDataService);
  private dataOptionDataService = inject(DataOptionDataService);
  private dataValueDataService = inject(DataValueDataService);
  private invitationDataService = inject(InvitationDataService);
  private moveDataService = inject(MoveDataService);
  private mselDataService = inject(MselDataService);
  private mselPageDataService = inject(MselPageDataService);
  private mselUnitDataService = inject(MselUnitDataService);
  private mselQuery = inject(MselQuery);
  private mselTechniqueDataService = inject(MselTechniqueDataService);
  private mselCountermeasureDataService = inject(MselCountermeasureDataService);
  private mselUnitQuery = inject(MselUnitQuery);
  private organizationDataService = inject(OrganizationDataService);
  private scenarioEventDataService = inject(ScenarioEventDataService);
  private teamDataService = inject(TeamDataService);
  private teamUserDataService = inject(TeamUserDataService);
  private unitDataService = inject(UnitDataService);
  private uiDataService = inject(UIDataService);
  private userDataService = inject(UserDataService);
  private userMselRoleDataService = inject(UserMselRoleDataService);
  private userTeamRoleDataService = inject(UserTeamRoleDataService);
  private authQuery = inject(ComnAuthQuery);
  private dialogService = inject(CrucibleDialogService);
  private xApiService = inject(XApiService);
  private userMselRoleQuery = inject(UserMselRoleQuery);
  private automationTaskDataService = inject(AutomationTaskDataService);
  private automationRunDataService = inject(AutomationRunDataService);
  private executionDataService = inject(MselExecutionDataService);
  private mselAiBuildService = inject(MselAiBuildService);
  private playerApplicationDataService = inject(PlayerApplicationDataService);
  private signalRService = inject(SignalRService);

  readonly loggedInUserId = input<string>(undefined);
  readonly canEditMsel = input<boolean>(undefined);
  readonly canAccessAdminSection = input<boolean>(undefined);
  readonly canEditCheckboxes = input(false);
  readonly userTheme$ = input<Observable<Theme>>(undefined);
  readonly deleteThisMsel = output<string>();
  readonly tabGroup0 = viewChild<MatTabGroup>('tabGroup0');
  readonly tabs = viewChildren<MatTab>('MatTab');
  readonly mselInfoComponent = viewChild(MselInfoComponent);
  readonly pagesTab = viewChild(MselPagesComponent);
  readonly scoringModelTab = viewChild(MselScoringModelTabComponent);
  readonly playerTab = viewChild(MselPlayerTabComponent);
  readonly casterTab = viewChild(MselCasterTabComponent);
  tabList: string[] = [
    'Info',
    'Contributors',
    'Competencies',
    'Techniques',
    'Data Fields',
    'Teams',
    'Organizations',
    'Networks',
    'Moves',
    'Player',
    'Caster',
    'Gallery Cards',
    'Scoring Model',
    'Actions',
    'Duties',
    'MSEL Pages',
    'Scenario Events',
    'Exercise View',
    'Assessor View',
    'Facilitator View',
    'MSEL Playbook',
    'Invitations',
  ];
  fontIconList = new Map<string, string>([
    ['Info', 'mdi-note-outline'],
    ['Contributors', 'mdi-account-edit'],
    ['Teams', 'mdi-account-multiple'],
    ['Data Fields', 'mdi-view-column-outline'],
    ['Organizations', 'mdi-office-building-outline'],
    ['Networks', 'mdi-lan'],
    ['Moves', 'mdi-gamepad'],
    ['Player', 'mdi-apps'],
    ['Caster', 'mdi-terraform'],
    ['Gallery Cards', 'mdi-view-grid-outline'],
    ['Scoring Model', 'mdi-clipboard-list-outline'],
    ['Actions', 'mdi-clipboard-check-outline'],
    ['Duties', 'mdi-clipboard-account-outline'],
    ['MSEL Pages', 'mdi-file-document-multiple-outline'],
    ['Competencies', 'mdi-certificate-outline'],
    ['Techniques', 'mdi-shield-bug-outline'],
    ['Scenario Events', 'mdi-chart-timeline'],
    ['Exercise View', 'mdi-eye-outline'],
    ['Assessor View', 'mdi-clipboard-check-multiple-outline'],
    ['Facilitator View', 'mdi-robot-outline'],
    ['MSEL Playbook', 'mdi-book'],
    ['Invitations', 'mdi-email-open-outline'],
  ]);
  private unsubscribe$ = new Subject();
  private msel: Msel = { name: '' };
  // the active MSEL with its role checks; the store holds plain objects
  private mselRoles = new MselPlus();
  selectedTab = '';
  defaultTab = 'Info';
  selectedIndex = 1;
  selectedMselId = '';
  // The contributor units the MSEL's users were last loaded with; undefined until they load.
  private contributorUnitIds: string;
  sideNavCollapsed = false;
  // the Ask AI panel, which stays open while the planner moves between tabs
  assistantOpen = false;
  // how wide the Ask AI panel is; the planner drags its left edge to change it
  assistantWidth = this.clampAssistantWidth(
    Number(localStorage.getItem(ASSISTANT_WIDTH_KEY)) ||
      ASSISTANT_DEFAULT_WIDTH,
  );
  theme$: Observable<Theme>;
  // the Facilitator View tab: who can open it, who can act on it, and the MSEL its runs were read for
  canViewFacilitatorTab = false;
  canFacilitateTab = false;
  private facilitationLoadedFor = '';
  private permissionsLoaded = false;

  constructor() {
    // restore the saved tab before the active MSEL, which can arrive at once, checks it; a saved name that is no
    // longer a tab (CITE Actions and CITE Duties were renamed) opens the default tab; Player Apps became Player
    this.selectedTab = this.uiDataService.getMselTab();
    if (this.selectedTab === 'Player Apps') {
      this.selectedTab = 'Player';
      this.uiDataService.setMselTab(this.selectedTab);
    }
    this.keepSelectedTabShown(this.tabList);
    this.theme$ = this.authQuery.userTheme$;
    // subscribe to route changes
    this.activatedRoute.queryParamMap
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((params) => {
        // load the selected MSEL data
        const mselId = params.get('msel');
        if (mselId && this.selectedMselId !== mselId) {
          this.selectedMselId = mselId;
          // Log xAPI viewed statement
          // a MSEL still being created from its design is loaded once it exists
          if (!this.mselAiBuildService.isCreating(mselId)) {
            this.xApiService.viewedMsel(mselId).subscribe();
            this.mselDataService.setActive(mselId);
            this.loadMsel(mselId);
          }
        }
      });
    this.mselAiBuildService.created$
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe(({ requestedId, mselId }) => {
        if (requestedId !== this.selectedMselId) {
          return;
        }
        // the page was opened before the MSEL existed, so its SignalR group could not be joined then; it joins the MSEL's
        // actual id, which the server gives when the one the page asked for was taken
        this.signalRService.selectMsel(mselId);
        // the id the page was opened under was taken, so the MSEL has another
        if (mselId !== requestedId) {
          void this.router.navigate([], {
            queryParams: { msel: mselId },
            queryParamsHandling: 'merge',
          });
          return;
        }
        this.xApiService.viewedMsel(mselId).subscribe();
        this.mselDataService.setActive(mselId);
        this.loadMsel(mselId);
      });
    // a build with AI that finishes adds pages, Player applications and CITE settings, which are loaded again
    this.mselAiBuildService.finished$
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((mselId) => {
        if (mselId === this.selectedMselId) {
          this.mselDataService.setActive(mselId);
          this.loadMsel(mselId);
          // the Info tab loads pages, Player applications and the scoring model only when the MSEL changes, so what the
          // finish added is loaded here
          this.mselPageDataService.loadByMsel(mselId);
          this.playerApplicationDataService.loadByMsel(mselId);
          this.mselDataService.scoringModelChanged$.next(mselId);
        }
      });
    // subscribe to the active MSEL
    (this.mselQuery.selectActive() as Observable<Msel>)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((msel) => {
        if (msel) {
          this.msel = msel;
          this.mselRoles = Object.assign(new MselPlus(), msel);
          this.updateFacilitatorAccess();
          // a saved tab this MSEL's settings hide (CITE, Player or Gallery not used) would show nothing; the
          // Facilitator View tab waits for the roles and permissions that decide it
          if (this.selectedTab === 'Facilitator View') {
            this.keepSelectedTabShownOnceLoaded();
          } else {
            this.keepSelectedTabShown(this.getTabListItems());
          }
        } else {
          this.msel = { name: '' };
        }
      });
    // the user arrives as an input, after the MSEL and its roles may have
    effect(() => {
      this.loggedInUserId();
      this.updateFacilitatorAccess();
      this.keepSelectedTabShownOnceLoaded();
    });
    // the roles and the permissions decide whether the Facilitator View tab is shown
    this.userMselRoleQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe(() => {
        this.updateFacilitatorAccess();
        this.keepSelectedTabShownOnceLoaded();
      });
    this.permissionDataService
      .load()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe(() => {
        this.permissionsLoaded = true;
        this.updateFacilitatorAccess();
        this.keepSelectedTabShownOnceLoaded();
      });
    // subscribe to mselUnits to reload users when contributors change
    this.mselUnitQuery
      .selectAll()
      .pipe(
        // skip the units still in the store while this MSEL's are loading
        filter(() => !this.mselUnitQuery.getValue().loading),
        map((mselUnits) =>
          mselUnits
            .map((mu) => mu.unitId)
            .sort()
            .join(),
        ),
        takeUntil(this.unsubscribe$),
      )
      .subscribe((unitIds) => {
        const mselId = this.activatedRoute.snapshot.queryParamMap.get('msel');
        // The users loaded with the MSEL already include its first contributors.
        if (
          mselId &&
          this.contributorUnitIds !== undefined &&
          unitIds !== this.contributorUnitIds
        ) {
          this.userDataService.loadByMsel(mselId).subscribe();
        }
        this.contributorUnitIds = unitIds;
      });
    // load units
    this.unitDataService.load();
    // load the organization templates
    this.organizationDataService.loadTemplates();
    // a new hub connection missed what was broadcast while the old one was down
    reloadOnReconnect(() => {
      if (this.selectedMselId) {
        this.loadMsel(this.selectedMselId);
      }
      this.unitDataService.load();
      this.organizationDataService.loadTemplates();
      // the Facilitator View tab's tasks, runs and position too, which the MSEL's load does not read
      this.facilitationLoadedFor = '';
      if (this.selectedTab === 'Facilitator View') {
        this.loadFacilitation();
      }
    });
    // set the side nav expansion
    this.sideNavCollapsed = this.uiDataService.isNavCollapsed();
  }

  /** Loads the MSEL and everything its tabs show. */
  /**
   * Who can open and act on the Facilitator View tab, from the MSEL's roles in the role store and the system
   * permissions. The roles and the permissions may arrive after the MSEL, so this runs as each does.
   */
  private updateFacilitatorAccess() {
    const userId = this.loggedInUserId();
    if (!this.msel?.id || !userId) {
      this.canViewFacilitatorTab = false;
      this.canFacilitateTab = false;
      return;
    }
    const msel: Msel = {
      ...this.msel,
      userMselRoles: [
        ...(this.msel.userMselRoles ?? []),
        ...this.userMselRoleQuery
          .getAll()
          .filter((r) => r.mselId === this.msel.id && r.userId === userId),
      ],
    };
    this.canViewFacilitatorTab = canViewFacilitator(
      msel,
      userId,
      this.permissionDataService.hasPermission(SystemPermission.ViewMsels),
    );
    this.canFacilitateTab = canFacilitate(
      msel,
      userId,
      this.permissionDataService.hasPermission(SystemPermission.EditMsels),
    );
    if (this.selectedTab === 'Facilitator View') {
      this.loadFacilitation();
    }
  }

  /** What the Facilitator View shows beyond the MSEL's own data: its tasks, its exercise runs and its position. */
  private loadFacilitation() {
    const mselId = this.msel?.id;
    if (
      !mselId ||
      !this.canViewFacilitatorTab ||
      this.facilitationLoadedFor === mselId
    ) {
      return;
    }
    this.facilitationLoadedFor = mselId;
    this.automationTaskDataService.loadByMsel(mselId);
    this.automationRunDataService.loadByMsel(
      mselId,
      AutomationRunKind.Exercise,
    );
    this.executionDataService.load(mselId);
  }

  private loadMsel(mselId: string) {
    // the users loaded with the MSEL include its contributors' members
    this.contributorUnitIds = undefined;
    this.mselDataService.loadById(mselId);
    // load the MSELs moves
    this.moveDataService.loadByMsel(mselId);
    // load the gallery cards and cardTeams
    this.cardDataService.loadByMsel(mselId);
    this.cardTeamDataService.getCardTeamsFromApi(mselId);
    // load CITE Actions and Roles
    this.citeActionDataService.loadByMsel(mselId);
    this.citeDutyDataService.loadByMsel(mselId);
    // load the MSEL Teams
    this.teamDataService.loadByMsel(mselId);
    // load the MSEL organizations and templates
    this.organizationDataService.loadByMsel(mselId);
    // load data fields, options, and values
    this.dataFieldDataService.loadByMsel(mselId);
    this.dataOptionDataService.loadByMsel(mselId);
    this.dataValueDataService.loadByMsel(mselId);
    // load scenario events
    this.scenarioEventDataService.loadByMsel(mselId);
    // load user msel roles
    this.userMselRoleDataService.loadByMsel(mselId);
    // load msel units
    this.mselUnitDataService.loadByMsel(mselId);
    // load user team roles
    this.userTeamRoleDataService.loadByMsel(mselId);
    // load the MSEL organizations and templates
    this.invitationDataService.loadByMsel(mselId);
    // load the Msel TeamUsers
    this.teamUserDataService.loadByMsel(mselId);
    // load the Catalogs
    this.catalogDataService.loadMine();
    // load the users
    this.userDataService.loadByMsel(mselId).subscribe();
  }

  tabChange(tabName: string) {
    const doTabChange = () => {
      if (tabName === 'Back') {
        this.uiDataService.setMselTab(this.defaultTab);
        this.router.navigate([], {
          queryParams: {},
        });
      } else {
        this.uiDataService.setMselTab(tabName);
        this.selectedTab = tabName;
        if (tabName === 'Facilitator View') {
          this.loadFacilitation();
        }
      }
    };

    const unsaved =
      tabName !== this.selectedTab ? this.unsavedChangesMessage() : '';
    if (unsaved) {
      this.dialogService
        .confirm({ title: 'Unsaved Changes', message: unsaved })
        .afterClosed()
        .subscribe((result) => {
          if (result) {
            doTabChange();
          }
        });
    } else {
      doTabChange();
    }
  }

  navigateBack() {
    const doNavigate = () => {
      this.uiDataService.setMselTab(this.defaultTab);
      this.router.navigate([], {
        queryParams: {},
      });
    };

    const unsaved = this.unsavedChangesMessage();
    if (unsaved) {
      this.dialogService
        .confirm({ title: 'Unsaved Changes', message: unsaved })
        .afterClosed()
        .subscribe((result) => {
          if (result) {
            doNavigate();
          }
        });
    } else {
      doNavigate();
    }
  }

  // the open tab's unsaved work, for the pages that hold edits until they are saved
  /** a page of this MSEL's own, for the link that opens it in a new tab from its tab */
  mselPageUrl(
    page: 'view' | 'tasks' | 'starter' | 'assess' | 'facilitate',
  ): string {
    if (!this.selectedMselId) {
      return '';
    }
    return page === 'view' || page === 'tasks'
      ? document.baseURI + 'msel/' + this.selectedMselId + '/' + page
      : document.baseURI + page + '/?msel=' + this.selectedMselId;
  }

  private unsavedChangesMessage(): string {
    if (
      this.selectedTab === 'Info' &&
      this.mselInfoComponent()?.hasPendingChanges()
    ) {
      return 'You have unsaved changes on the MSEL Info page. Are you sure that you want to discard them?';
    }
    if (
      this.selectedTab === 'Scoring Model' &&
      this.scoringModelTab()?.hasPendingChanges()
    ) {
      return 'You have unsaved changes on the Scoring Model page. Are you sure that you want to discard them?';
    }
    if (
      this.selectedTab === 'Player' &&
      this.playerTab()?.hasPendingChanges()
    ) {
      return 'You have unsaved changes on the Player page. Are you sure that you want to discard them?';
    }
    if (
      this.selectedTab === 'Caster' &&
      this.casterTab()?.hasPendingChanges()
    ) {
      return 'You have unsaved changes on the Caster page. Are you sure that you want to discard them?';
    }
    if (
      this.selectedTab === 'MSEL Pages' &&
      this.pagesTab()?.hasPendingChanges()
    ) {
      return 'You have unsaved changes on the MSEL Pages page. Are you sure that you want to discard them?';
    }
    return '';
  }

  /**
   * A saved Facilitator View tab waits for the roles and the permissions that show it; once both are in, a tab the
   * user cannot open falls back to the default.
   */
  private keepSelectedTabShownOnceLoaded() {
    if (
      this.selectedTab === 'Facilitator View' &&
      this.msel?.id &&
      !this.userMselRoleQuery.getValue().loading &&
      this.permissionsLoaded
    ) {
      this.keepSelectedTabShown(this.getTabListItems());
    }
  }

  // the content area has a page only for the tabs listed, so any other selection falls back to the default tab
  private keepSelectedTabShown(tabs: string[]) {
    if (!tabs.includes(this.selectedTab)) {
      this.selectedTab = this.defaultTab;
      this.uiDataService.setMselTab(this.defaultTab);
    }
  }

  getTabListItems(): string[] {
    const tabList = [];
    this.tabList.forEach((tab) => {
      switch (tab) {
        case 'Player':
          if (this.msel?.usePlayer) {
            tabList.push(tab);
          }
          break;
        case 'Caster':
          if (this.msel?.useCaster) {
            tabList.push(tab);
          }
          break;
        case 'Gallery Cards':
          if (this.msel?.useGallery) {
            tabList.push(tab);
          }
          break;
        case 'Scoring Model':
        case 'Actions':
        case 'Duties':
          if (this.msel?.useCite) {
            tabList.push(tab);
          }
          break;
        case 'Facilitator View':
          if (this.canViewFacilitatorTab) {
            tabList.push(tab);
          }
          break;
        default:
          tabList.push(tab);
          break;
      }
    });
    return tabList;
  }

  getListItemClass(tab: string) {
    if (tab === this.selectedTab) {
      return 'selected-item';
    } else {
      return 'non-selected-item';
    }
  }

  /** The Ask AI panel's width, within what the window allows. */
  private clampAssistantWidth(width: number): number {
    const max = Math.max(
      ASSISTANT_MIN_WIDTH,
      Math.floor(window.innerWidth * ASSISTANT_MAX_VIEWPORT_SHARE),
    );
    return Math.min(Math.max(width, ASSISTANT_MIN_WIDTH), max);
  }

  assistantResizing(event: { rectangle: { width?: number } }) {
    this.assistantWidth = this.clampAssistantWidth(
      event.rectangle.width ?? ASSISTANT_DEFAULT_WIDTH,
    );
  }

  assistantResizeEnd(event: { rectangle: { width?: number } }) {
    this.assistantResizing(event);
    // kept for the next page and visit, as a window setting, not an MSEL's
    localStorage.setItem(ASSISTANT_WIDTH_KEY, String(this.assistantWidth));
  }

  toggleAssistant() {
    this.assistantOpen = !this.assistantOpen;
  }

  setCollapsed(value: boolean) {
    this.sideNavCollapsed = value;
    this.uiDataService.setNavCollapsed(value);
  }

  goToUrl(url): void {
    if (url === '/admin') {
      this.router.navigate([url], {
        queryParams: { returnUrl: this.router.url },
      });
    } else {
      this.router.navigate([url], {
        queryParamsHandling: 'merge',
      });
    }
  }

  get mselName(): string {
    return this.msel?.name ?? '';
  }

  get aiDraftStage(): string | null | undefined {
    return this.msel?.aiDraftStage;
  }

  deleteMsel(id: string) {
    this.deleteThisMsel.emit(id);
  }

  ngOnDestroy() {
    this.unsubscribe$.next(null);
    this.unsubscribe$.complete();
    // the technique pool and countermeasures are read again the next time a MSEL is opened
    this.mselTechniqueDataService.unload();
    this.mselCountermeasureDataService.unload();
  }
}
