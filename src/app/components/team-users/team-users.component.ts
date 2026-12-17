// Copyright 2022 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license, please see LICENSE.md in the
// project root for license information or contact permission@sei.cmu.edu for full terms.

import {
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  AfterViewInit,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { MatPaginator } from '@angular/material/paginator';
import {
  Sort,
  MatSortable,
  MatSort,
  MatSortHeader,
} from '@angular/material/sort';
import {
  MatTableDataSource,
  MatTable,
  MatColumnDef,
  MatHeaderCellDef,
  MatHeaderCell,
  MatCellDef,
  MatCell,
  MatHeaderRowDef,
  MatHeaderRow,
  MatRowDef,
  MatRow,
} from '@angular/material/table';
import { TeamQuery } from 'src/app/data/team/team.query';
import {
  SystemPermission,
  Team,
  TeamUser,
  User,
  UserTeamRole,
  MselUnit,
  Unit,
  CiteService,
  PlayerService,
  TeamUserService,
} from 'src/app/generated/blueprint.api';
import { ErrorService } from 'src/app/services/error/error.service';
import { integrationsLocked } from 'src/app/utilities/msel-permissions';
import { TeamUserDataService } from 'src/app/data/team-user/team-user-data.service';
import { TeamUserQuery } from 'src/app/data/team-user/team-user.query';
import { CurrentUserQuery, UserQuery } from 'src/app/data/user/user.query';
import { UserTeamRoleDataService } from 'src/app/data/user-team-role/user-team-role-data.service';
import { UserTeamRoleQuery } from 'src/app/data/user-team-role/user-team-role.query';
import { MselPlus } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import { MselUnitQuery } from 'src/app/data/msel-unit/msel-unit.query';
import { UnitQuery } from 'src/app/data/unit/unit.query';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { Observable, Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import {
  UntypedFormControl,
  FormsModule,
  ReactiveFormsModule,
} from '@angular/forms';
import { MatToolbar, MatToolbarRow } from '@angular/material/toolbar';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatInput, MatSuffix } from '@angular/material/input';
import { MatIconButton } from '@angular/material/button';
import { MatSelect } from '@angular/material/select';
import { MatOption } from '@angular/material/autocomplete';
@Component({
  selector: 'app-team-users',
  templateUrl: './team-users.component.html',
  styleUrls: ['./team-users.component.scss'],
  imports: [
    MatToolbar,
    MatToolbarRow,
    MatIcon,
    MatFormField,
    MatInput,
    FormsModule,
    ReactiveFormsModule,
    MatIconButton,
    MatSuffix,
    MatPaginator,
    MatTable,
    MatSort,
    MatColumnDef,
    MatHeaderCellDef,
    MatHeaderCell,
    MatSortHeader,
    MatCellDef,
    MatCell,
    MatHeaderRowDef,
    MatHeaderRow,
    MatRowDef,
    MatRow,
    MatSelect,
    MatOption,
  ],
})
export class TeamUsersComponent implements OnDestroy, OnInit, AfterViewInit {
  private teamQuery = inject(TeamQuery);
  private teamUserDataService = inject(TeamUserDataService);
  private teamUserQuery = inject(TeamUserQuery);
  private userQuery = inject(UserQuery);
  private currentUserQuery = inject(CurrentUserQuery);
  private userTeamRoleDataService = inject(UserTeamRoleDataService);
  private userTeamRoleQuery = inject(UserTeamRoleQuery);
  private mselQuery = inject(MselQuery);
  private mselUnitQuery = inject(MselUnitQuery);
  private unitQuery = inject(UnitQuery);
  private permissionDataService = inject(PermissionDataService);
  private citeService = inject(CiteService);
  private playerService = inject(PlayerService);
  private teamUserService = inject(TeamUserService);
  private errorService = inject(ErrorService);
  private changeDetectorRef = inject(ChangeDetectorRef);

  readonly team = input<Team>(undefined);
  readonly userPaginator = viewChild<MatPaginator>('userPaginator');
  readonly teamMemberPaginator = viewChild<MatPaginator>('teamMemberPaginator');
  userList: User[] = [];
  teamUsers: TeamUser[] = [];
  otherTeamUsers: TeamUser[] = [];
  teamList: Team[] = [];
  userTeamRoles: UserTeamRole[] = [];
  mselUnits: MselUnit[] = [];
  units: Unit[] = [];
  minUserColumns: string[] = ['name', 'id'];
  displayedTeamUserColumns: string[] = ['name', 'type', 'id'];
  userDataSource = new MatTableDataSource<User>(new Array<User>());
  teamUserDataSource = new MatTableDataSource<TeamUser>(new Array<TeamUser>());
  filterControl = new UntypedFormControl();
  teamMemberFilterControl = new UntypedFormControl();
  filterString = '';
  teamMemberFilterString = '';
  sort: Sort = { active: 'name', direction: 'asc' };
  teamRoles: string[] = [];
  // Player's team roles, which a member can be given on top of their team's; loaded for a MSEL that uses Player
  playerTeamRoles: string[] | null = null;
  msel = new MselPlus();
  loggedInUserId = '';
  private unsubscribe$ = new Subject();

  constructor() {
    // Fetch CITE team roles dynamically
    this.citeService
      .getTeamRoles()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((roles) => {
        this.teamRoles = roles.map((r) => r.name).filter((n) => !!n);
      });
    this.userQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((users) => {
        this.userList = users;
        this.setDataSources();
      });
    this.teamUserQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((tUsers) => {
        this.teamUsers = tUsers.filter((tu) => tu.teamId === this.team()?.id);
        this.otherTeamUsers = tUsers.filter(
          (tu) => tu.teamId !== this.team()?.id,
        );
        this.setDataSources();
      });
    // observe the evaluation teams
    this.teamQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((teams) => {
        this.teamList = teams ? teams : [];
      });
    // subscribe to UserTeamRoles
    this.userTeamRoleQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((umrs) => {
        this.userTeamRoles = umrs;
      });
    // subscribe to MselUnits to know which users are contributors
    this.mselUnitQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((mselUnits) => {
        this.mselUnits = mselUnits || [];
        this.applyFilter();
      });
    // subscribe to Units to get user lists
    this.unitQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((units) => {
        this.units = units || [];
        this.applyFilter();
      });
  }

  ngOnInit() {
    // Load permissions and trigger change detection when loaded
    this.permissionDataService
      .load()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe(() => {
        this.changeDetectorRef.markForCheck();
      });
    // Subscribe to the active MSEL
    (this.mselQuery.selectActive() as Observable<MselPlus>)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((msel) => {
        if (msel) {
          Object.assign(this.msel, msel);
          this.displayedTeamUserColumns = msel.usePlayer
            ? ['name', 'type', 'playerRole', 'id']
            : ['name', 'type', 'id'];
          if (msel.usePlayer && this.playerTeamRoles === null) {
            this.loadPlayerTeamRoles();
          }
        }
      });
    // Subscribe to current user
    this.currentUserQuery
      .select()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((cu) => {
        if (cu.id) {
          this.loggedInUserId = cu.id;
        }
      });
    this.filterControl.valueChanges
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe(() => {
        this.filterString = this.filterControl.value;
        this.applyFilter();
      });
    this.userQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((users) => {
        this.userList = users;
        this.applyFilter();
      });
    this.filterControl.setValue('');
    this.teamMemberFilterControl.valueChanges
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe(() => {
        this.teamMemberFilterString = this.teamMemberFilterControl.value;
        this.applyTeamMemberFilter();
      });
    this.teamUsers = this.teamUserQuery
      .getAll()
      .filter((tu) => tu.teamId === this.team()?.id);
    this.otherTeamUsers = this.teamUserQuery
      .getAll()
      .filter((tu) => tu.teamId !== this.team()?.id);
    this.setDataSources();
  }

  ngAfterViewInit() {
    this.userDataSource.paginator = this.userPaginator();
    this.teamUserDataSource.paginator = this.teamMemberPaginator();
  }

  canEditMsel(): boolean {
    return (
      this.permissionDataService.hasPermission(SystemPermission.ManageMsels) ||
      this.msel.hasRole(this.loggedInUserId, '').owner
    );
  }

  clearFilter() {
    this.filterControl.setValue('');
  }

  clearTeamMemberFilter() {
    this.teamMemberFilterControl.setValue('');
  }

  applyTeamMemberFilter() {
    const searchTerm = this.teamMemberFilterControl.value
      ? this.teamMemberFilterControl.value.toLowerCase()
      : '';
    const filteredTeamUsers = this.teamUsers.filter(
      (tu) =>
        !searchTerm ||
        this.getUserName(tu.userId).toLowerCase().includes(searchTerm),
    );
    this.sortTeamUserData(filteredTeamUsers);
  }

  setDataSources() {
    // Now that all of the observables are returned, process accordingly.
    // get users from the TeamUsers
    // sort the list and add it as the data source
    this.teamUserDataSource.data = this.teamUsers.sort((a, b) => {
      const aName = this.getUserName(a.userId).toLowerCase();
      const bName = this.getUserName(b.userId).toLowerCase();
      if (aName < bName) {
        return -1;
      } else if (aName > bName) {
        return 1;
      } else {
        return 0;
      }
    });
    const newAllUsers = !this.userList
      ? new Array<User>()
      : this.userList.slice(0);
    this.teamUserDataSource.data.forEach((tu) => {
      const index = newAllUsers.findIndex((u) => u.id === tu.userId);
      if (index >= 0) {
        newAllUsers.splice(index, 1);
      }
    });
    this.userDataSource = new MatTableDataSource(newAllUsers);
    const userPaginator = this.userPaginator();
    if (userPaginator) {
      this.userDataSource.paginator = userPaginator;
    }
    const teamMemberPaginator = this.teamMemberPaginator();
    if (teamMemberPaginator) {
      this.teamUserDataSource.paginator = teamMemberPaginator;
    }
  }

  applyFilter() {
    const searchTerm = this.filterControl.value
      ? this.filterControl.value.toLowerCase()
      : '';

    // Get users who are part of contributor units for this MSEL
    const contributorUserIds = new Set<string>();
    this.mselUnits.forEach((mselUnit) => {
      // Try to get users from the mselUnit.unit relationship first
      if (mselUnit.unit && mselUnit.unit.users) {
        mselUnit.unit.users.forEach((user) => {
          contributorUserIds.add(user.id);
        });
      } else if (mselUnit.unitId) {
        // If unit relationship not populated, look up the unit directly
        const unit = this.units.find((u) => u.id === mselUnit.unitId);
        if (unit && unit.users) {
          unit.users.forEach((user) => {
            contributorUserIds.add(user.id);
          });
        }
      }
    });

    // Get users not already on this team
    const teamUserIds = new Set(this.teamUsers.map((tu) => tu.userId));

    // Filter to only contributors who are not already on the team
    const availableUsers = this.userList.filter(
      (user) => contributorUserIds.has(user.id) && !teamUserIds.has(user.id),
    );

    // Apply search filter
    const filteredData = availableUsers.filter(
      (user) => !searchTerm || user.name.toLowerCase().includes(searchTerm),
    );
    this.sortUserData(filteredData);
  }

  sortUserData(data: User[]) {
    data.sort((a, b) => {
      const isAsc = this.sort.direction === 'asc';
      switch (this.sort.active) {
        case 'name':
          return this.compare(a.name, b.name, isAsc);
        case 'id':
          return this.compare(a.id, b.id, isAsc);
        default:
          return 0;
      }
    });
    this.userDataSource.data = data;
    const userPaginator = this.userPaginator();
    if (userPaginator) {
      this.userDataSource.paginator = userPaginator;
    }
  }

  sortTeamUserData(teamUserData: TeamUser[]) {
    teamUserData.sort((a, b) => {
      const aName = this.getUserName(a.userId).toLowerCase();
      const bName = this.getUserName(b.userId).toLowerCase();
      const isAsc = this.sort.direction === 'asc';
      switch (this.sort.active) {
        case 'name':
          return this.compare(aName, bName, isAsc);
        default:
          return 0;
      }
    });
    this.teamUserDataSource.data = teamUserData;
    const teamMemberPaginator = this.teamMemberPaginator();
    if (teamMemberPaginator) {
      this.teamUserDataSource.paginator = teamMemberPaginator;
    }
  }

  compare(a: string, b: string, isAsc: boolean) {
    return (a < b ? -1 : 1) * (isAsc ? 1 : -1);
  }

  onSortChange(sort: Sort) {
    this.sort = sort;
    this.applyFilter();
  }

  onSortTeamChange(sort: Sort) {
    this.sort = sort;
    this.sortTeamUserData(this.teamUsers);
  }

  getUserName(id: string) {
    const user = this.userList.find((u) => u.id === id);
    return user ? user.name : '?';
  }

  addUserToTeam(user: User): void {
    const teamUser = {
      teamId: this.team()?.id,
      userId: user.id,
    } as TeamUser;
    this.teamUserDataService.add(teamUser);
  }

  /**
   * Removes a user from the current team
   * @param user The user to remove from team
   */
  removeUserFromTeam(teamUser: TeamUser): void {
    this.teamUserDataService.delete(teamUser.id);
  }

  getUserTeamRole(userId: string): string {
    const role = this.userTeamRoles.find(
      (utr) => utr.userId === userId && utr.teamId === this.team()?.id,
    );
    return role ? role.role : '';
  }

  setUserTeamRole(userId: string, teamId: string, newRole: string) {
    // Remove existing role for this user on this team
    const existingRole = this.userTeamRoles.find(
      (utr) => utr.userId === userId && utr.teamId === teamId,
    );
    if (existingRole) {
      this.userTeamRoleDataService.delete(existingRole.id);
    }
    // Add the new role if one was selected
    if (newRole) {
      const umr = {
        userId: userId,
        teamId: teamId,
        role: newRole,
      } as UserTeamRole;
      this.userTeamRoleDataService.add(umr);
    }
  }

  private loadPlayerTeamRoles() {
    this.playerTeamRoles = [];
    this.playerService
      .getPlayerTeamRoles()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe({
        next: (roles) => {
          this.playerTeamRoles = roles.map((r) => r.name).filter((n) => !!n);
        },
        // the stored roles still show; Player is asked again when the page opens
        error: (error) =>
          console.error('Failed to load Player team roles:', error),
      });
  }

  // the API's rule for a member's Player role, as for putting them on the team: ManageUsers or the MSEL's owner
  canSetPlayerRole(): boolean {
    return (
      !integrationsLocked(this.msel) &&
      (this.permissionDataService.hasPermission(SystemPermission.ManageUsers) ||
        this.msel.hasRole(this.loggedInUserId, '').owner)
    );
  }

  // the roles offered, with a stored one Player does not list, so it can be seen and cleared
  playerRoleOptions(teamUser: TeamUser): string[] {
    const roles = this.playerTeamRoles || [];
    const stored = teamUser.playerTeamRoleName;
    return stored && !roles.includes(stored) ? [stored, ...roles] : roles;
  }

  setPlayerRole(teamUser: TeamUser, role: string) {
    this.teamUserService
      .setTeamUserPlayerRole(teamUser.id, { playerTeamRoleName: role || null })
      .subscribe({
        next: (updated) => this.teamUserDataService.updateStore(updated),
        error: (err) => {
          this.errorService.handleError(err);
          this.teamUserDataService.updateStore({ ...teamUser });
        },
      });
  }

  onAnotherTeam(userId: string): boolean {
    return this.otherTeamUsers.some((tu) => tu.userId === userId);
  }

  getUserTeamName(userId: string): string {
    let teamName = '';
    const teamUser = this.otherTeamUsers.find((tu) => tu.userId === userId);
    if (teamUser && teamUser.teamId) {
      const team = this.teamList.find((t) => t.id === teamUser.teamId);
      if (team) {
        teamName = team.shortName;
      }
    }
    return teamName;
  }

  ngOnDestroy() {
    this.unsubscribe$.next(null);
    this.unsubscribe$.complete();
  }
}
