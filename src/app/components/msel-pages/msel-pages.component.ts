// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the
// project root for license information.

import {
  ChangeDetectorRef,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  inject,
  input,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { MatIconButton } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatInput, MatLabel } from '@angular/material/input';
import { MatTab, MatTabGroup } from '@angular/material/tabs';
import { AngularEditorModule } from '@kolkov/angular-editor';
import { CrucibleDialogService } from '@cmusei/crucible-common';
import { ClipboardModule } from 'ngx-clipboard';
import { Observable, Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { MselPage, SystemPermission } from 'src/app/generated/blueprint.api';
import { MselPlus } from 'src/app/data/msel/msel-data.service';
import { MselQuery } from 'src/app/data/msel/msel.query';
import { MselPageDataService } from 'src/app/data/msel-page/msel-page-data.service';
import { MselPageQuery } from 'src/app/data/msel-page/msel-page.query';
import { PermissionDataService } from 'src/app/data/permission/permission-data.service';
import {
  EDITOR_CONFIG_PARAGRAPH,
  VIEW_CONFIG,
} from 'src/app/utilities/editor-config';
import { MarkingBanner, markingBanner } from 'src/app/utilities/msel-marking';
import { MarkingBannerComponent } from '../marking-banner/marking-banner.component';
import {
  MselPageDraftDialogComponent,
  MselPageDraftDialogData,
} from '../msel-page-draft-dialog/msel-page-draft-dialog.component';

/**
 * The MSEL Pages tab: the MSEL's pages, one tab each, which the planner adds, edits (or writes with AI), deletes and
 * opens on their own. Edits to a page are held until Save Changes, and kept while the planner looks at another page.
 */
@Component({
  selector: 'app-msel-pages',
  templateUrl: './msel-pages.component.html',
  styleUrls: ['./msel-pages.component.scss'],
  imports: [
    AngularEditorModule,
    ClipboardModule,
    FormsModule,
    MarkingBannerComponent,
    MatCheckbox,
    MatFormField,
    MatIcon,
    MatIconButton,
    MatInput,
    MatLabel,
    MatTab,
    MatTabGroup,
  ],
})
export class MselPagesComponent implements OnInit, OnDestroy {
  private mselQuery = inject(MselQuery);
  private mselPageDataService = inject(MselPageDataService);
  private mselPageQuery = inject(MselPageQuery);
  private permissionDataService = inject(PermissionDataService);
  private dialogService = inject(CrucibleDialogService);
  private dialog = inject(MatDialog);
  private changeDetectorRef = inject(ChangeDetectorRef);
  private activatedRoute = inject(ActivatedRoute);

  readonly loggedInUserId = input<string>(undefined);

  msel = new MselPlus();
  mselPages: MselPage[] = [];
  changedMselPage = {} as MselPage;
  // the open page's tab
  currentTabIndex = 0;
  editingPageId = '';
  private newlyAddedPageName = '';
  // the edits of each page the planner has left without saving
  private unsavedPageChanges = new Map<string, MselPage>();
  editorConfig = EDITOR_CONFIG_PARAGRAPH;
  viewConfig = VIEW_CONFIG;
  basePageUrl = document.baseURI + '/mselpage/';
  private unsubscribe$ = new Subject();

  /** The MSEL's marking, drawn above and below its pages. */
  get pageBanner(): MarkingBanner | null {
    return markingBanner(
      this.msel?.articleMarking,
      this.msel?.articleMarkingText,
      this.msel?.name,
    );
  }

  constructor() {
    (this.mselQuery.selectActive() as Observable<MselPlus>)
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((msel) => {
        if (!msel) {
          return;
        }
        const isNewMsel = this.msel.id !== msel.id;
        Object.assign(this.msel, msel);
        if (isNewMsel) {
          this.unsavedPageChanges.clear();
          this.editingPageId = '';
          this.changedMselPage = {} as MselPage;
          this.currentTabIndex = 0;
          this.mselPageDataService.loadByMsel(msel.id);
        }
      });
    this.mselPageQuery
      .selectAll()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((pages) => {
        const previousLength = this.mselPages.length;
        const currentPageId = this.changedMselPage?.id;
        this.mselPages = pages;

        // a page just added opens, for editing
        if (this.newlyAddedPageName && pages.length > previousLength) {
          const newPage = pages.find((p) => p.name === this.newlyAddedPageName);
          if (newPage) {
            const newPageIndex = pages.findIndex((p) => p.id === newPage.id);
            setTimeout(() => {
              this.currentTabIndex = newPageIndex;
              this.changedMselPage = { ...newPage };
              this.editingPageId = newPage.id;
            }, 100);
            this.newlyAddedPageName = '';
          }
        }
        // the open page, as it was saved
        else if (
          currentPageId &&
          this.currentTabIndex < pages.length &&
          !this.newlyAddedPageName
        ) {
          const updatedPage = pages.find((p) => p.id === currentPageId);
          if (updatedPage) {
            this.changedMselPage = { ...updatedPage };
          }
        }
      });
  }

  ngOnInit() {
    this.permissionDataService
      .load()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe();
  }

  canManageMsel(): boolean {
    return (
      this.permissionDataService.hasPermission(SystemPermission.ManageMsels) ||
      this.msel.hasRole(this.loggedInUserId(), '').owner
    );
  }

  // AI is a permission of its own, on top of editing
  canUseAi(): boolean {
    return this.permissionDataService.canUseAi();
  }

  onTabIndexChange(targetIndex: number) {
    if (targetIndex === this.currentTabIndex) {
      return;
    }
    // the page left keeps its edits
    if (this.editingPageId && this.changedMselPage && this.changedMselPage.id) {
      this.unsavedPageChanges.set(this.editingPageId, {
        ...this.changedMselPage,
      });
    }
    this.currentTabIndex = targetIndex;
    const page = this.mselPages[targetIndex];
    if (!page) {
      this.changedMselPage = {} as MselPage;
      this.editingPageId = '';
    } else if (this.unsavedPageChanges.has(page.id)) {
      this.changedMselPage = { ...this.unsavedPageChanges.get(page.id) };
      this.editingPageId = page.id;
    } else {
      this.changedMselPage = { ...page };
      this.editingPageId = '';
    }
  }

  requestPageEdit(id: string) {
    if (this.editingPageId === id) {
      return;
    }
    if (this.editingPageId && this.changedMselPage && this.changedMselPage.id) {
      this.unsavedPageChanges.set(this.editingPageId, {
        ...this.changedMselPage,
      });
    }
    this.editingPageId = id;
    if (this.unsavedPageChanges.has(id)) {
      this.changedMselPage = { ...this.unsavedPageChanges.get(id) };
    } else {
      this.changedMselPage = { ...this.mselPages.find((p) => p.id === id) };
    }
  }

  addNewPage() {
    if (this.editingPageId && this.changedMselPage && this.changedMselPage.id) {
      this.unsavedPageChanges.set(this.editingPageId, {
        ...this.changedMselPage,
      });
    }
    const existingNewPages = this.mselPages.filter((p) =>
      p.name.startsWith('New Page'),
    );
    const pageNumber =
      existingNewPages.length > 0 ? existingNewPages.length + 1 : '';
    const pageName = pageNumber ? `New Page ${pageNumber}` : 'New Page';
    const newPage: MselPage = {
      mselId: this.msel.id,
      name: pageName,
      content: '',
      allCanView: false,
    } as MselPage;
    this.newlyAddedPageName = newPage.name;
    this.mselPageDataService.add(newPage);
  }

  // the page being edited, written with AI from the MSEL; what the planner uses goes into the edit, which they still save
  writePageWithAi() {
    const page = this.changedMselPage;
    this.dialog
      .open<MselPageDraftDialogComponent, MselPageDraftDialogData, string>(
        MselPageDraftDialogComponent,
        {
          // the current page and the proposed one sit side by side
          width: '95vw',
          maxWidth: '1600px',
          data: {
            mselId: this.msel.id,
            pageId: page.id,
            name: page.name,
            content: page.content ?? '',
          },
        },
      )
      .afterClosed()
      .subscribe((html) => {
        if (html) {
          this.changedMselPage.content = html;
          this.changeDetectorRef.markForCheck();
        }
      });
  }

  saveMselPageEdits() {
    this.changedMselPage.mselId = this.msel.id;
    const pageId = this.changedMselPage.id;
    const currentTab = this.currentTabIndex;
    this.mselPageDataService.update(this.changedMselPage);
    if (pageId) {
      this.unsavedPageChanges.delete(pageId);
    }
    this.editingPageId = '';
    // stay on the page, as saved
    setTimeout(() => {
      this.currentTabIndex = currentTab;
      if (currentTab < this.mselPages.length) {
        this.changedMselPage = { ...this.mselPages[currentTab] };
      }
    }, 0);
  }

  cancelMselPageEdits() {
    if (this.editingPageId) {
      this.unsavedPageChanges.delete(this.editingPageId);
      this.editingPageId = '';
    }
    const page = this.mselPages[this.currentTabIndex];
    this.changedMselPage = page ? { ...page } : ({} as MselPage);
  }

  deletePage(page: MselPage): void {
    this.dialogService
      .confirm({
        title: 'Delete Page',
        message: 'Are you sure that you want to delete ' + page.name + '?',
        confirmText: 'Delete',
        cancelText: 'Cancel',
      })
      .afterClosed()
      .subscribe((result) => {
        if (result) {
          this.unsavedPageChanges.delete(page.id);
          if (this.editingPageId === page.id) {
            this.editingPageId = '';
          }
          this.mselPageDataService.delete(page.id);
          this.currentTabIndex = 0;
        }
      });
  }

  openContent(id: string) {
    const themeParam = this.activatedRoute.snapshot.queryParamMap.get('theme');
    const url = themeParam
      ? `${this.basePageUrl}${id}?theme=${themeParam}`
      : `${this.basePageUrl}${id}`;
    window.open(url);
  }

  hasUnsavedPageChanges(): boolean {
    if (!this.editingPageId || !this.changedMselPage) {
      return false;
    }
    const originalPage = this.mselPages.find(
      (p) => p.id === this.editingPageId,
    );
    if (!originalPage) {
      return false;
    }
    return (
      this.changedMselPage.name !== originalPage.name ||
      this.changedMselPage.content !== originalPage.content ||
      this.changedMselPage.allCanView !== originalPage.allCanView
    );
  }

  hasPendingChanges(): boolean {
    return this.hasUnsavedPageChanges();
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent) {
    if (this.hasPendingChanges()) {
      event.preventDefault();
    }
  }

  ngOnDestroy() {
    this.unsavedPageChanges.clear();
    this.unsubscribe$.next(null);
    this.unsubscribe$.complete();
  }
}
