// Copyright 2022 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.
import { Component, OnDestroy, OnInit, inject, viewChild } from '@angular/core';
import { MatSidenav } from '@angular/material/sidenav';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, Observable } from 'rxjs';
import { take, takeUntil } from 'rxjs/operators';
import {
  ComnSettingsService,
  Theme,
  ComnAuthQuery,
  ComnAuthService,
  CrucibleLandingBackgroundDirective,
} from '@cmusei/crucible-common';
import { UserDataService } from 'src/app/data/user/user-data.service';
import { CurrentUserQuery } from 'src/app/data/user/user.query';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { TopbarView } from '../shared/top-bar/topbar.models';
import {
  HealthCheckService,
  Msel,
  SystemPermission,
  Team,
} from 'src/app/generated/blueprint.api';
import { MselDataService } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import {
  ApplicationArea,
  SignalRService,
} from 'src/app/services/signalr.service';
import { UIDataService } from 'src/app/data/ui/ui-data.service';
import { TopbarComponent } from '../shared/top-bar/topbar.component';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MselListComponent } from '../msel-list/msel-list.component';
import { MselComponent } from '../msel/msel.component';
import { MatProgressBar } from '@angular/material/progress-bar';
import { AsyncPipe } from '@angular/common';

export enum Section {
  info = 'info',
  moves = 'moves',
  injects = 'injects',
}

@Component({
  selector: 'app-home-app',
  templateUrl: './home-app.component.html',
  styleUrls: ['./home-app.component.scss'],
  imports: [
    CrucibleLandingBackgroundDirective,
    TopbarComponent,
    MatIconButton,
    MatIcon,
    MselListComponent,
    MselComponent,
    MatProgressBar,
    AsyncPipe,
  ],
})
export class HomeAppComponent implements OnDestroy, OnInit {
  private router = inject(Router);
  private userDataService = inject(UserDataService);
  private currentUserQuery = inject(CurrentUserQuery);
  private permissionDataService = inject(PermissionDataService);
  private settingsService = inject(ComnSettingsService);
  private authQuery = inject(ComnAuthQuery);
  private authService = inject(ComnAuthService);
  private mselDataService = inject(MselDataService);
  private mselQuery = inject(MselQuery);
  private signalRService = inject(SignalRService);
  private healthCheckService = inject(HealthCheckService);
  private titleService = inject(Title);
  private uiDataService = inject(UIDataService);

  readonly sidenav = viewChild<MatSidenav>('sidenav');
  apiIsSick = false;
  apiMessage = 'The API web service is not responding.';
  topbarTextBase = 'Set AppTopBarText in Settings';
  topbarText = 'blank';
  section = Section;
  selectedSection = Section.injects;
  loggedInUserId = '';
  username = '';
  canAccessAdminSection = false;
  canEditMsels = false;
  canEditCheckboxes = false;
  isAuthorizedUser = false;
  isSidebarOpen = true;
  private unsubscribe$ = new Subject();
  hideTopbar = false;
  topbarImage = this.settingsService.settings.AppTopBarImage;
  TopbarView = TopbarView;
  theme$: Observable<Theme>;
  teamList: Team[] = [];
  isLoading$ = this.mselQuery.selectLoading();
  mselList = this.mselQuery.selectAll();
  selectedMselId = '';
  appTitle = '';
  // the tab title on the list of events, like the dashboard card's label; an open MSEL's tab names the MSEL
  private readonly listTitle = 'Manage Events';
  permissions: SystemPermission[] = [];
  readonly SystemPermission = SystemPermission;
  // the MSEL that was active, so the page leaves only when that one goes, not while another is still loading or being created
  private activeMselId = '';

  constructor() {
    const activatedRoute = inject(ActivatedRoute);

    this.healthCheck();
    this.appTitle =
      this.settingsService.settings.AppTitle || 'Set AppTitle in Settings';
    this.titleService.setTitle(this.listTitle);
    this.topbarTextBase =
      this.settingsService.settings.AppTopBarText || this.topbarTextBase;
    this.topbarText = this.topbarTextBase;
    this.theme$ = this.authQuery.userTheme$;
    this.hideTopbar = this.uiDataService.inIframe();
    // subscribe to route changes
    activatedRoute.queryParamMap
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((params) => {
        this.selectedMselId = params.get('msel');
        if (!this.selectedMselId) {
          // set appTitle and topbarText for top level
          this.mselDataService.setActive('');
          this.signalRService.clearPresence();
          this.topbarText = this.topbarTextBase;
          this.titleService.setTitle(this.listTitle);
        }
      });
    // subscribe to the selected MSEL
    (this.mselQuery.selectActive() as Observable<Msel>)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((m) => {
        if (m) {
          this.activeMselId = m.id;
          // set appTitle and topbarText for the selected MSEL
          const prefix = this.appTitle + ' - ';
          this.topbarText = m ? prefix + m.name : this.topbarTextBase;
          this.titleService.setTitle(prefix + m.name);
        } else if (
          this.selectedMselId &&
          this.selectedMselId === this.activeMselId
        ) {
          // active MSEL was deleted, navigate back to the list
          this.activeMselId = '';
          this.selectedMselId = '';
          this.topbarText = this.topbarTextBase;
          this.titleService.setTitle(this.listTitle);
          this.router.navigate(['/build']);
        }
      });
    // Set the display settings from config file
  }

  ngOnInit() {
    this.currentUserQuery
      .select()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((cu) => {
        if (cu.name) {
          this.username = cu.name;
          this.isAuthorizedUser = !!cu.id;
          this.loggedInUserId = cu.id;
        }
      });
    this.userDataService.setCurrentUser();
    // Load permissions
    this.permissionDataService.load().subscribe((x) => {
      this.permissions = this.permissionDataService.permissions;
      // UseAi and ViewAiCosts open no section of the Administration page
      this.canAccessAdminSection =
        this.permissions.filter(
          (p) =>
            !p.endsWith('Msels') &&
            p !== SystemPermission.UseAi &&
            p !== SystemPermission.ViewAiCosts,
        ).length > 0;
      this.canEditMsels = this.permissionDataService.hasPermission(
        SystemPermission.EditMsels,
      );
      // Admins (ContentDevelopers/SystemAdmins) can edit checkboxes
      this.canEditCheckboxes = this.permissionDataService.hasPermission(
        SystemPermission.CreateMsels,
      );
    });
    // Start SignalR connection
    this.signalRService
      .startConnection(ApplicationArea.home)
      .then(() => {
        this.signalRService.join();
        if (this.selectedMselId) {
          // join signalR for this MSEL
          setTimeout(
            () => this.signalRService.selectMsel(this.selectedMselId),
            1000,
          );
        }
      })
      .catch((err) => {
        console.log(err);
      });
  }

  logout() {
    this.authService.logout();
  }

  healthCheck() {
    this.healthCheckService
      .getReadiness()
      .pipe(take(1))
      .subscribe(
        (healthReport) => {
          this.apiIsSick =
            !healthReport ||
            !healthReport.status ||
            healthReport.status !== 'Healthy';
          if (!healthReport || !healthReport.status) {
            this.apiIsSick = true;
            if (healthReport.status !== 'Healthy') {
              this.apiMessage =
                'The API web service is not healthy (' +
                healthReport.status +
                ').';
            }
          }
          this.apiMessage = healthReport.status;
        },
        (error) => {
          this.apiIsSick = true;
          this.apiMessage = 'The API web service is not responding.';
        },
      );
  }

  topBarNavigate(url): void {
    if (url === '/') {
      this.router.navigate([url]);
    } else if (url === '/admin') {
      this.router.navigate([url], {
        queryParams: { returnUrl: this.router.url },
      });
    } else {
      this.router.navigate([url], {
        queryParamsHandling: 'merge',
      });
    }
  }

  deleteMsel(id: string) {
    this.mselDataService.delete(id);
  }

  ngOnDestroy() {
    this.unsubscribe$.next(null);
    this.unsubscribe$.complete();
    this.signalRService.leave();
  }
}
