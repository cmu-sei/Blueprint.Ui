/*
 Copyright 2023 Carnegie Mellon University. All Rights Reserved.
 Released under a MIT (SEI)-style license. See LICENSE.md in the
 project root for license information.
*/

import { Injectable, OnDestroy, inject } from '@angular/core';
import { ComnAuthService, ComnSettingsService } from '@cmusei/crucible-common';
import * as signalR from '@microsoft/signalr';
import {
  AutomationResult,
  AutomationRun,
  AutomationTask,
  Card,
  CardTeam,
  Catalog,
  CiteAction,
  CiteDuty,
  DataField,
  DataOption,
  DataValue,
  Injectm,
  InjectType,
  Move,
  Msel,
  MselUnit,
  Organization,
  PlayerApplication,
  PlayerApplicationTeam,
  ScenarioEvent,
  Team,
  TeamUser,
  Unit,
  User,
  UserMselRole,
} from 'src/app/generated/blueprint.api';
import { AutomationRunDataService } from '../data/automation-run/automation-run-data.service';
import { AutomationTaskDataService } from '../data/automation-task/automation-task-data.service';
import { CardDataService } from '../data/card/card-data.service';
import { CardTeamDataService } from '../data/team/card-team-data.service';
import { CatalogDataService } from '../data/catalog/catalog-data.service';
import { CiteActionDataService } from '../data/cite-action/cite-action-data.service';
import { CiteDutyDataService } from '../data/cite-duty/cite-duty-data.service';
import { DataFieldDataService } from '../data/data-field/data-field-data.service';
import { DataOptionDataService } from '../data/data-option/data-option-data.service';
import { DataValueDataService } from '../data/data-value/data-value-data.service';
import { InjectmDataService } from '../data/injectm/injectm-data.service';
import { InjectTypeDataService } from '../data/inject-type/inject-type-data.service';
import { MoveDataService } from '../data/move/move-data.service';
import { MselDataService } from '../data/msel/msel-data.service';
import { MselUnitDataService } from '../data/msel-unit/msel-unit-data.service';
import { UnitDataService } from '../data/unit/unit-data.service';
import { OrganizationDataService } from '../data/organization/organization-data.service';
import { PlayerApplicationDataService } from '../data/player-application/player-application-data.service';
import { PlayerApplicationTeamDataService } from '../data/team/player-application-team-data.service';
import { ScenarioEventDataService } from '../data/scenario-event/scenario-event-data.service';
import { TeamDataService } from 'src/app/data/team/team-data.service';
import { TeamUserDataService } from '../data/team-user/team-user-data.service';
import { UserDataService } from 'src/app/data/user/user-data.service';
import { UserMselRoleDataService } from '../data/user-msel-role/user-msel-role-data.service';
import { HubReconnectService } from './hub-reconnect.service';
import { Subject } from 'rxjs';
import { PresenceState, PresenceStore } from './presence.store';
import { takeUntil } from 'rxjs/operators';

export type { PresenceActor } from './presence.store';

// what a model call has written so far, sent to the drafting user while its answer streams in
export interface AiDraftProgress {
  operation: string;
  mselId?: string;
  draftId?: string;
  characters: number;
  // the items in each list of the answer so far: moves, injects, citeActions, ...
  counts: Record<string, number>;
  done: boolean;
}

// who is building a MSEL with AI in a browser tab, sent to every tab on the MSEL when it changes; null when no tab is
export interface AiBuilderChange {
  mselId: string;
  builder?: { userId: string; userName?: string } | null;
}

// sent to the tab that was building a MSEL when another tab takes the build over
export interface AiBuildTakenOver {
  mselId: string;
  userName?: string;
}

export enum ApplicationArea {
  home = '',
  admin = 'Admin',
}
@Injectable({
  providedIn: 'root',
})
export class SignalRService implements OnDestroy {
  private authService = inject(ComnAuthService);
  private settingsService = inject(ComnSettingsService);
  private automationRunDataService = inject(AutomationRunDataService);
  private automationTaskDataService = inject(AutomationTaskDataService);
  private cardDataService = inject(CardDataService);
  private cardTeamDataService = inject(CardTeamDataService);
  private catalogDataService = inject(CatalogDataService);
  private citeActionDataService = inject(CiteActionDataService);
  private citeDutyDataService = inject(CiteDutyDataService);
  private dataFieldDataService = inject(DataFieldDataService);
  private dataOptionDataService = inject(DataOptionDataService);
  private dataValueDataService = inject(DataValueDataService);
  private injectmDataService = inject(InjectmDataService);
  private injectTypeDataService = inject(InjectTypeDataService);
  private moveDataService = inject(MoveDataService);
  private mselDataService = inject(MselDataService);
  private mselUnitDataService = inject(MselUnitDataService);
  private unitDataService = inject(UnitDataService);
  private organizationDataService = inject(OrganizationDataService);
  private playerApplicationDataService = inject(PlayerApplicationDataService);
  private playerApplicationTeamDataService = inject(
    PlayerApplicationTeamDataService,
  );
  private scenarioEventDataService = inject(ScenarioEventDataService);
  private teamDataService = inject(TeamDataService);
  private teamUserDataService = inject(TeamUserDataService);
  private userDataService = inject(UserDataService);
  private userMselRoleDataService = inject(UserMselRoleDataService);
  private hubReconnectService = inject(HubReconnectService);

  private hubConnection: signalR.HubConnection;
  private applicationArea: ApplicationArea;
  private connectionPromise: Promise<void>;
  private isJoined = false;
  private mselId = '';
  private token = '';
  private unsubscribe$ = new Subject();
  private presenceStore = inject(PresenceStore);
  private myUserId = '';
  readonly actors$ = this.presenceStore.actors$;
  /** The MSELs whose Tasks page was told its tasks or score changed, by id. */
  readonly participantTasksChanged$ = new Subject<string>();
  /** The MSELs whose Exercise View page was told that what it shows may have changed, by id. */
  readonly exerciseViewChanged$ = new Subject<string>();

  aiDraftProgress$ = new Subject<AiDraftProgress>();
  aiBuilderChanged$ = new Subject<AiBuilderChange>();
  aiBuildTakenOver$ = new Subject<AiBuildTakenOver>();

  // this tab's hub connection, which the API knows the tab building a MSEL by; undefined until it is connected
  get connectionId(): string | undefined {
    return this.hubConnection?.connectionId ?? undefined;
  }

  constructor() {
    this.authService.user$
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((user) => {
        this.myUserId = user?.profile?.sub ?? '';
        this.presenceStore.setMyUserId(this.myUserId);
        this.reconnect();
      });
  }

  public startConnection(applicationArea: ApplicationArea): Promise<void> {
    if (this.connectionPromise && this.applicationArea === applicationArea) {
      return this.connectionPromise;
    }

    this.applicationArea = applicationArea;
    this.hubConnection = new signalR.HubConnectionBuilder()
      .withUrl(this.getHubUrlWithAuth())
      .withAutomaticReconnect(new RetryPolicy(120, 0, 5))
      .withStatefulReconnect()
      .configureLogging(signalR.LogLevel.Information)
      .build();

    // Presence is only as good as the connection; selecting the MSEL again refills it. Anyone who leaves
    // while this client is away would otherwise stay listed, and a restarted API numbers from the start.
    // A connection that has been replaced says nothing about the current one.
    const connection = this.hubConnection;
    const connectionLost = () => {
      if (connection === this.hubConnection) {
        this.presenceStore.clear();
      }
    };
    connection.onreconnecting(connectionLost);
    connection.onclose(connectionLost);

    // A new connection: the server replays nothing sent while the old one was down, so once it has
    // rejoined its groups the pages reload what they show.
    this.hubConnection.onreconnected(() => {
      this.join().then(() => this.hubReconnectService.announceReconnected());
    });

    this.addHandlers();
    this.connectionPromise = this.hubConnection.start();
    this.connectionPromise.then((x) => this.join());

    return this.connectionPromise;
  }

  private getHubUrlWithAuth(): string {
    const accessToken = this.authService.getAuthorizationToken();
    if (accessToken !== this.token) {
      this.token = accessToken;
      if (!this.token) {
        location.reload();
      }
    }
    const hubUrl = `${this.settingsService.settings.ApiUrl}/hubs/main?bearer=${accessToken}`;
    return hubUrl;
  }

  /** Joins the area's groups; resolves once the hub has added this connection to them. */
  public join(): Promise<void> {
    if (this.hubConnection.state === signalR.HubConnectionState.Connected) {
      const joined = this.hubConnection.invoke<void>(
        'Join' + this.applicationArea,
      );
      this.isJoined = true;
      // the MSEL asked for last, which a selection still waiting for the connection hasn't made the open one yet
      if (this.requestedMselId) {
        const mselId = this.requestedMselId;
        const selection = this.selection;
        setTimeout(() => this.selectWhenConnected(mselId, selection), 100);
      }
      return joined;
    }
    return Promise.resolve();
  }

  public leave() {
    if (this.isJoined) {
      this.hubConnection.invoke('Leave' + this.applicationArea);
    }
    this.isJoined = false;
    this.selection++;
    this.requestedMselId = '';
    this.mselId = '';
    this.presenceStore.clear();
  }

  /**
   * Joins a MSEL's Tasks page group, which is told only that the MSEL's participant tasks or score changed; it waits
   * for the connection as selectMsel does. A reconnect replaces the connection, so the page joins again then.
   */
  // the Tasks pages that want their group: a join that waits for the connection gives up once its page has left
  private readonly participantGroups = new Set<string>();

  public joinParticipantTasks(mselId: string) {
    this.joinPageGroup(this.participantGroups, 'ParticipantTasks', mselId);
  }

  public leaveParticipantTasks(mselId: string) {
    this.leavePageGroup(this.participantGroups, 'ParticipantTasks', mselId);
  }

  /**
   * Joins a MSEL's Exercise View page group, which is told only that what the page shows may have changed, as the
   * Tasks page's group is: a participant may not join the MSEL's own group. A reconnect replaces the connection, so
   * the page joins again then.
   */
  private readonly exerciseViewGroups = new Set<string>();

  public joinExerciseView(mselId: string) {
    this.joinPageGroup(this.exerciseViewGroups, 'ExerciseView', mselId);
  }

  public leaveExerciseView(mselId: string) {
    this.leavePageGroup(this.exerciseViewGroups, 'ExerciseView', mselId);
  }

  private joinPageGroup(groups: Set<string>, name: string, mselId: string) {
    groups.add(mselId);
    this.joinWhenConnected(groups, name, mselId);
  }

  private joinWhenConnected(groups: Set<string>, name: string, mselId: string) {
    if (!groups.has(mselId)) return;
    if (this.hubConnection?.state !== signalR.HubConnectionState.Connected) {
      setTimeout(() => this.joinWhenConnected(groups, name, mselId), 500);
      return;
    }
    this.hubConnection.invoke('Join' + name, mselId).catch(() => {
      // the page reads what it shows on load anyway; it only misses live updates
    });
  }

  private leavePageGroup(groups: Set<string>, name: string, mselId: string) {
    groups.delete(mselId);
    if (this.hubConnection?.state === signalR.HubConnectionState.Connected) {
      this.hubConnection.invoke('Leave' + name, mselId).catch(() => {
        // the server drops the group with the connection
      });
    }
  }

  // counts selections: one waiting for the connection gives up once another selection, or clearing it, replaced it
  private selection = 0;
  private requestedMselId = '';

  public selectMsel(mselId: string) {
    this.requestedMselId = mselId;
    this.selectWhenConnected(mselId, ++this.selection);
  }

  private selectWhenConnected(mselId: string, selection: number) {
    if (selection !== this.selection) return;
    if (this.hubConnection?.state !== signalR.HubConnectionState.Connected) {
      setTimeout(() => this.selectWhenConnected(mselId, selection), 500);
    } else if (this.isJoined) {
      if (this.applicationArea !== ApplicationArea.admin) {
        // Selecting the MSEL that is already open keeps the list, and its colours, as they are.
        if (mselId !== this.mselId) {
          this.presenceStore.clear();
        }
        this.mselId = mselId;
        this.hubConnection.invoke('selectMsel', [mselId]).then(
          (state: PresenceState) => {
            this.presenceStore.apply(state, this.mselId, this.myUserId);
          },
          () => {
            // Ignore errors during rapid navigation
          },
        );
      }
    }
  }

  public clearPresence() {
    if (
      this.hubConnection?.state === signalR.HubConnectionState.Connected &&
      this.mselId &&
      this.applicationArea !== ApplicationArea.admin
    ) {
      this.hubConnection.invoke('selectMsel', []).catch(() => {
        // Ignore errors during rapid navigation
      });
    }
    this.selection++;
    this.requestedMselId = '';
    this.mselId = '';
    this.presenceStore.clear();
  }

  private reconnect() {
    if (this.hubConnection != null) {
      this.hubConnection.stop().then(() => {
        this.hubConnection.baseUrl = this.getHubUrlWithAuth();
        this.connectionPromise = this.hubConnection.start();
        this.connectionPromise.then(() => {
          if (
            this.hubConnection.state !== signalR.HubConnectionState.Connected
          ) {
            setTimeout(() => this.reconnect(), 500);
          } else {
            // Restarting replaced the connection too, so anything sent in between was missed.
            this.join().then(() =>
              this.hubReconnectService.announceReconnected(),
            );
          }
        });
      });
    }
  }

  private addHandlers() {
    this.addAutomationHandlers();
    this.addCardHandlers();
    this.addCardTeamHandlers();
    this.addCatalogHandlers();
    this.addCiteActionHandlers();
    this.addCiteDutyHandlers();
    this.addDataFieldHandlers();
    this.addDataOptionHandlers();
    this.addDataValueHandlers();
    this.addInjectmHandlers();
    this.addInjectTypeHandlers();
    this.addMoveHandlers();
    this.addMselHandlers();
    this.addMselUnitHandlers();
    this.addUnitHandlers();
    this.addUnitUserHandlers();
    this.addOrganizationHandlers();
    this.addPlayerApplicationHandlers();
    this.addPlayerApplicationTeamHandlers();
    this.addScenarioEventHandlers();
    this.addTeamHandlers();
    this.addTeamUserHandlers();
    this.addUserHandlers();
    this.addUserMselRoleHandlers();
    this.addPresenceHandlers();
  }

  // Runs and results reach only the MSEL's facilitation group: those who can open its Facilitator View.
  private addAutomationHandlers() {
    this.hubConnection.on('AutomationTaskCreated', (task: AutomationTask) => {
      this.automationTaskDataService.updateStore(task);
    });
    this.hubConnection.on('AutomationTaskUpdated', (task: AutomationTask) => {
      this.automationTaskDataService.updateStore(task);
    });
    this.hubConnection.on('AutomationTaskDeleted', (id: string) => {
      this.automationTaskDataService.deleteFromStore(id);
    });
    this.hubConnection.on('AutomationRunCreated', (run: AutomationRun) => {
      this.automationRunDataService.updateStore(run);
    });
    this.hubConnection.on('AutomationRunUpdated', (run: AutomationRun) => {
      this.automationRunDataService.updateStore(run);
    });
    this.hubConnection.on('AutomationRunDeleted', (id: string) => {
      this.automationRunDataService.deleteFromStore(id);
    });
    this.hubConnection.on(
      'AutomationResultCreated',
      (result: AutomationResult) => {
        this.automationRunDataService.updateResult(result);
      },
    );
    this.hubConnection.on(
      'AutomationResultUpdated',
      (result: AutomationResult) => {
        this.automationRunDataService.updateResult(result);
      },
    );
    this.hubConnection.on('AutomationResultDeleted', (id: string) => {
      this.automationRunDataService.deleteResult(id);
    });
    this.hubConnection.on('ParticipantTasksChanged', (mselId: string) => {
      this.participantTasksChanged$.next(mselId);
    });
    this.hubConnection.on('ExerciseViewChanged', (mselId: string) => {
      this.exerciseViewChanged$.next(mselId);
    });
  }

  private addCardHandlers() {
    this.hubConnection.on('CardUpdated', (card: Card) => {
      this.cardDataService.updateStore(card);
    });

    this.hubConnection.on('CardCreated', (card: Card) => {
      this.cardDataService.updateStore(card);
    });

    this.hubConnection.on('CardDeleted', (id: string) => {
      this.cardDataService.deleteFromStore(id);
    });
  }

  private addCardTeamHandlers() {
    this.hubConnection.on('CardTeamUpdated', (cardTeam: CardTeam) => {
      this.cardTeamDataService.updateStore(cardTeam);
    });

    this.hubConnection.on('CardTeamCreated', (cardTeam: CardTeam) => {
      this.cardTeamDataService.updateStore(cardTeam);
    });

    this.hubConnection.on('CardTeamDeleted', (id: string) => {
      this.cardTeamDataService.deleteFromStore(id);
    });
  }

  private addCatalogHandlers() {
    this.hubConnection.on('CatalogUpdated', (catalog: Catalog) => {
      this.catalogDataService.updateStore(catalog);
    });

    this.hubConnection.on('CatalogCreated', (catalog: Catalog) => {
      this.catalogDataService.updateStore(catalog);
    });

    this.hubConnection.on('CatalogDeleted', (id: string) => {
      this.catalogDataService.deleteFromStore(id);
    });
  }

  private addCiteActionHandlers() {
    this.hubConnection.on('CiteActionUpdated', (citeAction: CiteAction) => {
      this.citeActionDataService.updateStore(citeAction);
    });

    this.hubConnection.on('CiteActionCreated', (citeAction: CiteAction) => {
      this.citeActionDataService.updateStore(citeAction);
    });

    this.hubConnection.on('CiteActionDeleted', (id: string) => {
      this.citeActionDataService.deleteFromStore(id);
    });
  }

  private addCiteDutyHandlers() {
    this.hubConnection.on('CiteDutyUpdated', (citeDuty: CiteDuty) => {
      this.citeDutyDataService.updateStore(citeDuty);
    });

    this.hubConnection.on('CiteDutyCreated', (citeDuty: CiteDuty) => {
      this.citeDutyDataService.updateStore(citeDuty);
    });

    this.hubConnection.on('CiteDutyDeleted', (id: string) => {
      this.citeDutyDataService.deleteFromStore(id);
    });
  }

  private addDataFieldHandlers() {
    this.hubConnection.on('DataFieldUpdated', (dataField: DataField) => {
      this.dataFieldDataService.updateStore(dataField);
    });

    this.hubConnection.on('DataFieldCreated', (dataField: DataField) => {
      this.dataFieldDataService.updateStore(dataField);
    });

    this.hubConnection.on('DataFieldDeleted', (id: string) => {
      this.dataFieldDataService.deleteFromStore(id);
    });
  }

  private addDataOptionHandlers() {
    this.hubConnection.on('DataOptionUpdated', (dataOption: DataOption) => {
      this.dataOptionDataService.updateStore(dataOption);
    });

    this.hubConnection.on('DataOptionCreated', (dataOption: DataOption) => {
      this.dataOptionDataService.updateStore(dataOption);
    });

    this.hubConnection.on('DataOptionDeleted', (id: string) => {
      this.dataOptionDataService.deleteFromStore(id);
    });
  }

  private addDataValueHandlers() {
    this.hubConnection.on('DataValueUpdated', (dataValue: DataValue) => {
      this.dataValueDataService.updateStore(dataValue);
    });

    this.hubConnection.on('DataValueCreated', (dataValue: DataValue) => {
      this.dataValueDataService.updateStore(dataValue);
    });

    this.hubConnection.on('DataValueDeleted', (id: string) => {
      this.dataValueDataService.deleteFromStore(id);
    });
  }

  private addInjectmHandlers() {
    this.hubConnection.on('InjectUpdated', (injectm: Injectm) => {
      this.injectmDataService.updateStore(injectm);
    });

    this.hubConnection.on('InjectCreated', (injectm: Injectm) => {
      this.injectmDataService.updateStore(injectm);
    });

    this.hubConnection.on('InjectDeleted', (id: string) => {
      this.injectmDataService.deleteFromStore(id);
    });
  }

  private addInjectTypeHandlers() {
    this.hubConnection.on('InjectTypeUpdated', (injectType: InjectType) => {
      this.injectTypeDataService.updateStore(injectType);
    });

    this.hubConnection.on('InjectTypeCreated', (injectType: InjectType) => {
      this.injectTypeDataService.updateStore(injectType);
    });

    this.hubConnection.on('InjectTypeDeleted', (id: string) => {
      this.injectTypeDataService.deleteFromStore(id);
    });
  }

  private addMoveHandlers() {
    this.hubConnection.on('MoveUpdated', (move: Move) => {
      this.moveDataService.updateStore(move);
    });

    this.hubConnection.on('MoveCreated', (move: Move) => {
      this.moveDataService.updateStore(move);
    });

    this.hubConnection.on('MoveDeleted', (id: string) => {
      this.moveDataService.deleteFromStore(id);
    });
  }

  private addMselHandlers() {
    this.hubConnection.on('MselUpdated', (msel: Msel) => {
      this.mselDataService.updateStore(msel);
    });

    this.hubConnection.on('MselCreated', (msel: Msel) => {
      this.mselDataService.updateStore(msel);
    });

    this.hubConnection.on('MselDeleted', (id: string) => {
      this.mselDataService.deleteFromStore(id);
    });

    this.hubConnection.on(
      'IntegrationStatusUpdated',
      (mselId: string, integrationStatus: string) => {
        this.mselDataService.updateIntegrationStatus(mselId, integrationStatus);
      },
    );

    this.hubConnection.on(
      'CasterIdsUpdated',
      (mselId: string, casterWorkspaceId: string, casterRunId: string) => {
        this.mselDataService.updateCasterIds(
          mselId,
          casterWorkspaceId,
          casterRunId,
        );
      },
    );

    this.hubConnection.on('AiDraftProgress', (progress: AiDraftProgress) => {
      this.aiDraftProgress$.next(progress);
    });

    this.hubConnection.on('AiBuilderChanged', (change: AiBuilderChange) => {
      this.aiBuilderChanged$.next(change);
    });

    this.hubConnection.on('AiBuildTakenOver', (takenOver: AiBuildTakenOver) => {
      this.aiBuildTakenOver$.next(takenOver);
    });
  }

  private addMselUnitHandlers() {
    this.hubConnection.on('MselUnitUpdated', (mselUnit: MselUnit) => {
      this.mselUnitDataService.updateStore(mselUnit);
    });

    this.hubConnection.on('MselUnitCreated', (mselUnit: MselUnit) => {
      this.mselUnitDataService.updateStore(mselUnit);
    });

    this.hubConnection.on('MselUnitDeleted', (id: string) => {
      this.mselUnitDataService.deleteFromStore(id);
    });
  }

  private addUnitHandlers() {
    this.hubConnection.on('UnitCreated', (unit: Unit) => {
      this.unitDataService.updateStore(unit);
    });

    this.hubConnection.on('UnitUpdated', (unit: Unit) => {
      this.unitDataService.updateStore(unit);
      if (this.mselId) {
        this.mselUnitDataService.loadByMsel(this.mselId);
      }
    });

    this.hubConnection.on('UnitDeleted', (id: string) => {
      this.unitDataService.deleteFromStore(id);
      if (this.mselId) {
        this.mselUnitDataService.loadByMsel(this.mselId);
      }
    });
  }

  private addUnitUserHandlers() {
    this.hubConnection.on('UnitUserCreated', (unitUser: any) => {
      if (this.mselId) {
        this.mselUnitDataService.loadByMsel(this.mselId);
      }
    });

    this.hubConnection.on('UnitUserDeleted', (unitUser: any) => {
      if (this.mselId) {
        this.mselUnitDataService.loadByMsel(this.mselId);
      }
    });
  }

  private addOrganizationHandlers() {
    this.hubConnection.on(
      'OrganizationUpdated',
      (organization: Organization) => {
        this.organizationDataService.updateStore(organization);
      },
    );

    this.hubConnection.on(
      'OrganizationCreated',
      (organization: Organization) => {
        this.organizationDataService.updateStore(organization);
      },
    );

    this.hubConnection.on('OrganizationDeleted', (id: string) => {
      this.organizationDataService.deleteFromStore(id);
    });
  }

  private addPlayerApplicationHandlers() {
    this.hubConnection.on(
      'PlayerApplicationUpdated',
      (playerApplication: PlayerApplication) => {
        this.playerApplicationDataService.updateStore(playerApplication);
      },
    );

    this.hubConnection.on(
      'PlayerApplicationCreated',
      (playerApplication: PlayerApplication) => {
        this.playerApplicationDataService.updateStore(playerApplication);
      },
    );

    this.hubConnection.on('PlayerApplicationDeleted', (id: string) => {
      this.playerApplicationDataService.deleteFromStore(id);
    });
  }

  private addPlayerApplicationTeamHandlers() {
    this.hubConnection.on(
      'PlayerApplicationTeamUpdated',
      (playerApplicationTeam: PlayerApplicationTeam) => {
        this.playerApplicationTeamDataService.updateStore(
          playerApplicationTeam,
        );
      },
    );

    this.hubConnection.on(
      'PlayerApplicationTeamCreated',
      (playerApplicationTeam: PlayerApplicationTeam) => {
        this.playerApplicationTeamDataService.updateStore(
          playerApplicationTeam,
        );
      },
    );

    this.hubConnection.on('PlayerApplicationTeamDeleted', (id: string) => {
      this.playerApplicationTeamDataService.deleteFromStore(id);
    });
  }

  private addScenarioEventHandlers() {
    this.hubConnection.on(
      'ScenarioEventUpdated',
      (scenarioEvent: ScenarioEvent) => {
        this.scenarioEventDataService.updateStore(scenarioEvent);
      },
    );

    this.hubConnection.on(
      'ScenarioEventCreated',
      (scenarioEvent: ScenarioEvent) => {
        this.scenarioEventDataService.updateStore(scenarioEvent);
      },
    );

    this.hubConnection.on('ScenarioEventDeleted', (id: string) => {
      this.scenarioEventDataService.deleteFromStore(id);
    });
  }

  private addTeamHandlers() {
    this.hubConnection.on('TeamUpdated', (team: Team) => {
      this.teamDataService.updateStore(team);
    });

    this.hubConnection.on('TeamCreated', (team: Team) => {
      this.teamDataService.updateStore(team);
    });

    this.hubConnection.on('TeamDeleted', (id: string) => {
      this.teamDataService.deleteFromStore(id);
    });
  }

  private addTeamUserHandlers() {
    this.hubConnection.on('TeamUserUpdated', (teamUser: TeamUser) => {
      this.teamUserDataService.updateStore(teamUser);
    });

    this.hubConnection.on('TeamUserCreated', (teamUser: TeamUser) => {
      this.teamUserDataService.updateStore(teamUser);
    });

    this.hubConnection.on('TeamUserDeleted', (teamUser: TeamUser) => {
      this.teamUserDataService.deleteFromStore(teamUser.id);
    });
  }

  private addUserHandlers() {
    this.hubConnection.on('UserUpdated', (user: User) => {
      this.userDataService.updateStore(user);
    });

    this.hubConnection.on('UserCreated', (user: User) => {
      this.userDataService.updateStore(user);
    });

    this.hubConnection.on('UserDeleted', (id: string) => {
      this.userDataService.deleteFromStore(id);
    });
  }

  private addUserMselRoleHandlers() {
    this.hubConnection.on(
      'UserMselRoleCreated',
      (userMselRole: UserMselRole) => {
        this.userMselRoleDataService.updateStore(userMselRole);
      },
    );

    this.hubConnection.on(
      'UserMselRoleUpdated',
      (userMselRole: UserMselRole) => {
        this.userMselRoleDataService.updateStore(userMselRole);
      },
    );

    this.hubConnection.on('UserMselRoleDeleted', (id: string) => {
      this.userMselRoleDataService.deleteFromStore(id);
    });
  }

  private addPresenceHandlers() {
    this.hubConnection.on('PresenceChanged', (state: PresenceState) => {
      this.presenceStore.apply(state, this.mselId, this.myUserId);
    });
  }

  ngOnDestroy() {
    this.unsubscribe$.next(null);
    this.unsubscribe$.complete();
  }
}

class RetryPolicy {
  constructor(
    private maxSeconds: number,
    private minJitterSeconds: number,
    private maxJitterSeconds: number,
  ) {}

  nextRetryDelayInMilliseconds(
    retryContext: signalR.RetryContext,
  ): number | null {
    let nextRetrySeconds = Math.pow(2, retryContext.previousRetryCount + 1);

    if (retryContext.elapsedMilliseconds / 1000 > this.maxSeconds) {
      location.reload();
    }

    nextRetrySeconds +=
      Math.floor(
        Math.random() * (this.maxJitterSeconds - this.minJitterSeconds + 1),
      ) + this.minJitterSeconds; // Add Jitter

    return nextRetrySeconds * 1000;
  }
}
