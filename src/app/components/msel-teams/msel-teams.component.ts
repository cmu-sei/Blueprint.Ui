// Copyright 2022 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.
import {
  ChangeDetectorRef,
  Component,
  Input,
  OnDestroy,
  OnInit,
  ViewChild,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { Subject, Observable } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { TeamDataService } from 'src/app/data/team/team-data.service';
import { TeamQuery } from 'src/app/data/team/team.query';
import { UserQuery } from 'src/app/data/user/user.query';
import {
  DataField,
  ScenarioEvent,
  SystemPermission,
  Team,
  TeamType,
  Unit,
  User,
} from 'src/app/generated/blueprint.api';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { MselDataService, MselPlus } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import {
  CasterService,
  PlayerService,
  CiteService,
  MselCasterExportService,
} from 'src/app/generated/blueprint.api';
import { MatDialog } from '@angular/material/dialog';
import { CrucibleDialogService } from '@cmusei/crucible-common';
import { TeamAddDialogComponent } from '../team-add-dialog/team-add-dialog.component';
import { TeamEditDialogComponent } from '../team-edit-dialog/team-edit-dialog.component';
import { UnitDataService } from 'src/app/data/unit/unit-data.service';
import { UnitQuery } from 'src/app/data/unit/unit.query';
import {
  MatTable,
  MatTableDataSource,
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
import { MatPaginator } from '@angular/material/paginator';
import { Sort, MatSort, MatSortHeader } from '@angular/material/sort';
import {
  animate,
  state,
  style,
  transition,
  trigger,
} from '@angular/animations';
import { MatIcon } from '@angular/material/icon';

import { MatFormField, MatInput, MatSuffix } from '@angular/material/input';
import { FormsModule } from '@angular/forms';
import { MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { MatCheckbox } from '@angular/material/checkbox';
import { TeamUsersComponent } from '../team-users/team-users.component';

const PLAYER_ADMIN_TEAM_VARIABLE = 'admin';
const PLAYER_ADMIN_TEAM_NAME = "Player's Admin team";

interface TeamVariableWriter {
  name: string;
  variable: string;
  mapped: boolean;
  // Player's own Admin team, which has no MSEL team
  isPlayerAdmin?: boolean;
}

@Component({
  selector: 'app-msel-teams',
  templateUrl: './msel-teams.component.html',
  styleUrls: ['./msel-teams.component.scss'],
  animations: [
    trigger('detailExpand', [
      state(
        'collapsed',
        style({ height: '0px', minHeight: '0', visibility: 'hidden' }),
      ),
      state('expanded', style({ height: '*', visibility: 'visible' })),
      transition(
        'expanded <=> collapsed',
        animate('225ms cubic-bezier(0.4, 0.0, 0.2, 1)'),
      ),
    ]),
  ],
  imports: [
    MatIcon,
    MatFormField,
    MatInput,
    FormsModule,
    MatIconButton,
    MatSuffix,
    MatPaginator,
    MatMenu,
    MatMenuItem,
    MatTable,
    MatSort,
    MatColumnDef,
    MatHeaderCellDef,
    MatHeaderCell,
    MatMenuTrigger,
    MatCellDef,
    MatCell,
    MatSortHeader,
    MatTooltip,
    MatCheckbox,
    TeamUsersComponent,
    MatHeaderRowDef,
    MatHeaderRow,
    MatRowDef,
    MatRow,
  ],
})
export class MselTeamsComponent implements OnDestroy, OnInit {
  private teamQuery = inject(TeamQuery);
  private teamDataService = inject(TeamDataService);
  private userQuery = inject(UserQuery);
  private mselDataService = inject(MselDataService);
  private mselQuery = inject(MselQuery);
  private citeService = inject(CiteService);
  private casterService = inject(CasterService);
  private playerService = inject(PlayerService);
  private mselCasterExportService = inject(MselCasterExportService);
  private unitDataService = inject(UnitDataService);
  private unitQuery = inject(UnitQuery);
  private dialog = inject(MatDialog);
  dialogService = inject(CrucibleDialogService);
  private permissionDataService = inject(PermissionDataService);
  private changeDetectorRef = inject(ChangeDetectorRef);

  readonly loggedInUserId = input<string>(undefined);
  @Input() teamTypeList: TeamType[];
  // context menu
  readonly contextMenu = viewChild(MatMenuTrigger);
  readonly teamTable = viewChild<MatTable<any>>('teamTable');
  @ViewChild(MatPaginator) set matPaginator(paginator: MatPaginator) {
    this.teamDataSource.paginator = paginator;
  }
  contextMenuPosition = { x: '0px', y: '0px' };
  sort: Sort = { active: 'name', direction: 'asc' };
  msel = new MselPlus();
  originalMsel = new MselPlus();
  expandedSectionIds: string[] = [];
  sortedScenarioEvents: ScenarioEvent[];
  sortedDataFields: DataField[];
  isEditEnabled = false;
  editTeamId = '';
  userList: User[] = [];
  teamList: Team[] = [];
  unitList: Unit[] = [];
  filterString = '';
  teamDataSource = new MatTableDataSource<Team>(new Array<Team>());
  displayedColumns: string[] = [
    'action',
    'shortName',
    'name',
    'email',
    'teamType',
    'invitation',
  ];
  expandedElementId = '';
  isExpansionDetailRow = (i: number, row: Object) =>
    (row as Team).id === this.expandedElementId;
  // the template variables a team can be mapped to; null until loaded, or when the MSEL has no Caster directory
  casterTeamVariables: string[] = null;
  // Player's team roles, which a team can be given in the view a push creates; null until loaded, or without Player
  playerTeamRoles: string[] = null;
  // the ones the template gives no default, so the plan fails unless a team writes them or Caster supplies them
  requiredCasterTeamVariables: string[] = [];
  casterTeamVariablesError = '';
  // recomputed by updateCasterWarnings whenever the teams or the variables change
  unmappedTopologyTeams: string[] = [];
  staleMappings: Team[] = [];
  duplicateTeamVariableWarnings: string[] = [];
  private allTeams: Team[] = [];
  // this MSEL's teams, unfiltered by the search
  private mselTeams: Team[] = [];
  private unsubscribe$ = new Subject();

  constructor() {
    // subscribe to the active MSEL
    (this.mselQuery.selectActive() as Observable<MselPlus>)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((msel) => {
        if (msel && this.msel.id !== msel.id) {
          Object.assign(this.originalMsel, msel);
          Object.assign(this.msel, msel);
          this.applyFilter(this.filterString);
          this.loadCasterTeamVariables();
          this.loadPlayerTeamRoles();
        } else if (msel && this.msel.usePlayer !== msel.usePlayer) {
          this.msel.usePlayer = msel.usePlayer;
          this.loadPlayerTeamRoles();
        }
        if (
          msel &&
          (this.msel.useCaster !== msel.useCaster ||
            this.msel.casterDirectoryId !== msel.casterDirectoryId)
        ) {
          // a different template, or none, from the Info tab
          this.msel.useCaster = msel.useCaster;
          this.msel.casterDirectoryId = msel.casterDirectoryId;
          this.loadCasterTeamVariables();
        }
      });
    // subscribe to users
    this.userQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((users) => {
        this.userList = users;
      });
    // subscribe to teams. An empty emission is meaningful — it is what deleting the last team
    // looks like — so it must refresh the grid too. Skipping it left the deleted row on screen.
    this.teamQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((teams) => {
        this.allTeams = teams ?? [];
        this.applyFilter(this.filterString);
      });
    // subscribe to TeamTypes
    this.citeService.getTeamTypes().subscribe(
      (teamTypes) => {
        this.teamTypeList = teamTypes;
      },
      (error) => {
        console.error('Failed to load CITE team types:', error);
        this.teamTypeList = [];
      },
    );
    // subscribe to units
    this.unitQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((units) => {
        if (units && units.length > 0) {
          this.unitList = units.sort((a, b) =>
            a.shortName?.toLowerCase() > b.shortName?.toLowerCase() ? 1 : -1,
          );
        }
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
  }

  getUserName(userId: string) {
    const user = this.userList.find((u) => u.id === userId);
    return user ? user.name : 'unknown';
  }

  canEditMsel(): boolean {
    return (
      this.permissionDataService.hasPermission(SystemPermission.ManageMsels) ||
      this.msel.hasRole(this.loggedInUserId(), '').owner
    );
  }

  getTeamList() {
    let teamList = this.allTeams;
    if (
      this.msel &&
      this.teamList &&
      this.teamList.length > 0 &&
      teamList.length > 0
    ) {
      const teamIds = new Set(this.teamList.map((mt) => mt.id));
      teamList = this.allTeams.filter((t) => !teamIds.has(t.id));
    }

    return teamList;
  }

  getCiteTeamTypeName(id: string): string {
    const teamType = this.teamTypeList?.find((x) => x.id === id);
    return teamType ? teamType.name : ' ';
  }

  saveChanges() {
    this.mselDataService.updateMsel(this.msel);
    this.isEditEnabled = false;
  }

  cancelChanges() {
    this.isEditEnabled = false;
    Object.assign(this.msel, this.originalMsel);
  }

  trackByFn(index, item) {
    return item.id;
  }

  loadPlayerTeamRoles() {
    this.playerTeamRoles = null;
    if (!this.msel.usePlayer) {
      return;
    }
    const mselId = this.msel.id;
    this.playerService.getPlayerTeamRoles().subscribe({
      next: (roles) => {
        if (this.msel.id === mselId && this.msel.usePlayer) {
          this.playerTeamRoles = roles.map((r) => r.name).filter((n) => !!n);
        }
      },
      // the dialog still shows a team's stored role
      error: (error) =>
        console.error('Failed to load Player team roles:', error),
    });
  }

  loadCasterTeamVariables() {
    this.casterTeamVariables = null;
    this.requiredCasterTeamVariables = [];
    this.casterTeamVariablesError = '';
    this.updateCasterWarnings();
    if (!this.msel.useCaster) {
      this.setDisplayedColumns();
      return;
    }
    // with no directory linked, the template is the copy of one the MSEL carries, until it is created in Caster; a MSEL
    // with neither answers no variables, and has no topology teams to show
    const directoryId = this.msel.casterDirectoryId;
    const variables$ = directoryId
      ? this.casterService.getCasterTeamVariables(directoryId)
      : this.mselCasterExportService.getMselCasterTeamVariables(this.msel.id);
    variables$.subscribe(
      (variables) => {
        if (!directoryId && !variables?.length) {
          this.setDisplayedColumns();
          return;
        }
        if (
          this.msel.useCaster &&
          this.msel.casterDirectoryId === directoryId
        ) {
          this.casterTeamVariables = variables.map((v) => v.name);
          this.requiredCasterTeamVariables = variables
            .filter((v) => v.required)
            .map((v) => v.name);
          this.casterTeamVariablesError = '';
          this.updateCasterWarnings();
          this.setDisplayedColumns();
        }
      },
      (error) => {
        if (
          this.msel.useCaster &&
          this.msel.casterDirectoryId === directoryId
        ) {
          console.error('Failed to load the Caster team variables:', error);
          this.casterTeamVariablesError =
            error?.error?.title || 'The Caster template could not be read.';
          this.setDisplayedColumns();
        }
      },
    );
  }

  updateCasterWarnings() {
    this.unmappedTopologyTeams = this.getUnmappedTopologyTeams();
    this.staleMappings = this.getStaleMappings();
    this.duplicateTeamVariableWarnings =
      this.getDuplicateTeamVariableWarnings();
  }

  // a linked directory, or the copy of one the MSEL carries once its variables are read
  private hasTopology(): boolean {
    return (
      !!this.msel.useCaster &&
      (!!this.msel.casterDirectoryId || this.casterTeamVariables !== null)
    );
  }

  setDisplayedColumns() {
    // Team Type is the CITE team type, so it only matters when CITE is in use
    const columns = this.msel.useCite
      ? ['action', 'shortName', 'name', 'email', 'teamType', 'invitation']
      : ['action', 'shortName', 'name', 'email', 'invitation'];
    if (this.hasTopology()) {
      columns.splice(columns.indexOf('invitation'), 0, 'topologyTeam');
    }
    this.displayedColumns = columns;
  }

  // The variable a team's Player team ID is written to: its mapping, or else its name the way
  // Blueprint (and Alloy before it) turns a name into a variable.
  getTeamVariable(team: Team): string {
    if (team.casterTeamVariable) {
      return team.casterTeamVariable;
    }
    const alloyName = (team.name ?? '')
      .toLowerCase()
      .replace(/ /g, '_')
      .replace(/[@&'(\s)<>#]/g, '');
    const name = alloyName.replace(/[^\p{L}\p{Nd}_-]/gu, '');
    if (!name) {
      return '';
    }
    return /^[\p{L}_]/u.test(name) ? name : '_' + name;
  }

  // topology teams no MSEL team writes to, less the optional ones: the template has a default for those
  getUnmappedTopologyTeams(): string[] {
    if (!this.casterTeamVariables) {
      return [];
    }
    const used = this.mselTeams.map((t) => this.getTeamVariable(t));
    return this.casterTeamVariables.filter(
      (v) =>
        !used.includes(v) &&
        (v === PLAYER_ADMIN_TEAM_VARIABLE ||
          this.requiredCasterTeamVariables.includes(v)),
    );
  }

  // Unless a MSEL team named Admin takes its place, Player adds an Admin team, holding only whoever
  // creates the view, to every view Blueprint pushes; by name it writes "admin" unless a MSEL team takes that variable
  getUnmappedTopologyTeamDestination(variable: string): string {
    return variable === PLAYER_ADMIN_TEAM_VARIABLE
      ? "Its VMs will go to the Player view's own Admin team."
      : 'The Caster template gives it no default, so the plan will fail unless Caster supplies it.';
  }

  // the team mapped to the variable this unmapped team would get by name, which then replaces it
  getMappedOverTeam(team: Team): Team {
    if (team.casterTeamVariable) {
      return null;
    }
    const variable = this.getTeamVariable(team);
    return (
      this.mselTeams.find(
        (t) => t.id !== team.id && t.casterTeamVariable === variable,
      ) ?? null
    );
  }

  // the teams that end up writing a variable, the way the API resolves them: a mapped team
  // replaces any team that would get the same variable by name
  resolveTeamVariables(writers: TeamVariableWriter[]): TeamVariableWriter[] {
    const mappedVariables = new Set(
      writers.filter((w) => w.mapped).map((w) => w.variable),
    );
    return writers.filter(
      (w) => w.variable && (w.mapped || !mappedVariables.has(w.variable)),
    );
  }

  toTeamVariableWriter(team: Team): TeamVariableWriter {
    return {
      name: team.name,
      variable: this.getTeamVariable(team),
      mapped: !!team.casterTeamVariable,
    };
  }

  // variables more than one team would write, counting Player's own Admin team; the API refuses those
  // The API refuses them for every Caster MSEL it pushes, whatever its template declares, so they are shown
  // whether the topology is a linked directory or a copy, even one with no team variables
  getDuplicateTeamVariableWarnings(): string[] {
    if (!this.msel.useCaster) {
      return [];
    }
    const writers = this.mselTeams.map((t) => this.toTeamVariableWriter(t));
    // a MSEL team named Admin takes the place of Player's own
    if (
      !this.mselTeams.some(
        (t) => t.name?.trim().toLowerCase() === PLAYER_ADMIN_TEAM_VARIABLE,
      )
    ) {
      writers.push({
        name: PLAYER_ADMIN_TEAM_NAME,
        variable: PLAYER_ADMIN_TEAM_VARIABLE,
        mapped: false,
        isPlayerAdmin: true,
      });
    }
    const byVariable = new Map<string, string[]>();
    this.resolveTeamVariables(writers).forEach((w) =>
      byVariable.set(w.variable, [
        ...(byVariable.get(w.variable) ?? []),
        w.isPlayerAdmin ? w.name : '"' + w.name + '"',
      ]),
    );
    return [...byVariable.entries()]
      .filter(([, names]) => names.length > 1)
      .map(
        ([variable, names]) =>
          names.slice(0, -1).join(', ') +
          ' and ' +
          names[names.length - 1] +
          ' all become "' +
          variable +
          '", so Push will be refused. Rename one or map it to a different topology team.',
      );
  }

  // the MSEL teams, other than this one, that would write each variable
  getTeamVariableUsers(team: Team): { [variable: string]: string[] } {
    const users: { [variable: string]: string[] } = {};
    this.resolveTeamVariables(
      this.mselTeams
        .filter((t) => !team.id || t.id !== team.id)
        .map((t) => this.toTeamVariableWriter(t)),
    ).forEach(
      (w) => (users[w.variable] = [...(users[w.variable] ?? []), w.name]),
    );
    return users;
  }

  // teams mapped to a variable the template no longer declares
  getStaleMappings(): Team[] {
    if (!this.casterTeamVariables) {
      return [];
    }
    return this.mselTeams.filter(
      (t) =>
        t.casterTeamVariable &&
        !this.casterTeamVariables.includes(t.casterTeamVariable),
    );
  }

  addOrEditTeam(team: Team) {
    if (!team) {
      team = {
        name: '',
        shortName: '',
        description: '',
        mselId: this.msel.id,
      };
    } else {
      team = { ...team };
    }
    const dialogRef = this.dialog.open(TeamEditDialogComponent, {
      minWidth: '400px',
      maxWidth: '90vw',
      width: 'auto',
      data: {
        team: team,
        useCite: this.msel.useCite,
        teamTypeList: this.teamTypeList,
        casterTeamVariables: this.casterTeamVariables,
        casterTeamVariableUsers: this.getTeamVariableUsers(team),
        playerTeamRoles: this.msel.usePlayer
          ? this.playerTeamRoles || []
          : null,
      },
    });
    dialogRef.componentInstance.editComplete.subscribe((result) => {
      if (result.saveChanges && result.team) {
        this.saveTeam(result.team);
      }
      dialogRef.close();
    });
  }

  saveTeam(team: Team) {
    if (team.id) {
      this.teamDataService.updateTeam(team);
    } else {
      this.teamDataService.add(team);
    }
  }

  deleteTeam(team: Team): void {
    this.dialogService
      .confirm({
        title: 'Delete Team',
        message: 'Are you sure that you want to delete ' + team.name + '?',
        confirmText: 'Delete',
        cancelText: 'Cancel',
      })
      .afterClosed()
      .subscribe((result) => {
        if (result) {
          this.teamDataService.delete(team.id);
        }
      });
  }

  refreshUnits() {
    this.unitDataService.load();
  }

  addTeamFromUnit() {
    const dialogRef = this.dialog.open(TeamAddDialogComponent, {
      minWidth: '500px',
      maxWidth: '90vw',
      width: '600px',
      maxHeight: '80vh',
      data: {
        unitList: this.unitList,
      },
    });
    dialogRef.componentInstance.editComplete.subscribe((result) => {
      if (result.saveChanges && result.unitId) {
        this.teamDataService.addFromUnit(this.msel.id, result.unitId);
      }
      dialogRef.close();
    });
  }

  getAvailableUsers(teamId: string): any {
    const otherTeamUsers = [] as User[];
    this.teamList.forEach((t) => {
      if (t.id !== teamId) {
        t.users.forEach((u) => {
          otherTeamUsers.push(u);
        });
      }
    });
    const availableUsers = [];
    this.userList.forEach((u) => {
      const availableUser = { ...u } as any;
      availableUser.onATeam = otherTeamUsers.some((tu) => tu.id === u.id);
      availableUsers.push(availableUser);
    });
    return availableUsers;
  }

  applyFilter(filterValue: string) {
    this.filterString = filterValue;
    filterValue = filterValue.toLowerCase();
    this.mselTeams = this.allTeams.filter(
      (team) => team.mselId === this.msel.id,
    );
    this.updateCasterWarnings();
    this.teamList = this.mselTeams
      .filter(
        (team) =>
          team.name.toLowerCase().indexOf(filterValue) >= 0 ||
          team.shortName.toLowerCase().indexOf(filterValue) >= 0,
      )
      .sort((a, b) => this.sortTeams(a, b));
    this.teamDataSource.data = this.teamList;
  }

  sortChanged(sort: Sort) {
    this.sort = sort;
    this.applyFilter(this.filterString);
  }

  sortTeams(a: Team, b: Team): number {
    const dir = this.sort.direction === 'desc' ? -1 : 1;
    switch (this.sort.active) {
      case 'name':
        return (a.name?.toLowerCase() ?? '') < (b.name?.toLowerCase() ?? '')
          ? -dir
          : dir;
      case 'email':
        return (a.email?.toLowerCase() ?? '') < (b.email?.toLowerCase() ?? '')
          ? -dir
          : dir;
      case 'teamType':
        return (this.getCiteTeamTypeName(a.citeTeamTypeId)?.toLowerCase() ??
          '') <
          (this.getCiteTeamTypeName(b.citeTeamTypeId)?.toLowerCase() ?? '')
          ? -dir
          : dir;
      default:
        return (a.shortName?.toLowerCase() ?? '') <
          (b.shortName?.toLowerCase() ?? '')
          ? -dir
          : dir;
    }
  }

  rowClicked(row: Team) {
    if (this.expandedElementId === row.id) {
      this.expandedElementId = '';
    } else {
      this.expandedElementId = row.id;
    }
    this.teamTable().renderRows();
  }

  getRowClass(id: string) {
    return this.expandedElementId === id
      ? 'element-row element-row-expanded'
      : 'element-row element-row-not-expanded';
  }

  ngOnDestroy() {
    this.unsubscribe$.next(null);
    this.unsubscribe$.complete();
  }
}
