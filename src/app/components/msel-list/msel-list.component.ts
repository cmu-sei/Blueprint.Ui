// Copyright 2022 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.
import {
  ChangeDetectorRef,
  Component,
  OnDestroy,
  ViewChild,
  ElementRef,
  OnInit,
  inject,
  input,
  viewChild,
} from '@angular/core';
import {
  UntypedFormControl,
  FormsModule,
  ReactiveFormsModule,
} from '@angular/forms';
import {
  MatSort,
  MatSortable,
  Sort,
  MatSortHeader,
} from '@angular/material/sort';
import { MatPaginator } from '@angular/material/paginator';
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
import { Router, RouterLink } from '@angular/router';
import { Subject, Observable } from 'rxjs';
import { take, takeUntil } from 'rxjs/operators';
import { ComnSettingsService } from '@cmusei/crucible-common';
import { UserDataService } from 'src/app/data/user/user-data.service';
import { UserQuery, CurrentUserQuery } from 'src/app/data/user/user.query';
import { SignalRService } from 'src/app/services/signalr.service';
import { MselDataService, MselPlus } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import { CrucibleDialogService } from '@cmusei/crucible-common';
import { MatDialog } from '@angular/material/dialog';
import {
  MselImportDialogComponent,
  MselImportDialogData,
} from 'src/app/components/msel-import-dialog/msel-import-dialog.component';
import { MselDraftDialogComponent } from 'src/app/components/msel-draft-dialog/msel-draft-dialog.component';
import { UIDataService } from 'src/app/data/ui/ui-data.service';
import { User, SystemPermission } from 'src/app/generated/blueprint.api';
import { MselItemStatus } from 'src/app/generated/blueprint.api';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatSelect } from '@angular/material/select';
import { MatOption } from '@angular/material/autocomplete';
import { MatFormField, MatInput, MatSuffix } from '@angular/material/input';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatCard } from '@angular/material/card';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { DatePipe } from '@angular/common';
import { OverflowTooltipDirective } from '../shared/overflow-tooltip/overflow-tooltip.directive';
import { reloadOnReconnect } from 'src/app/services/hub-reconnect.service';

@Component({
  selector: 'app-msel-list',
  templateUrl: './msel-list.component.html',
  styleUrls: ['./msel-list.component.scss'],
  imports: [
    MatIconButton,
    MatIcon,
    MatSelect,
    FormsModule,
    MatOption,
    MatFormField,
    MatInput,
    ReactiveFormsModule,
    MatSuffix,
    MatTable,
    MatSort,
    MatColumnDef,
    MatHeaderCellDef,
    MatHeaderCell,
    MatMenuTrigger,
    MatMenu,
    MatMenuItem,
    MatCellDef,
    MatCell,
    MatSortHeader,
    RouterLink,
    MatCheckbox,
    MatHeaderRowDef,
    MatHeaderRow,
    MatRowDef,
    MatRow,
    MatPaginator,
    MatCard,
    MatProgressSpinner,
    DatePipe,
    OverflowTooltipDirective,
  ],
})
export class MselListComponent implements OnDestroy, OnInit {
  dialogService = inject(CrucibleDialogService);
  private router = inject(Router);
  private userDataService = inject(UserDataService);
  private userQuery = inject(UserQuery);
  private currentUserQuery = inject(CurrentUserQuery);
  private settingsService = inject(ComnSettingsService);
  private mselDataService = inject(MselDataService);
  private mselQuery = inject(MselQuery);
  private signalRService = inject(SignalRService);
  private uiDataService = inject(UIDataService);
  private permissionDataService = inject(PermissionDataService);

  // AI is a permission of its own, on top of editing
  canUseAi(): boolean {
    return this.permissionDataService.canUseAi();
  }
  private changeDetectorRef = inject(ChangeDetectorRef);
  private dialog = inject(MatDialog);

  readonly loggedInUserId = input<string>(undefined);
  readonly canAccessAdminSection = input<boolean>(undefined);
  readonly jsonInput = viewChild<ElementRef<HTMLInputElement>>('jsonInput');
  readonly xlsxInput = viewChild<ElementRef<HTMLInputElement>>('xlsxInput');
  readonly sort = viewChild(MatSort);
  @ViewChild(MatPaginator) set paginator(paginator: MatPaginator) {
    if (paginator && this.mselDataSource) {
      this.mselDataSource.paginator = paginator;
    }
  }
  mselList: MselPlus[] = [];
  isReady = false;
  uploadProgress = 0;
  uploadMselId = '';
  fileType = '';
  filteredMselList: MselPlus[] = [];
  filterControl = new UntypedFormControl();
  filterString = '';
  sortedMselList: MselPlus[] = [];
  defaultTab = 'Info';
  isLoading = true;
  areButtonsDisabled = false;
  mselDataSource: MatTableDataSource<MselPlus>;
  displayedColumns: string[] = [
    'action',
    'name',
    'description',
    'isTemplate',
    'status',
    'dateCreated',
    'dateModified',
  ];
  imageFilePath = '';
  userList: User[] = [];
  currentUserName = '';
  selectedMselType = 'all';
  selectedMselStatus = 'all';
  itemStatus = [
    MselItemStatus.Pending,
    MselItemStatus.Entered,
    MselItemStatus.Approved,
    MselItemStatus.Complete,
    MselItemStatus.Deployed,
    MselItemStatus.Archived,
  ];
  allMselsAreLoaded = false;
  private unsubscribe$ = new Subject();

  constructor() {
    // Initial datasource
    this.mselDataSource = new MatTableDataSource<MselPlus>(
      new Array<MselPlus>(),
    );
    // a new hub connection missed what was broadcast while the old one was down
    reloadOnReconnect(() => {
      if (this.allMselsAreLoaded) {
        this.mselDataService.load();
      } else {
        this.mselDataService.loadMine();
      }
      this.userDataService.load().pipe(take(1)).subscribe();
    });
  }

  ngOnInit() {
    // Load permissions, then load MSELs based on access level
    this.permissionDataService
      .load()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe(() => {
        if (
          this.permissionDataService.hasPermission(SystemPermission.ViewMsels)
        ) {
          this.mselDataService.load();
          this.allMselsAreLoaded = true;
        } else {
          this.mselDataService.loadMine();
        }
        this.changeDetectorRef.markForCheck();
      });
    // subscribe to users
    this.userQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((users) => {
        this.userList = users;
      });
    // load the users
    this.userDataService.load().pipe(take(1)).subscribe();
    // Subscribe to current user
    this.currentUserQuery
      .select()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((cu) => {
        this.currentUserName = cu.name;
      });
    // newest first, so a MSEL just created or drafted is at the top
    this.sort().sort({ id: 'dateCreated', start: 'desc' } as MatSortable);
    this.mselDataSource.sort = this.sort();
    // subscribe to MSELs loading
    this.mselQuery
      .selectLoading()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((isLoading) => {
        this.isReady = !isLoading;
        this.areButtonsDisabled = isLoading;
      });
    // subscribe to MSELs loading progress
    this.mselDataService.uploadProgress
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((uploadProgress) => {
        this.uploadProgress = uploadProgress;
      });
    // subscribe to MSELs
    (this.mselQuery.selectAll() as Observable<MselPlus[]>)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((msels) => {
        const mselPlusList: MselPlus[] = [];
        msels.forEach((msel) => {
          const mselPlus = new MselPlus();
          Object.assign(mselPlus, msel);
          mselPlusList.push(mselPlus);
        });
        this.mselList = mselPlusList;
        this.filterMsels();
        this.isLoading = false;
        this.areButtonsDisabled = false;
      });
    // subscribe to filter control changes
    this.filterControl.valueChanges
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((term) => {
        this.filterString = term;
        this.filterMsels();
      });
    // set image
    this.imageFilePath = this.settingsService.settings.AppTopBarImage.replace(
      'white',
      'blue',
    );
    // remove case sensitivity from mat-table sort, and sort dates as times
    this.mselDataSource.sortingDataAccessor = (
      data: any,
      sortHeaderId: string,
    ): string | number => {
      if (sortHeaderId === 'dateCreated' || sortHeaderId === 'dateModified') {
        const time = new Date(data[sortHeaderId]).getTime();
        return isNaN(time) ? 0 : time;
      }
      if (typeof data[sortHeaderId] === 'string') {
        return data[sortHeaderId].toLocaleLowerCase();
      }
      return data[sortHeaderId];
    };
  }

  openMsel(mselId) {
    // join signalR for this MSEL
    this.signalRService.selectMsel(mselId);
    this.uiDataService.setMselTab(this.defaultTab);
  }

  uploadFile(fileType: string, mselId: string) {
    this.areButtonsDisabled = true;
    this.uploadMselId = mselId ? mselId : '';
    this.fileType = fileType;
  }

  /**
   * Selects the file(s) to be uploaded. Called when file selection is changed
   */
  selectFile(e) {
    const file = e.target.files[0];
    if (!file) {
      this.areButtonsDisabled = false;
      return;
    }
    this.uploadProgress = 0;
    this.isReady = false;
    if (this.fileType === 'xlsx') {
      this.mselDataService.uploadXlsx(this.uploadMselId, file, 'events', true);
    } else {
      this.isReady = true;
      this.importJson(file);
    }
    this.jsonInput().nativeElement.value = null;
    this.xlsxInput().nativeElement.value = null;
  }

  importJson(file: File) {
    this.openImportDialog({ file });
  }

  // the dialog creates the MSEL from the reviewed design; its page shows the rest being written into it
  draftWithAi() {
    this.dialog
      .open(MselDraftDialogComponent, {
        data: { templates: this.mselList.filter((m) => m.isTemplate) },
        width: '1000px',
        maxWidth: '92vw',
      })
      .afterClosed()
      .pipe(take(1))
      .subscribe((mselId: string) => {
        if (mselId) {
          this.openMsel(mselId);
          void this.router.navigate(['/build'], {
            queryParams: { msel: mselId },
          });
        }
      });
  }

  private openImportDialog(data: MselImportDialogData) {
    this.dialog
      .open(MselImportDialogComponent, {
        data,
        width: '600px',
        maxWidth: '90vw',
      })
      .afterClosed()
      .pipe(take(1))
      .subscribe((mselId) => {
        this.areButtonsDisabled = false;
        if (mselId) {
          this.openMsel(mselId);
          this.router.navigate(['/build'], { queryParams: { msel: mselId } });
        }
      });
  }

  /**
   * Trigger a download for a file. This will open the file in the broswer if it is an image or pdf
   *
   * @param mselId: The GUID of the file to download
   * @param name: The name to use when triggering the download
   */
  downloadXlsxFile(msel: MselPlus) {
    this.isReady = false;
    this.mselDataService.downloadXlsx(msel.id).subscribe(
      (data) => {
        const url = window.URL.createObjectURL(data);
        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.download = msel.name.endsWith('.xlsx')
          ? msel.name
          : msel.name + '.xlsx';
        link.click();
        this.isReady = true;
      },
      (err) => {
        this.isReady = true;
        window.alert('Error downloading file');
      },
      () => {
        this.isReady = true;
      },
    );
  }

  /**
   * Trigger a download for a file. This will open the file in the broswer if it is an image or pdf
   *
   * @param mselId: The GUID of the file to download
   * @param name: The name to use when triggering the download
   */
  downloadJsonFile(msel: MselPlus) {
    this.isReady = false;
    this.mselDataService.downloadJson(msel.id).subscribe(
      (data) => {
        const url = window.URL.createObjectURL(data);
        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.download = msel.name + '-msel.json';
        link.click();
        this.isReady = true;
      },
      (err) => {
        this.isReady = true;
        window.alert('Error downloading file');
      },
      () => {
        this.isReady = true;
      },
    );
  }

  addMsel() {
    this.areButtonsDisabled = true;
    this.mselDataService
      .add({
        name: 'New MSEL',
        description: 'Created from Default Settings by ' + this.currentUserName,
        status: 'Pending',
        dataFields: this.settingsService.settings.DefaultDataFields,
      })
      .pipe(take(1))
      .subscribe((msel) => {
        this.areButtonsDisabled = false;
        // Open the newly created MSEL in the edit page
        this.openMsel(msel.id);
        this.router.navigate(['/build'], {
          queryParams: { msel: msel.id },
        });
      });
  }

  copyMsel(mselId: string): void {
    const msel = this.mselList.find((m) => m.id === mselId);
    if (!msel) return;

    this.dialogService
      .confirm({
        title: 'Copy MSEL',
        message: 'Are you sure that you want to copy ' + msel.name + '?',
      })
      .afterClosed()
      .subscribe((result) => {
        if (result) {
          this.mselDataService.copy(msel.id);
        }
      });
  }

  delete(msel: MselPlus): void {
    this.dialogService
      .confirm({
        title: 'Delete MSEL',
        message: 'Are you sure that you want to delete ' + msel.name + '?',
        confirmText: 'Delete',
        cancelText: 'Cancel',
      })
      .afterClosed()
      .subscribe((result) => {
        if (result) {
          this.mselDataService.delete(msel.id);
        }
      });
  }

  filterMsels() {
    let filteredMselList = this.mselList;
    switch (this.selectedMselType) {
      case 'is':
        filteredMselList = filteredMselList.filter((m) => m.isTemplate);
        break;
      case 'is not':
        filteredMselList = filteredMselList.filter((m) => !m.isTemplate);
        break;
      default:
        filteredMselList = filteredMselList;
        break;
    }
    switch (this.selectedMselStatus) {
      case 'Pending':
        filteredMselList = filteredMselList.filter(
          (m) => m.status.toString() === 'Pending',
        );
        break;
      case 'Entered':
        filteredMselList = filteredMselList.filter(
          (m) => m.status.toString() === 'Entered',
        );
        break;
      case 'Approved':
        filteredMselList = filteredMselList.filter(
          (m) => m.status.toString() === 'Approved',
        );
        break;
      case 'Deployed':
        filteredMselList = filteredMselList.filter(
          (m) => m.status.toString() === 'Deployed',
        );
        break;
      case 'Completed':
        filteredMselList = filteredMselList.filter(
          (m) => m.status.toString() === 'Completed',
        );
        break;
      default:
        filteredMselList = filteredMselList;
        break;
    }
    this.mselDataSource.data = filteredMselList;
    const filterValue = this.filterString.toLowerCase().trim(); //  Remove whitespace and MatTableDataSource defaults to lowercase matches
    this.mselDataSource.filter = filterValue;
  }

  goToUrl(url): void {
    this.router.navigate([url], {
      queryParamsHandling: 'merge',
    });
  }

  getUserName(userId: string) {
    const user = this.userList.find((u) => u.id === userId);
    return user ? user.name : 'System';
  }

  adminLoadAllMsels() {
    // load the MSELs
    this.mselDataService.load();
    this.allMselsAreLoaded = true;
  }

  adminLoadMyMsels() {
    this.mselDataService.loadMine();
    this.allMselsAreLoaded = false;
  }

  canCreateMsels(): boolean {
    return this.permissionDataService.hasPermission(
      SystemPermission.CreateMsels,
    );
  }

  // whether the MSEL opens on the build page: any role on it (Viewer and up) opens it, read-only
  // unless canEditMsel; editing stays gated there and in the MSEL's own components
  canViewMsel(msel: MselPlus): boolean {
    return (
      this.permissionDataService.hasPermission(SystemPermission.ViewMsels) ||
      msel?.hasRole(this.loggedInUserId(), '').viewer ||
      (msel?.isTemplate &&
        this.permissionDataService.hasPermission(SystemPermission.CreateMsels))
    );
  }

  canEditMsel(msel: MselPlus): boolean {
    return (
      this.permissionDataService.hasPermission(SystemPermission.EditMsels) ||
      msel?.hasRole(this.loggedInUserId(), '').editor
    );
  }

  canManageMsel(msel: MselPlus): boolean {
    return (
      this.permissionDataService.hasPermission(SystemPermission.ManageMsels) ||
      msel?.hasRole(this.loggedInUserId(), '').owner
    );
  }

  getDeleteTooltip(msel: MselPlus): string {
    if (!this.isReady) {
      return 'System is not ready';
    }
    if (!this.canManageMsel(msel)) {
      return 'You do not have permission to delete this MSEL';
    }
    if (msel.status === 'Deployed') {
      return 'Cannot delete deployed MSEL';
    }
    if (msel.isTemplate) {
      return 'Cannot delete template MSELs';
    }
    return 'Delete ' + msel.name;
  }

  isValidDate(date: Date | null | undefined): boolean {
    if (!date) return false;
    const year = new Date(date).getFullYear();
    // Check for null, undefined, or invalid dates like 1969 (Unix epoch default)
    return year > 1970;
  }

  ngOnDestroy() {
    this.unsubscribe$.next(null);
    this.unsubscribe$.complete();
  }
}
