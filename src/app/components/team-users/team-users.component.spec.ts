// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi } from 'vitest';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatSelectHarness } from '@angular/material/select/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ComponentFixture } from '@angular/core/testing';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { of, throwError } from 'rxjs';
import {
  CiteService,
  Msel,
  MselItemStatus,
  MselRole,
  PlayerService,
  PlayerTeamRole,
  SystemPermission,
  SystemPermissionsService,
  Team,
  TeamRole,
  TeamUser,
  TeamUserService,
  User,
} from 'src/app/generated/blueprint.api';
import { MselStore } from 'src/app/data/msel/msel.store';
import { MselUnitStore } from 'src/app/data/msel-unit/msel-unit.store';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { TeamStore } from 'src/app/data/team/team.store';
import { TeamUserStore } from 'src/app/data/team-user/team-user.store';
import { CurrentUserStore, UserStore } from 'src/app/data/user/user.store';
import { TeamUsersComponent } from './team-users.component';
import { ApiStub } from 'src/app/test-utils/api-stub';
import { renderComponent } from 'src/app/test-utils/render-component';
import { permissionApiStubs } from 'src/app/test-utils/mock-permission-data.service';

const ME = 'user-me';
const ALICE: User = { id: 'user-a', name: 'Alice' };
const BOB: User = { id: 'user-b', name: 'Bob' };
const TEAM: Team = {
  id: 'team-1',
  mselId: 'msel-1',
  name: 'Blue Team',
  shortName: 'BLUE',
};
const ALICE_ON_TEAM: TeamUser = {
  id: 'tu-1',
  teamId: 'team-1',
  userId: 'user-a',
};
const ALL_BUT_MANAGE_MSELS = Object.values(SystemPermission).filter(
  (p) => p !== SystemPermission.ManageMsels,
);

function msel(roles: MselRole[] = [], extra: Partial<Msel> = {}): Msel {
  return {
    id: 'msel-1',
    name: 'Exercise Alpha',
    createdBy: 'someone-else',
    userMselRoles: roles.map((role, i) => ({
      id: `umr-${i}`,
      userId: ME,
      mselId: 'msel-1',
      role,
    })),
    ...extra,
  };
}

function seeded<S extends { set(entities: unknown[]): void }>(
  Store: new () => S,
  entities: unknown[],
) {
  return {
    provide: Store,
    useFactory: () => {
      const store = new Store();
      store.set(structuredClone(entities));
      return store;
    },
  };
}

async function renderTeamUsers(
  overrides: {
    permissions?: SystemPermission[];
    roles?: MselRole[];
    mselExtra?: Partial<Msel>;
    members?: TeamUser[];
  } = {},
) {
  const {
    permissions = [],
    roles = [],
    mselExtra = {},
    members = [ALICE_ON_TEAM],
  } = overrides;
  const playerApi = {
    getPlayerTeamRoles: vi.fn(() =>
      of<PlayerTeamRole[]>([
        { id: 'ptr-1', name: 'Observer' },
        { id: 'ptr-2', name: 'View Admin' },
      ]),
    ),
  } satisfies ApiStub<PlayerService>;
  const citeApi = {
    getTeamRoles: vi.fn(() =>
      of<TeamRole[]>([{ id: 'tr-1', name: 'Incident Commander' }]),
    ),
  } satisfies ApiStub<CiteService>;
  const teamUserApi = {
    createTeamUser: vi.fn((tu: TeamUser) =>
      of<TeamUser>({ ...tu, id: 'tu-2' }),
    ),
    deleteTeamUser: vi.fn(() => of<unknown>(null)),
    setTeamUserPlayerRole: vi.fn(
      (id: string, body: { playerTeamRoleName?: string | null }) =>
        of<TeamUser>({
          ...structuredClone(members.find((m) => m.id === id)),
          playerTeamRoleName: body.playerTeamRoleName,
        }),
    ),
  } satisfies ApiStub<TeamUserService>;
  // TeamUsersComponent loads the permissions itself in ngOnInit, so the real
  // service is provided over the stubbed endpoint, without priming it.
  const permissionApis = permissionApiStubs({ system: permissions });
  const rendered = await renderComponent(TeamUsersComponent, {
    imports: [
      MatButtonModule,
      MatFormFieldModule,
      MatIconModule,
      MatInputModule,
      MatPaginatorModule,
      MatSelectModule,
      MatSortModule,
      MatTableModule,
      MatToolbarModule,
    ],
    declarations: [TeamUsersComponent],
    providers: [
      {
        provide: SystemPermissionsService,
        useValue: permissionApis.systemPermissions,
      },
      PermissionDataService,
      { provide: CiteService, useValue: citeApi },
      { provide: TeamUserService, useValue: teamUserApi },
      { provide: PlayerService, useValue: playerApi },
      // The MSEL page loads all of this; the stores are seeded instead. Alice
      // and Bob are in the MSEL's contributing unit; Alice is on the team.
      {
        provide: MselStore,
        useFactory: () => {
          const store = new MselStore();
          store.set([msel(roles, mselExtra)]);
          store.setActive('msel-1');
          return store;
        },
      },
      {
        provide: CurrentUserStore,
        useFactory: () => {
          const store = new CurrentUserStore();
          store.update({ id: ME, name: 'Me' });
          return store;
        },
      },
      seeded(UserStore, [ALICE, BOB]),
      seeded(TeamStore, [TEAM]),
      seeded(TeamUserStore, members),
      seeded(MselUnitStore, [
        {
          id: 'mu-1',
          mselId: 'msel-1',
          unitId: 'unit-1',
          unit: { id: 'unit-1', users: [ALICE, BOB] },
        },
      ]),
    ],
    inputs: { team: TEAM },
  });
  return { ...rendered, teamUserApi, playerApi, permissionApis };
}

// The first table lists contributors to add, the second the team's members.
const contributors = () => screen.getAllByRole('table')[0];
const members = () => screen.getAllByRole('table')[1];
const playerRole = (name: string) =>
  screen.getByRole('combobox', { name: `Player role of ${name}` });
const playerRoleSelect = (fixture: ComponentFixture<unknown>, name: string) =>
  TestbedHarnessEnvironment.loader(fixture).getHarness(
    MatSelectHarness.with({
      selector: `[aria-label="Player role of ${name}"]`,
    }),
  );

describe('TeamUsersComponent', () => {
  /**
   * Verifies: with ManageMsels, or as the MSEL owner, contributors can be added and members removed and given a team role.
   * Interacts with: real PermissionDataService over SystemPermissionsService (stub), MselPlus.hasRole, real stores and queries.
   * Data: ManageMsels with no role; or no permission with the Owner role. Bob is a contributor, Alice a member.
   */
  it.each([
    {
      label: 'with ManageMsels',
      permissions: [SystemPermission.ManageMsels],
      roles: [],
    },
    { label: 'as the MSEL owner', permissions: [], roles: [MselRole.Owner] },
  ])('manages team members $label', async ({ permissions, roles }) => {
    const { teamUserApi } = await renderTeamUsers({ permissions, roles });
    const user = userEvent.setup();

    expect(within(members()).getByRole('combobox')).toHaveAttribute(
      'aria-disabled',
      'false',
    );
    await user.click(
      within(contributors()).getByRole('button', { name: 'Add Bob to Team' }),
    );
    expect(teamUserApi.createTeamUser).toHaveBeenCalledWith({
      teamId: 'team-1',
      userId: 'user-b',
    });

    // Same case as 'labels the Remove button without the member name'.
    const aliceRow = within(members())
      .getByText('Alice')
      .closest('mat-row') as HTMLElement;
    await user.click(
      within(aliceRow).getByRole('button', { name: 'Remove from Team' }),
    );
    expect(teamUserApi.deleteTeamUser).toHaveBeenCalledWith('tu-1');
  });

  /**
   * Verifies: without ManageMsels and not the owner, the members are listed but cannot be added, removed or given a role, even with EditMsels as an MSEL Editor.
   * Interacts with: real PermissionDataService (stubbed grants), TeamUsersComponent.canEditMsel.
   * Data: every permission but ManageMsels (near miss); MSEL roles Editor and Approver.
   */
  it('lists the team read-only without ManageMsels or ownership', async () => {
    await renderTeamUsers({
      permissions: ALL_BUT_MANAGE_MSELS,
      roles: [MselRole.Editor, MselRole.Approver],
    });

    expect(within(members()).getByText('Alice')).toBeInTheDocument();
    expect(within(contributors()).getByText('Bob')).toBeInTheDocument();
    expect(
      within(contributors()).queryByRole('button', { name: 'Add Bob to Team' }),
    ).not.toBeInTheDocument();
    expect(
      within(members()).queryByRole('button', { name: /^Remove/ }),
    ).not.toBeInTheDocument();
    expect(within(members()).getByRole('combobox')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  /**
   * Verifies: the member's Remove button's accessible name is "Remove from Team", without the member (current behavior).
   * Interacts with: TeamUsersComponent template.
   * Data: ManageMsels; Alice on the team.
   */
  it('labels the Remove button without the member name', async () => {
    await renderTeamUsers({ permissions: [SystemPermission.ManageMsels] });

    // Current behavior; see agent-docs/ui-test-bugs/blueprint.ui.md.
    expect(
      within(members()).getByRole('button', { name: /^Remove/ }),
    ).toHaveAccessibleName('Remove from Team');
  });
  describe('Player Role', () => {
    /**
     * Verifies: a MSEL not using Player has no Player Role column and does not ask Player for its roles.
     * Interacts with: displayedTeamUserColumns, PlayerService.getPlayerTeamRoles (stub).
     * Data: MSEL role Owner; a MSEL not using Player.
     */
    it('has no Player Role column for a MSEL not using Player', async () => {
      const { playerApi } = await renderTeamUsers({ roles: [MselRole.Owner] });

      expect(
        within(members()).queryByText('Player Role'),
      ).not.toBeInTheDocument();
      expect(playerApi.getPlayerTeamRoles).not.toHaveBeenCalled();
    });

    /**
     * Verifies: the owner gives a member one of Player's team roles, saved by name, or none, which leaves the member the team's role.
     * Interacts with: PlayerService.getPlayerTeamRoles (stub), the Player role select (MatSelectHarness), TeamUserService.setTeamUserPlayerRole (stub), TeamUserStore.
     * Data: MSEL role Owner; a MSEL using Player; Alice on the team with no Player role; Player's roles Observer and View Admin.
     */
    it("saves a member's Player role", async () => {
      const { fixture, teamUserApi, playerApi } = await renderTeamUsers({
        roles: [MselRole.Owner],
        mselExtra: { usePlayer: true },
      });
      const select = await playerRoleSelect(fixture, 'Alice');

      expect(playerApi.getPlayerTeamRoles).toHaveBeenCalledTimes(1);
      expect(await select.getValueText()).toBe("-- None (the team's role) --");
      await select.open();
      expect(
        await Promise.all((await select.getOptions()).map((o) => o.getText())),
      ).toEqual(["-- None (the team's role) --", 'Observer', 'View Admin']);
      await select.clickOptions({ text: 'Observer' });
      fixture.detectChanges();

      expect(teamUserApi.setTeamUserPlayerRole).toHaveBeenCalledExactlyOnceWith(
        'tu-1',
        { playerTeamRoleName: 'Observer' },
      );
      // the saved member is a new row
      expect(
        await (await playerRoleSelect(fixture, 'Alice')).getValueText(),
      ).toBe('Observer');
    });

    /**
     * Verifies: a stored role Player no longer lists stays selected and offered, and None clears it to null.
     * Interacts with: playerRoleOptions, the Player role select (MatSelectHarness), TeamUserService.setTeamUserPlayerRole (stub).
     * Data: ManageUsers; a MSEL using Player; Alice with Player role Retired Role.
     */
    it('keeps a stored role Player does not list, and clears it', async () => {
      const { fixture, teamUserApi } = await renderTeamUsers({
        permissions: [SystemPermission.ManageUsers],
        mselExtra: { usePlayer: true },
        members: [{ ...ALICE_ON_TEAM, playerTeamRoleName: 'Retired Role' }],
      });
      const select = await playerRoleSelect(fixture, 'Alice');

      expect(await select.getValueText()).toBe('Retired Role');
      await select.open();
      expect(
        await Promise.all((await select.getOptions()).map((o) => o.getText())),
      ).toEqual([
        "-- None (the team's role) --",
        'Retired Role',
        'Observer',
        'View Admin',
      ]);
      await select.clickOptions({ text: "-- None (the team's role) --" });

      expect(teamUserApi.setTeamUserPlayerRole).toHaveBeenCalledExactlyOnceWith(
        'tu-1',
        { playerTeamRoleName: null },
      );
    });

    /**
     * Verifies: a role the API refuses is reverted to the stored one.
     * Interacts with: TeamUserService.setTeamUserPlayerRole (stub, 403), TeamUserDataService.updateStore.
     * Data: MSEL role Owner; a MSEL using Player; Alice with no Player role, given View Admin.
     */
    it('reverts a role the API refuses', async () => {
      const { fixture, teamUserApi } = await renderTeamUsers({
        roles: [MselRole.Owner],
        mselExtra: { usePlayer: true },
      });
      teamUserApi.setTeamUserPlayerRole.mockReturnValueOnce(
        throwError(() => ({ status: 403 })),
      );
      const select = await playerRoleSelect(fixture, 'Alice');

      await select.clickOptions({ text: 'View Admin' });
      fixture.detectChanges();

      expect(
        await (await playerRoleSelect(fixture, 'Alice')).getValueText(),
      ).toBe("-- None (the team's role) --");
    });

    /**
     * Verifies: an editor without ManageUsers, and anyone while the integrations are deployed, sees members' Player roles but cannot change them.
     * Interacts with: canSetPlayerRole.
     * Data: every permission but ManageUsers with the Editor role (near miss: ManageMsels); or the Owner of a deployed MSEL with a Player view.
     */
    it.each([
      {
        label: 'without ManageUsers or ownership',
        permissions: Object.values(SystemPermission).filter(
          (p) => p !== SystemPermission.ManageUsers,
        ),
        roles: [MselRole.Editor],
        mselExtra: { usePlayer: true },
      },
      {
        label: 'while the integrations are deployed',
        permissions: [],
        roles: [MselRole.Owner],
        mselExtra: {
          usePlayer: true,
          status: MselItemStatus.Deployed,
          playerViewId: 'view-1',
        },
      },
    ])(
      "keeps members' Player roles fixed $label",
      async ({ permissions, roles, mselExtra }) => {
        await renderTeamUsers({ permissions, roles, mselExtra });

        expect(playerRole('Alice')).toHaveAttribute('aria-disabled', 'true');
      },
    );
  });
});
