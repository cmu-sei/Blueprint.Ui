// Copyright 2024 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { Subject, Observable } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { ComnSettingsService, ComnAuthQuery } from '@cmusei/crucible-common';
import {
  Msel,
  MselRole,
  UserMselRole,
  SystemPermission,
} from 'src/app/generated/blueprint.api';
import { DataFieldDataService } from 'src/app/data/data-field/data-field-data.service';
import { DataOptionDataService } from 'src/app/data/data-option/data-option-data.service';
import { DataValueDataService } from 'src/app/data/data-value/data-value-data.service';
import { MoveDataService } from 'src/app/data/move/move-data.service';
import { MselDataService } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import { ScenarioEventDataService } from 'src/app/data/scenario-event/scenario-event-data.service';
import { TeamDataService } from 'src/app/data/team/team-data.service';
import { UserDataService } from 'src/app/data/user/user-data.service';
import { CurrentUserQuery } from 'src/app/data/user/user.query';
import { UserMselRoleDataService } from 'src/app/data/user-msel-role/user-msel-role-data.service';
import { UserMselRoleQuery } from 'src/app/data/user-msel-role/user-msel-role.query';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import {
  ApplicationArea,
  SignalRService,
} from 'src/app/services/signalr.service';
import { reloadOnReconnect } from 'src/app/services/hub-reconnect.service';
import { canAssess, canViewAssessor } from 'src/app/utilities/assessable-msels';
import { TopbarView } from '../shared/top-bar/topbar.models';
import { TopbarComponent } from '../shared/top-bar/topbar.component';
import { MatIcon } from '@angular/material/icon';
import { AssessorViewComponent } from '../assessor-view/assessor-view.component';
import { AssessComponent } from '../landing/assess/assess.component';
import { AsyncPipe } from '@angular/common';

@Component({
  selector: 'app-assessor-page',
  templateUrl: './assessor-page.component.html',
  styleUrls: ['./assessor-page.component.scss'],
  imports: [
    TopbarComponent,
    MatIcon,
    AssessorViewComponent,
    AssessComponent,
    AsyncPipe,
  ],
})
export class AssessorPageComponent implements OnDestroy, OnInit {
  private activatedRoute = inject(ActivatedRoute);
  private router = inject(Router);
  private dataFieldDataService = inject(DataFieldDataService);
  private dataOptionDataService = inject(DataOptionDataService);
  private dataValueDataService = inject(DataValueDataService);
  private moveDataService = inject(MoveDataService);
  private mselDataService = inject(MselDataService);
  private mselQuery = inject(MselQuery);
  private scenarioEventDataService = inject(ScenarioEventDataService);
  private teamDataService = inject(TeamDataService);
  private userDataService = inject(UserDataService);
  private currentUserQuery = inject(CurrentUserQuery);
  private authQuery = inject(ComnAuthQuery);
  private settingsService = inject(ComnSettingsService);
  private titleService = inject(Title);
  private userMselRoleDataService = inject(UserMselRoleDataService);
  private userMselRoleQuery = inject(UserMselRoleQuery);
  private permissionDataService = inject(PermissionDataService);
  private signalRService = inject(SignalRService);
  private connected = false;

  private unsubscribe$ = new Subject();
  private msel: Msel = { name: '' };
  selectedMselId = '';
  loggedInUserId: string;
  userTheme$ = this.authQuery.userTheme$;
  topbarColor = '#ef3a47';
  topbarTextColor = '#FFFFFF';
  topbarImage = this.settingsService.settings.AppTopBarImage;
  TopbarView = TopbarView;
  topbarTextBase = 'Set AppTopBarText in Settings';
  topbarText = 'blank';
  appTitle = '';
  // the tab title on the list of events, like the dashboard card's label; an open MSEL's tab names the MSEL
  private readonly listTitle = 'Assess Events';
  userMselRole: UserMselRole | null = null;
  canEditAssessorPage = false;
  canViewAssessorPage = false;
  // Whether the user may change which data fields the assessor view shows.
  canChooseAssessorFields = false;
  isSystemAdmin = false;
  private canEditMsels = false;

  constructor() {
    // read before the subscriptions below, which can emit at once and build the open MSEL's title from these
    this.appTitle =
      this.settingsService.settings.AppTitle || 'Set AppTitle in Settings';
    this.topbarTextBase =
      this.settingsService.settings.AppTopBarText || this.topbarTextBase;
    this.topbarText = this.topbarTextBase;
    this.activatedRoute.queryParamMap
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((params) => {
        this.topbarText = this.topbarTextBase;
        const mselId = params.get('msel');
        if (mselId && this.selectedMselId !== mselId) {
          // set first: setActive emits a cached MSEL at once, and only the open MSEL names the tab
          this.selectedMselId = mselId;
          this.load(mselId);
          this.mselDataService.setActive(mselId);
          this.selectHub();
        } else if (!mselId) {
          // Back to the list of events to assess.
          this.selectedMselId = '';
          // nor is the MSEL selected on the hub any longer, so others don't see this user there
          this.signalRService.clearPresence();
          this.titleService.setTitle(this.listTitle);
          this.updateRolePermissions();
        }
      });

    // a reconnect may have missed broadcasts, so everything is read again
    reloadOnReconnect(() => {
      if (this.selectedMselId) this.load(this.selectedMselId);
    });

    (this.mselQuery.selectActive() as Observable<Msel>)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((msel) => {
        if (msel) {
          this.msel = msel;
          this.updateRolePermissions();
          // Only the MSEL the page is open on names the tab: on the list, a stale active MSEL, or one whose load
          // finishes after going back, must not replace the list's title.
          if (msel.id === this.selectedMselId) {
            const prefix = this.appTitle + ' - ';
            this.topbarText = prefix + msel.name;
            this.titleService.setTitle(prefix + msel.name);
          }
        } else {
          this.msel = { name: '' };
        }
      });
  }

  /** Everything the view shows, read with the queries the MSEL's broadcasts keep current. */
  private load(mselId: string) {
    this.mselDataService.loadById(mselId);
    this.moveDataService.loadByMsel(mselId);
    this.teamDataService.loadByMsel(mselId);
    this.dataFieldDataService.loadByMsel(mselId);
    this.dataOptionDataService.loadByMsel(mselId);
    this.dataValueDataService.loadByMsel(mselId);
    this.scenarioEventDataService.loadByMsel(mselId);
    this.userMselRoleDataService.loadByMsel(mselId);
  }

  // the MSEL's broadcasts reach this page, as they do the MSEL editor, once it is selected on the hub
  private selectHub() {
    if (this.connected && this.selectedMselId) {
      this.signalRService.selectMsel(this.selectedMselId);
    }
  }

  ngOnInit() {
    this.signalRService
      .startConnection(ApplicationArea.home)
      .then(() => {
        this.connected = true;
        void this.signalRService.join();
        this.selectHub();
      })
      .catch((err) => console.log(err));
    this.userDataService.setCurrentUser();
    this.currentUserQuery
      .select()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((cu) => {
        this.loggedInUserId = cu.id;
        this.updateRolePermissions();
      });

    // Load permissions and check system admin
    this.permissionDataService
      .load()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe(() => {
        this.isSystemAdmin = this.permissionDataService.hasPermission(
          SystemPermission.CreateMsels,
        );
        this.canEditMsels = this.permissionDataService.hasPermission(
          SystemPermission.EditMsels,
        );
        this.updateRolePermissions();
      });

    // Watch for user MSEL role changes
    this.userMselRoleQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((roles) => {
        this.updateRolePermissions();
      });
  }

  private updateRolePermissions() {
    if (!this.loggedInUserId || !this.selectedMselId) {
      this.canViewAssessorPage = false;
      this.canEditAssessorPage = false;
      this.canChooseAssessorFields = false;
      return;
    }

    // Find the user's roles for this MSEL. A user can hold several, so all of
    // them count, not only the first.
    const roles = this.userMselRoleQuery
      .getAll()
      .filter(
        (r) =>
          r.userId === this.loggedInUserId && r.mselId === this.selectedMselId,
      );
    this.userMselRole = roles[0] || null;
    this.canChooseAssessorFields = this.canChooseFields(roles);

    // The same rules as the Assess list, on the same MSEL record: viewing takes one of the viewing
    // roles, and checking a Checkbox field takes one that can assess, which a template never is.
    const msel = this.mselWithRoles(roles);
    this.canViewAssessorPage = canViewAssessor(
      msel,
      this.loggedInUserId,
      this.isSystemAdmin,
    );
    this.canEditAssessorPage = canAssess(
      msel,
      this.loggedInUserId,
      this.isSystemAdmin,
    );
  }

  // The loaded MSEL carries only the roles the API sent with it; the role store has the rest.
  private mselWithRoles(roles: UserMselRole[]): Msel {
    return {
      ...this.msel,
      id: this.selectedMselId,
      userMselRoles: [...(this.msel?.userMselRoles ?? []), ...roles],
    };
  }

  // The API's rule for changing a MSEL's data fields: EditMsels, the MSEL's
  // creator, or an Owner or Editor on it. CreateMsels alone is not enough.
  // The API also wants an Owner or Editor to be in one of the MSEL's units,
  // which this page cannot see; those roles are given to unit members.
  private canChooseFields(roles: UserMselRole[]): boolean {
    return (
      this.canEditMsels ||
      (!!this.loggedInUserId && this.msel?.createdBy === this.loggedInUserId) ||
      roles.some((r) => r.role === MselRole.Owner || r.role === MselRole.Editor)
    );
  }

  goToUrl(url): void {
    if (url !== '/') {
      this.router.navigate([url], {
        queryParamsHandling: 'merge',
      });
    }
  }

  ngOnDestroy() {
    this.unsubscribe$.next(null);
    this.unsubscribe$.complete();
    // leaving the page leaves the MSEL on the hub, and a connection still starting selects nothing
    this.selectedMselId = '';
    this.signalRService.clearPresence();
  }
}
