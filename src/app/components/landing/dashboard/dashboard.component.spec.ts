// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { Component, input, output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { Observable, Subject, of, throwError } from 'rxjs';
import {
  ComnAuthService,
  ComnSettingsService,
  CrucibleThemeService,
} from '@cmusei/crucible-common';
import {
  Msel,
  MselItemStatus,
  MselRole,
  MselService,
  SystemPermission,
  SystemPermissionsService,
  UserService,
} from 'src/app/generated/blueprint.api';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { CAPABILITY_CARDS, DashboardComponent } from './dashboard.component';
import { ApiStub } from 'src/app/test-utils/api-stub';
import { renderComponent } from 'src/app/test-utils/render-component';
import { permissionApiStubs } from 'src/app/test-utils/mock-permission-data.service';
import { TopbarComponent } from '../../shared/top-bar/topbar.component';
import { FakeImage } from 'src/app/test-utils/fake-image';

@Component({ selector: 'app-topbar', template: '' })
class TopbarStub {
  readonly title = input<string>(undefined);
  readonly topbarView = input<unknown>(undefined);
  readonly imageFilePath = input<string>(undefined);
  readonly urlNavigate = output<string>();
}

const ALPHA: Msel = { id: 'msel-1', name: 'Exercise Alpha' };
const ALL_BUT_CREATE_MSELS = Object.values(SystemPermission).filter(
  (p) => p !== SystemPermission.CreateMsels,
);

async function renderDashboard(
  overrides: {
    permissions?: SystemPermission[];
    permissionsFail?: boolean;
    join?: Msel[];
    launch?: Msel[];
    build?: Msel[];
    buildMsels?: () => Observable<Msel[]>;
    background?: string;
  } = {},
) {
  const {
    permissions = [],
    permissionsFail = false,
    join = [],
    launch = [],
    build = [],
    background,
  } = overrides;
  const mselApi = {
    getMyJoinMsels: vi.fn(() => of(structuredClone(join))),
    getMyLaunchMsels: vi.fn(() => of(structuredClone(launch))),
    getMyMsels: vi.fn(
      overrides.buildMsels ?? (() => of(structuredClone(build))),
    ),
  } satisfies ApiStub<MselService>;
  // empty, so a call to GET users (which needs ViewUsers or ViewMsels) fails the test
  const userApi = {} satisfies ApiStub<UserService>;
  // DashboardComponent loads the permissions itself in ngOnInit, so the real
  // service is provided over the stubbed endpoint, without priming it.
  const permissionApis = permissionApiStubs({ system: permissions });
  if (permissionsFail) {
    permissionApis.systemPermissions.getMySystemPermissions.mockImplementation(
      () => throwError(() => new Error('permissions down')),
    );
  }
  const rendered = await renderComponent(DashboardComponent, {
    imports: [MatCardModule, MatIconModule, MatProgressSpinnerModule],
    childStubs: [{ replace: TopbarComponent, with: TopbarStub }],
    providers: [
      {
        provide: CrucibleThemeService,
        useValue: { isDarkMode: signal(false) },
      },
      {
        provide: SystemPermissionsService,
        useValue: permissionApis.systemPermissions,
      },
      PermissionDataService,
      { provide: MselService, useValue: mselApi },
      { provide: UserService, useValue: userApi },
      {
        provide: ComnSettingsService,
        useValue: {
          settings: {
            AppTopBarImage: '/assets/img/logo-white.png',
            AppLandingBackgroundImage: background,
          },
        } satisfies Pick<ComnSettingsService, 'settings'>,
      },
      {
        provide: ComnAuthService,
        useValue: {
          user$: of({ profile: { sub: 'user-me', name: 'Me' } }),
        } as Pick<ComnAuthService, 'user$'>,
      },
    ],
  });
  rendered.fixture.detectChanges();
  return { ...rendered, mselApi };
}

// A mission card is a link (an <a> without href while greyed out), found by its <h2> title.
const card = (title: string) =>
  screen
    .queryByRole('heading', { level: 2, name: title })
    ?.closest<HTMLElement>('.mission-card') ?? null;
// A capability card above the grid is a button named by its text.
const capabilityCard = (title: string) =>
  screen.queryByRole('button', { name: new RegExp(`^${title}`) });

describe('DashboardComponent', () => {
  /**
   * Verifies: MSELs that fail to load end the spinner with a message in place of the cards, instead of reloading the page.
   * Interacts with: MselService.getMyMsels (stub, errors), ErrorService.
   * Data: the MSEL request fails.
   */
  it('says so when the events fail to load', async () => {
    const { fixture } = await renderDashboard({
      buildMsels: () => throwError(() => new Error('msels down')),
    });

    expect(fixture.componentInstance.isStarted).toBe(true);
    expect(
      screen.getByText(
        'Your events could not be loaded. Reload the page to try again.',
      ),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: once startup has begun, the watchdog does not reload the page while the requests are still running.
   * Interacts with: DashboardComponent.reloadIfNotStarted, reloadPage (spy).
   * Data: the MSEL request never answers.
   */
  it('leaves slow requests to finish rather than reloading', async () => {
    const { fixture } = await renderDashboard({
      buildMsels: () => new Subject<Msel[]>(),
    });
    const reload = vi
      .spyOn(fixture.componentInstance, 'reloadPage')
      .mockImplementation(() => undefined);

    fixture.componentInstance.reloadIfNotStarted();

    expect(fixture.componentInstance.isStarted).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  /**
   * Verifies: permissions that fail to load count as none, so the dashboard still starts and its watchdog does not reload the page.
   * Interacts with: SystemPermissionsService.getMySystemPermissions (stub, errors), real PermissionDataService.
   * Data: one MSEL to manage; the permissions request fails.
   */
  it('starts even when the permissions fail to load', async () => {
    const { fixture } = await renderDashboard({
      build: [ALPHA],
      permissionsFail: true,
    });

    expect(fixture.componentInstance.isStarted).toBe(true);
    expect(card('BUILD')).toBeInTheDocument();
  });

  /**
   * Verifies: each live card is a real link to its page, so middle-click, Ctrl+click and the context menu open it in
   * a new tab, and Enter on it opens it.
   * Interacts with: RouterLink, DashboardComponent template.
   * Data: one MSEL to join, launch and build.
   */
  it('makes each live card a link to its page', async () => {
    await renderDashboard({ join: [ALPHA], launch: [ALPHA], build: [ALPHA] });

    for (const [title, href] of [
      ['JOIN', '/join'],
      ['LAUNCH', '/launch'],
      ['BUILD', '/build'],
    ]) {
      const link = screen.getByRole('link', { name: new RegExp(`^${title}`) });
      expect(link).toBe(card(title));
      expect(link).toHaveAttribute('href', href);
      expect(link).not.toHaveAttribute('aria-disabled', 'true');
      expect(link).not.toHaveAttribute('tabindex');
    }
  });

  /**
   * Verifies: once the current user is known the dashboard loads the user's MSELs and offers a card for each kind it has.
   * Interacts with: MselService.getMyJoinMsels / getMyLaunchMsels / getMyMsels (stubs), real CurrentUserStore through UserDataService.setCurrentUser.
   * Data: one MSEL of each kind; no system permission.
   */
  it('offers join, launch and build cards for the user MSELs', async () => {
    const { mselApi } = await renderDashboard({
      join: [ALPHA],
      launch: [ALPHA],
      build: [ALPHA],
    });

    expect(mselApi.getMyMsels).toHaveBeenCalledTimes(1);
    expect(card('JOIN')).toBeInTheDocument();
    expect(card('LAUNCH')).toBeInTheDocument();
    expect(card('BUILD')).toBeInTheDocument();
  });

  /**
   * Verifies: with CreateMsels the BUILD card is offered even with no MSEL to manage, and is a link to /build.
   * Interacts with: real PermissionDataService (grants: CreateMsels), RouterLink, Router.navigateByUrl (spy).
   * Data: no MSELs; CreateMsels.
   */
  it('offers BUILD with CreateMsels', async () => {
    await renderDashboard({ permissions: [SystemPermission.CreateMsels] });
    const navigate = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);
    const user = userEvent.setup();
    const build = card('BUILD') as HTMLElement;

    expect(build.tagName).toBe('A');
    expect(build).toHaveAttribute('href', '/build');
    await user.click(build);

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(String(navigate.mock.calls[0][0])).toBe('/build');
    expect(screen.queryByText('NO ACCESS')).not.toBeInTheDocument();
  });

  /**
   * Verifies: without CreateMsels and no MSELs the BUILD card still shows, greyed out with the reason, with no href so
   * it opens nothing, not even in a new tab;
   * a user who can do nothing sees the three greyed cards and no extra NO ACCESS card.
   * Interacts with: real PermissionDataService (stubbed grants), DashboardComponent template.
   * Data: no MSELs; every permission but CreateMsels (near miss).
   */
  it('greys out BUILD without CreateMsels or an MSEL', async () => {
    await renderDashboard({ permissions: ALL_BUT_CREATE_MSELS });
    const navigate = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);
    const user = userEvent.setup();
    const build = card('BUILD') as HTMLElement;

    expect(build).toHaveClass('disabled-card');
    expect(build).toHaveAttribute('aria-disabled', 'true');
    expect(build).not.toHaveAttribute('href');
    // still reachable by keyboard and announced as a disabled link
    expect(build).toHaveAttribute('role', 'link');
    expect(build).toHaveAttribute('tabindex', '0');
    expect(
      within(build).getByText(
        'You have no events to build, and no permission to create one',
      ),
    ).toBeInTheDocument();
    expect(within(build).getByText('Manage Events')).toBeInTheDocument();
    await user.click(build);
    expect(navigate).not.toHaveBeenCalled();
    expect(card('JOIN')).toHaveClass('disabled-card');
    expect(card('JOIN')).not.toHaveAttribute('href');
    expect(card('ASSESS')).toHaveClass('disabled-card');
    expect(card('ASSESS')).not.toHaveAttribute('href');
    expect(card('FACILITATE')).toHaveClass('disabled-card');
    expect(card('FACILITATE')).not.toHaveAttribute('href');
    expect(screen.queryByText('NO ACCESS')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/No accessible resources found/),
    ).not.toBeInTheDocument();
  });

  /**
   * Verifies: a participant who assesses nothing still sees JOIN, BUILD and ASSESS, the ASSESS card greyed out saying
   * they are no assessor, so the page keeps its three cards.
   * Interacts with: DashboardComponent template, canAssess.
   * Data: no MSELs to build or assess; every permission but CreateMsels.
   */
  it('shows JOIN, BUILD and ASSESS to a participant, greying out what they cannot use', async () => {
    await renderDashboard({ permissions: ALL_BUT_CREATE_MSELS });

    for (const title of ['JOIN', 'BUILD', 'ASSESS']) {
      expect(card(title)).toBeInTheDocument();
    }
    const assess = card('ASSESS') as HTMLElement;
    expect(assess).toHaveClass('disabled-card');
    expect(
      within(assess).getByText('You are not an assessor on any event'),
    ).toBeInTheDocument();
    const facilitate = card('FACILITATE');
    expect(facilitate).toHaveClass('disabled-card');
    expect(
      within(facilitate).getByText('You are not a facilitator on any event'),
    ).toBeInTheDocument();
  });

  // crucible-common remembers loaded images, so each test uses its own URL.
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeImage.last = undefined;
  });

  /**
   * Verifies: the page shows the background image named in settings once it loads.
   * Interacts with: ComnSettingsService.settings (stub), a stubbed Image, DashboardComponent template.
   * Data: AppLandingBackgroundImage set to a relative asset URL; the image load event fires.
   */
  it('shows the landing background once the image loads', async () => {
    vi.stubGlobal('Image', FakeImage);
    const { fixture, container } = await renderDashboard({
      background:
        '/assets/local/dashboard-shows-the-landing-background-once-the-image-loads.jpg',
    });

    expect(FakeImage.last?.src).toBe(
      '/assets/local/dashboard-shows-the-landing-background-once-the-image-loads.jpg',
    );
    FakeImage.last!.onload!();
    fixture.detectChanges();

    const page = container.querySelector('.command-center') as HTMLElement;
    expect(page.style.getPropertyValue('--crucible-landing-background')).toBe(
      'url("/assets/local/dashboard-shows-the-landing-background-once-the-image-loads.jpg")',
    );
    expect(page.classList.contains('crucible-landing-background')).toBe(true);
  });

  /**
   * Verifies: an image that fails to load leaves the normal page background, as if unset.
   * Interacts with: ComnSettingsService.settings (stub), a stubbed Image, DashboardComponent template.
   * Data: AppLandingBackgroundImage set to a missing image; the image error event fires.
   */
  it('keeps the normal background when the image fails to load', async () => {
    vi.stubGlobal('Image', FakeImage);
    const { fixture, container } = await renderDashboard({
      background:
        '/assets/local/dashboard-keeps-the-normal-background-when-the-image-fails-to-load.jpg',
    });

    FakeImage.last!.onerror?.();
    fixture.detectChanges();

    const page = container.querySelector('.command-center') as HTMLElement;
    expect(page.style.getPropertyValue('--crucible-landing-background')).toBe(
      '',
    );
    expect(page.classList.contains('crucible-landing-background')).toBe(false);
  });

  /**
   * Verifies: without the setting, no image is requested and the normal page background is kept.
   * Interacts with: ComnSettingsService.settings (stub), a stubbed Image, DashboardComponent template.
   * Data: AppLandingBackgroundImage unset.
   */
  it('keeps the normal background without the setting', async () => {
    vi.stubGlobal('Image', FakeImage);
    const { container } = await renderDashboard();

    expect(FakeImage.last).toBeUndefined();
    const page = container.querySelector('.command-center') as HTMLElement;
    expect(page.style.getPropertyValue('--crucible-landing-background')).toBe(
      '',
    );
    expect(page.classList.contains('crucible-landing-background')).toBe(false);
  });
  /**
   * Verifies: ASSESS counts the running events the user can assess, checking every role they hold, and opens /assess.
   * Interacts with: MselService.getMyMsels (stub), real PermissionDataService (no grants), RouterLink.
   * Data: Bravo deployed with Viewer + Evaluator rows; Charlie deployed with Viewer only (near miss on role).
   */
  it('counts the events the user can assess', async () => {
    const roles = (id: string, r: MselRole[]) =>
      r.map((role) => ({ userId: 'user-me', mselId: id, role }));
    await renderDashboard({
      build: [
        {
          id: 'msel-2',
          name: 'Exercise Bravo',
          status: MselItemStatus.Deployed,
          userMselRoles: roles('msel-2', [MselRole.Viewer, MselRole.Evaluator]),
        },
        {
          id: 'msel-3',
          name: 'Exercise Charlie',
          status: MselItemStatus.Deployed,
          userMselRoles: roles('msel-3', [MselRole.Viewer]),
        },
      ],
    });
    const assess = card('ASSESS') as HTMLElement;

    expect(assess.querySelector('.metric-value')?.textContent).toBe('1');
    expect(assess).toHaveAttribute('href', '/assess');
  });

  /**
   * Verifies: FACILITATE counts the running events whose Facilitator View the user can open, a read-only Editor's too, and is
   * a link to /facilitate; an Evaluator's event does not count, and one not yet running only makes the card say so.
   * Interacts with: MselService.getMyMsels (stub), canViewFacilitator, facilitatableMsels.
   * Data: Bravo deployed as Facilitator, Charlie deployed as Editor, Delta deployed as Evaluator (near miss on role), Echo approved
   * as Facilitator (near miss on status).
   */
  it('counts the events the user can facilitate', async () => {
    const roles = (id: string, r: MselRole[]) =>
      r.map((role) => ({ userId: 'user-me', mselId: id, role }));
    const event = (
      id: string,
      role: MselRole,
      status: MselItemStatus,
    ): Msel => ({
      id,
      name: id,
      status,
      userMselRoles: roles(id, [role]),
    });
    await renderDashboard({
      build: [
        event('msel-2', MselRole.Facilitator, MselItemStatus.Deployed),
        event('msel-3', MselRole.Editor, MselItemStatus.Deployed),
        event('msel-4', MselRole.Evaluator, MselItemStatus.Deployed),
        event('msel-5', MselRole.Facilitator, MselItemStatus.Approved),
      ],
    });
    const facilitate = card('FACILITATE');

    expect(facilitate.querySelector('.metric-value')?.textContent).toBe('2');
    expect(facilitate).toHaveAttribute('href', '/facilitate');
  });

  /**
   * Verifies: a facilitator whose events are not running sees the FACILITATE card greyed out, saying there is none running.
   * Interacts with: hasFacilitatorRole.
   * Data: Echo approved, the user its Facilitator.
   */
  it('greys out FACILITATE until a facilitated event runs', async () => {
    await renderDashboard({
      build: [
        {
          id: 'msel-5',
          name: 'Exercise Echo',
          status: MselItemStatus.Approved,
          userMselRoles: [
            { userId: 'user-me', mselId: 'msel-5', role: MselRole.Facilitator },
          ],
        },
      ],
    });
    const facilitate = card('FACILITATE');

    expect(facilitate).toHaveClass('disabled-card');
    expect(facilitate).not.toHaveAttribute('href');
    expect(
      within(facilitate).getByText('No running events available to facilitate'),
    ).toBeInTheDocument();
  });

  /**
   * Verifies: the capability cards describe the stack by feature, with competency-based assessment from xAPI evidence first, and name no application.
   * Interacts with: DashboardComponent template, CAPABILITY_CARDS.
   * Data: no MSELs; no system permission (the cards show for every user).
   */
  it('shows a card for each capability, by feature', async () => {
    const { container } = await renderDashboard();

    const titles = [
      ...container.querySelectorAll('.value-card .value-title'),
    ].map((t) => t.textContent?.trim());
    expect(titles).toEqual([
      'Competency-Based Assessment',
      'Collaborative Planning',
      'Hands-On and Tabletop Exercises',
    ]);
    expect(capabilityCard('Competency-Based Assessment')).toHaveTextContent(
      'See how each team performs against the work roles and skills the exercise is meant to build',
    );
    const allText = CAPABILITY_CARDS.map((c) =>
      [
        c.summary,
        c.data.title,
        c.data.description,
        ...c.data.features,
        ...c.data.benefits,
      ].join(' '),
    ).join(' ');
    expect(allText).not.toMatch(
      /\b(Player|Gallery|CITE|Steamfitter|Caster|TopoMojo|Gameboard)\b/,
    );
  });

  /**
   * Verifies: clicking a capability card, or pressing Enter on it, opens the dialog with that capability's details, and Close shuts it.
   * Interacts with: real MatDialog and CapabilityDialogComponent.
   * Data: the Competency-Based Assessment and Hands-On and Tabletop Exercises cards.
   */
  it('opens the details of a capability card', async () => {
    await renderDashboard();
    const user = userEvent.setup();

    await user.click(
      capabilityCard('Competency-Based Assessment') as HTMLElement,
    );

    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Competency-Based Assessment')).toBeInTheDocument();
    expect(
      dialog.getByText(/^Choose the work roles an exercise trains/),
    ).toBeInTheDocument();
    expect(
      dialog.getByText('Use NICE, DCWF, or your own frameworks'),
    ).toBeInTheDocument();
    expect(
      dialog.getByText('Rate every team on what they did'),
    ).toBeInTheDocument();
    expect(dialog.queryByText(/^Deliver news/)).not.toBeInTheDocument();

    await user.click(dialog.getByRole('button', { name: 'Close' }));
    await vi.waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );

    (capabilityCard('Hands-On and Tabletop Exercises') as HTMLElement).focus();
    await user.keyboard('{Enter}');
    const delivery = within(await screen.findByRole('dialog'));
    expect(
      delivery.getByText('Deliver news, intelligence, and orders move by move'),
    ).toBeInTheDocument();
    expect(
      delivery.getByText(
        'Run the same exercise again for new teams, from one plan',
      ),
    ).toBeInTheDocument();
  });
});
