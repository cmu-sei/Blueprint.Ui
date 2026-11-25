/*
 Copyright 2024 Carnegie Mellon University. All Rights Reserved.
 Released under a MIT (SEI)-style license. See LICENSE.md in the
 project root for license information.
*/

import {
  Component,
  Input,
  OnChanges,
  OnDestroy,
  inject,
  input,
  output,
} from '@angular/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import {
  Technique,
  DataField,
  DataFieldType,
  MselCountermeasures,
  MselItemStatus,
} from 'src/app/generated/blueprint.api';
import { EDITOR_CONFIG, VIEW_CONFIG } from 'src/app/utilities/editor-config';
import { ErrorStateMatcher } from '@angular/material/core';
import { dataValueError } from 'src/app/utilities/ip-address';
import { AngularEditorModule } from '@kolkov/angular-editor';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatTooltip } from '@angular/material/tooltip';
import {
  MatFormField,
  MatLabel,
  MatInput,
  MatError,
  MatHint,
  MatSuffix,
} from '@angular/material/input';
import { MatSelect, MatSelectTrigger } from '@angular/material/select';
import { FormsModule } from '@angular/forms';
import { MatOptgroup, MatOption } from '@angular/material/autocomplete';
import {
  NgxMatDatepickerInput,
  NgxMatDatetimepicker,
  NgxMatDatepickerActions,
  NgxMatDatepickerApply,
  NgxMatDatepickerCancel,
} from '@ngxmc/datetime-picker';
import { MatDatepickerToggle } from '@angular/material/datepicker';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatChipSet, MatChip, MatChipRemove } from '@angular/material/chips';
import { MatIcon } from '@angular/material/icon';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { TimezoneAbbrPipe } from '../../utilities/timezone-abbr';
import { IsDateTimeValuePipe } from '../../utilities/date-time-value';
import { MselTechniqueQuery } from 'src/app/data/msel-technique/msel-technique.query';
import { MselTechniqueDataService } from 'src/app/data/msel-technique/msel-technique-data.service';
import { MselCountermeasureDataService } from 'src/app/data/msel-technique/msel-countermeasure-data.service';
import {
  TechniqueFamily,
  techniqueFamily,
} from 'src/app/utilities/technique-family';

@Component({
  selector: 'app-data-value',
  templateUrl: './data-value.component.html',
  styleUrls: ['./data-value.component.scss'],
  imports: [
    AngularEditorModule,
    MatCheckbox,
    MatTooltip,
    MatFormField,
    MatLabel,
    MatHint,
    MatSelect,
    FormsModule,
    MatSelectTrigger,
    MatOptgroup,
    MatOption,
    MatInput,
    MatError,
    NgxMatDatepickerInput,
    MatDatepickerToggle,
    MatSuffix,
    NgxMatDatetimepicker,
    NgxMatDatepickerActions,
    MatButton,
    NgxMatDatepickerApply,
    NgxMatDatepickerCancel,
    MatChipSet,
    MatChip,
    MatChipRemove,
    MatIcon,
    MatIconButton,
    DatePipe,
    TimezoneAbbrPipe,
    NgTemplateOutlet,
    IsDateTimeValuePipe,
  ],
})
export class DataValueComponent implements OnChanges, OnDestroy {
  private mselTechniqueQuery = inject(MselTechniqueQuery);
  private mselTechniqueDataService = inject(MselTechniqueDataService);
  private mselCountermeasureDataService = inject(MselCountermeasureDataService);

  @Input() value: any;
  @Input() dataField: DataField;
  /** The event's Attack Technique values, comma-separated, so a Defensive Technique field can suggest countermeasures first. */
  readonly techniques = input<string>(undefined);
  readonly canEdit = input<boolean>(undefined); // enables editing of values
  readonly canApprove = input<boolean>(undefined); // enables editing of status value
  readonly isOwner = input<boolean>(undefined); // enables editing of assigned unit value
  readonly showValueOnly = input<boolean>(undefined); // displays the value without a matFormField
  readonly organizationOptions = input<any[]>([]);
  readonly teamOptions = input<any[]>([]);
  readonly unitOptions = input<any[]>([]);
  readonly cardOptions = input<any[]>([]);
  readonly moveOptions = input<any[]>([]);
  readonly gallerySourceTypeOptions = input<any[]>([]);
  readonly galleryItemStatusOptions = input<string[]>([]);
  readonly userOptions = input<any[]>([]);
  readonly canAiWrite = input(false); // offers Write with AI on text fields
  readonly valueChange = output<any>();
  readonly aiWrite = output<void>();
  editorConfig = EDITOR_CONFIG;
  viewConfig = VIEW_CONFIG;
  dataType: typeof DataFieldType = DataFieldType;
  itemStatus = [
    MselItemStatus.Pending,
    MselItemStatus.Entered,
    MselItemStatus.Approved,
    MselItemStatus.Complete,
    MselItemStatus.Deployed,
    MselItemStatus.Archived,
  ];
  // the color Gallery shows for each article status
  galleryItemStatusColors: Record<string, string> = {
    Gray: '#b5b5b5',
    Green: 'rgb(163, 235, 163)',
    Yellow: 'rgb(250, 235, 100)',
    Orange: 'rgb(250, 163, 2)',
    Red: '#ff3333',
  };
  // the names Gallery used before its statuses were named for colors; existing MSELs still hold them
  legacyGalleryItemStatuses: Record<string, string> = {
    unused: 'Gray',
    closed: 'Red',
    critical: 'Orange',
    affected: 'Yellow',
    open: 'Green',
  };

  // the data field that sets a Gallery Article's status
  get isGalleryItemStatus(): boolean {
    return this.dataField?.galleryArticleParameter === 'Status';
  }

  // the MSEL's Gallery statuses replace free text and the field's own option list
  get useGalleryItemStatusSelect(): boolean {
    return (
      this.isGalleryItemStatus &&
      this.galleryItemStatusOptions()?.length > 0 &&
      (this.dataField.isChosenFromList ||
        this.dataField.dataType === DataFieldType.String ||
        this.dataField.dataType === DataFieldType.Url)
    );
  }

  // --- Competency chips + search list ---
  competencyFilter = '';

  get selectedCompetencies(): string[] {
    return this.value ? this.value.split(', ').filter((v) => v) : [];
  }

  get filteredCompetencyOptions() {
    const options = this.dataField?.dataOptions || [];
    if (!this.competencyFilter) return options;
    const s = this.competencyFilter.toLowerCase();
    return options.filter(
      (o) =>
        o.optionName?.toLowerCase().includes(s) ||
        o.optionValue?.toLowerCase().includes(s) ||
        o.optionDescription?.toLowerCase().includes(s),
    );
  }

  displayCompetency = (val: string): string => {
    if (!val || !this.dataField?.dataOptions) return val || '';
    const opt = this.dataField.dataOptions.find((o) => o.optionName === val);
    return opt ? opt.optionName : val;
  };

  getCompetencyTooltip = (val: string): string => {
    if (!val || !this.dataField?.dataOptions) return '';
    const opt = this.dataField.dataOptions.find((o) => o.optionName === val);
    return opt?.optionValue || '';
  };

  isCompetencySelected(optionName: string): boolean {
    return this.selectedCompetencies.includes(optionName);
  }

  toggleCompetency(optionName: string) {
    const current = this.selectedCompetencies;
    const idx = current.indexOf(optionName);
    if (idx >= 0) {
      current.splice(idx, 1);
    } else {
      current.push(optionName);
    }
    this.value = current.join(', ');
    this.valueChangeHandler();
  }

  removeCompetency(id: string) {
    const current = this.selectedCompetencies.filter((v) => v !== id);
    this.value = current.join(', ');
    this.valueChangeHandler();
  }

  // --- technique chips + search list, offered from the MSEL's technique pool ---
  techniqueFilter = '';
  techniqueOptions: Technique[] = [];
  /** The pool holds several domains of this field's techniques, so each option names its domain. */
  showsTechniqueDomains = false;
  private techniquesById = new Map<string, Technique>();
  private wholePool: Technique[] = [];
  private mselCountermeasures: MselCountermeasures;
  private unsubscribe$ = new Subject();
  private watchesTechniques = false;

  ngOnChanges() {
    if (this.isTechniqueField) {
      this.watchTechniques();
      this.mselTechniqueDataService.ensureLoaded(this.dataField.mselId);
      this.offerTechniques();
      if (this.suggestsCountermeasures) {
        this.mselCountermeasureDataService.ensureLoaded(this.dataField.mselId);
      }
    }
  }

  /** A Defensive Technique field on an event with attack techniques offers their countermeasures first. */
  get suggestsCountermeasures(): boolean {
    return (
      this.dataField?.dataType === DataFieldType.DefensiveTechnique &&
      this.eventTechniqueIds.length > 0
    );
  }

  private get eventTechniqueIds(): string[] {
    return (this.techniques() || '')
      .split(',')
      .map((v) => v.trim())
      .filter((v) => v);
  }

  /**
   * The pooled defensive techniques mapped against the event's attack techniques, strongest first.
   */
  get suggestedTechniqueOptions(): Technique[] {
    if (!this.suggestsCountermeasures || !this.mselCountermeasures?.techniques)
      return [];
    const wanted = new Set(this.eventTechniqueIds);
    const weights = new Map<string, number>();
    for (const group of this.mselCountermeasures.techniques) {
      if (!wanted.has(group.offensiveExternalId)) continue;
      for (const c of group.countermeasures || []) {
        const id = c.defensiveTechnique?.externalId;
        if (id) weights.set(id, Math.max(weights.get(id) || 0, c.weight || 0));
      }
    }
    return this.techniqueOptions
      .filter((t) => weights.has(t.externalId))
      .sort(
        (a, b) =>
          weights.get(b.externalId) - weights.get(a.externalId) ||
          a.externalId.localeCompare(b.externalId, undefined, {
            numeric: true,
          }),
      );
  }

  get filteredSuggestedTechniqueOptions(): Technique[] {
    return this.filterTechniques(this.suggestedTechniqueOptions);
  }

  /** The rest of the pool, after the suggested ones. */
  get filteredOtherTechniqueOptions(): Technique[] {
    const suggested = new Set(
      this.suggestedTechniqueOptions.map((t) => t.externalId),
    );
    return this.filterTechniques(
      this.techniqueOptions.filter((t) => !suggested.has(t.externalId)),
    );
  }

  /** The list is split into Suggested and the rest only when there is something to suggest. */
  get showsSuggestedGroup(): boolean {
    return this.suggestedTechniqueOptions.length > 0;
  }

  /** An Attack Technique or Defensive Technique field. */
  get isTechniqueField(): boolean {
    return (
      this.dataField?.dataType === DataFieldType.AttackTechnique ||
      this.dataField?.dataType === DataFieldType.DefensiveTechnique
    );
  }

  private get techniqueFamily(): TechniqueFamily {
    return this.dataField?.dataType === DataFieldType.DefensiveTechnique
      ? 'defensive'
      : 'attack';
  }

  /**
   * A cell stores only a technique's id, so an id the pool holds in two domains is offered once.
   */
  /** Follows the pool and its countermeasures, once this is known to be a technique field: most fields are not. */
  private watchTechniques() {
    if (this.watchesTechniques) return;
    this.watchesTechniques = true;
    this.mselTechniqueQuery
      .selectTechniques()
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((techniques) => {
        this.wholePool = techniques;
        this.offerTechniques();
      });
    this.mselCountermeasureDataService.countermeasures$
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((countermeasures) => {
        this.mselCountermeasures = countermeasures;
      });
  }

  private offerTechniques() {
    const techniques = this.wholePool.filter(
      (t) => techniqueFamily(t) === this.techniqueFamily,
    );
    const seen = new Set<string>();
    const options = techniques.filter(
      (t) => !seen.has(t.externalId) && !!seen.add(t.externalId),
    );
    this.techniqueOptions = options;
    this.techniquesById = new Map(options.map((t) => [t.externalId, t]));
    this.showsTechniqueDomains =
      new Set(techniques.map((t) => t.domain)).size > 1;
  }

  ngOnDestroy() {
    this.unsubscribe$.next(null);
    this.unsubscribe$.complete();
  }

  get selectedTechniques(): string[] {
    const value = this.value as string;
    return value
      ? value
          .split(',')
          .map((v) => v.trim())
          .filter((v) => v)
      : [];
  }

  get filteredTechniqueOptions(): Technique[] {
    return this.filterTechniques(this.techniqueOptions);
  }

  private filterTechniques(techniques: Technique[]): Technique[] {
    return techniques.filter((t) => this.matchesTechniqueFilter(t));
  }

  private matchesTechniqueFilter(technique: Technique): boolean {
    if (!this.techniqueFilter) return true;
    const s = this.techniqueFilter.toLowerCase();
    return (
      technique.externalId?.toLowerCase().includes(s) ||
      technique.name?.toLowerCase().includes(s)
    );
  }

  getTechnique(externalId: string): Technique {
    return this.techniquesById.get(externalId);
  }

  getTechniqueTooltip(externalId: string): string {
    const t = this.techniquesById.get(externalId);
    return t ? t.name : "Not in this MSEL's techniques";
  }

  // the select reports only the options it shows: ids the pool no longer offers, or the search hides, are kept
  setTechniques(selected: string[]) {
    const kept = this.selectedTechniques.filter((id) => {
      const technique = this.techniquesById.get(id);
      return !technique || !this.matchesTechniqueFilter(technique);
    });
    this.value = [...kept, ...selected].join(', ');
    this.valueChangeHandler();
  }

  removeTechnique(externalId: string) {
    this.value = this.selectedTechniques
      .filter((v) => v !== externalId)
      .join(', ');
    this.valueChangeHandler();
  }

  // shows the value's error as soon as it applies, rather than waiting for the field to lose focus
  valueErrorMatcher: ErrorStateMatcher = {
    isErrorState: () => !!this.valueError(),
  };

  valueError(): string {
    return dataValueError(this.dataField?.dataType, this.value);
  }

  valueChangeHandler() {
    this.valueChange.emit(this.value);
  }

  getValueArray(): any[] {
    return this.value ? this.value.split(', ') : [];
  }

  setDataValueArray(newValues: string[]) {
    if (newValues.includes('None')) {
      newValues = [];
    }
    this.value = newValues.join(', ');
    this.valueChangeHandler();
  }

  verifyNumber(value: string) {
    // remove non numeric characters, but allow '.' and '-'
    value = value.replace(/[^\d.-]/g, '');
  }

  getCardName(id: string): string {
    const card = this.cardOptions()?.find((m) => m.id === id);
    return card ? card.name : '';
  }

  getMoveTitle(id: string): string {
    const move = this.moveOptions()?.find((m) => m.id === id);
    return move ? move.title : '';
  }

  // a color name or a legacy name, any case, as the color name; anything else unchanged
  getGalleryItemStatus(value: string): string {
    const status = value?.trim() || '';
    const color = Object.keys(this.galleryItemStatusColors).find(
      (c) => c.toLowerCase() === status.toLowerCase(),
    );
    return (
      color || this.legacyGalleryItemStatuses[status.toLowerCase()] || value
    );
  }

  galleryItemStatusChange(status: string) {
    this.value = status;
    this.valueChangeHandler();
  }

  getUserName(id: string): string {
    const user = this.userOptions()?.find((m) => m.id === id);
    return user ? user.name : '';
  }
}
