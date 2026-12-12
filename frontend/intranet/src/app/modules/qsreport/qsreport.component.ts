import { NgFor } from '@angular/common';
import { ChangeDetectorRef, Component, inject, QueryList, Signal, signal, ViewChild, ViewChildren, WritableSignal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormArray, FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { Subject } from 'rxjs';
import { NullUserInfo, UserInfo } from '../../../../../../api_common/api_ldapquery';
import { ApiInterfacePutPrescriptionRowsIn, Farmer, PrescriptionRow } from '../../../../../../api_common/api_qs';
import { ApiInterfaceEmptyOut } from '../../../../../../api_common/backend_call';
import { UserPermission } from '../../../../../../api_common/permission_types';
import { BlockingoverlayComponent, OverlayButtonDesign } from '../../blockingoverlay/blockingoverlay.component';
import { DatepickerComponent } from '../../datepicker/datepicker.component';
import { Hint, HintComponent, NO_HINT } from '../../hint-ok/hint.component';
import { LoadingoverlayService } from '../../loadingoverlay/loadingoverlay.service';
import { ModuleComponent } from '../../module/module/module.component';
import { HINT_OK_COL, HINT_OK_TXT, HINT_WARN_COL, HINT_WARN_TXT, IStringify, SearchDropdownComponent } from '../../search-dropdown/search-dropdown.component';
import { OfflineEntry } from '../../shared-service/offline-sync/offline-entry';
import { OfflineModuleStore } from '../../shared-service/offline-sync/offline-module-store';
import { OfflineStoreService } from '../../shared-service/offline-sync/offline-store.service';
import { SessionType } from '../../shared-service/session/session-provider.service';
import { ApplyEntryEvent, CommitSynchronizeEntryEvent, SyncOnlineControllerComponent } from '../../sync-online-controller/sync-online-controller.component';
import { ErrorlistService } from '../../timed-popups/popuplist/errorlist.service';
import { CategorizedList } from '../../utilities/categorized-list';
import { LdapQueryBackendFetch, LdapqueryBackendService } from '../ldapquery/ldapquery-backend.service';
import { PrescriptionRowComponent } from "./prescription-row/prescription-row.component";
import { QsBackendFetch, QsreportBackendService } from './qsreport-backend.service';
import { Drug } from '../../../../../../api_common/generic_types/drug';
import { EntitiesBackendFetch, EntitiesBackendService } from '../entities/entities-backend.service';

export const DRUG_CATEGORY_OK = "moveta";
export const DRUG_CATEGORY_WARN = "hit";

export const HINT_OK_drug: Hint = {text: HINT_OK_TXT, color: HINT_OK_COL, tooltip: 'Bevorzugtes Medikament aus Pegasus', textColor: 'var(--background)', clickable: false};
export const HINT_WARN_drug: Hint = {text: HINT_WARN_TXT, color: HINT_WARN_COL, tooltip: '(HIT) Medikament mit ' + HINT_OK_TXT + " bevorzugen!", textColor: 'var(--background)', clickable: false};

export const HINT_OK_usageGroup: Hint = {text: HINT_OK_TXT, color: HINT_OK_COL, tooltip: 'Muss gemeldet werden!', textColor: 'var(--background)', clickable: false};
export const HINT_WARN_usageGroup: Hint = {text: HINT_WARN_TXT, color: HINT_WARN_COL, tooltip: 'Meldung nicht verpflichtend', textColor: 'var(--background)', clickable: false};

@Component({
	selector: 'app-qsreport',
	imports: [DatepickerComponent, BlockingoverlayComponent, ReactiveFormsModule, SyncOnlineControllerComponent, HintComponent, NgFor, PrescriptionRowComponent, SearchDropdownComponent],
	templateUrl: './qsreport.component.html',
	styleUrl: './qsreport.component.scss'
})
export class QsreportComponent extends ModuleComponent {

	@ViewChildren(PrescriptionRowComponent) prescriptionRowsDOM!: QueryList<PrescriptionRowComponent>;

	HINT_OK_drug_local = HINT_OK_drug
	HINT_WARN_drug_local = HINT_WARN_drug

	selectedFarmer: Signal<Farmer | undefined | null>;
	farmerSerializer: IStringify<Farmer> = { display: (farmer) => ({ text: farmer.name.replaceAll("  ", " ") + (farmer.additionalInfoHydrated != "" ? " - " + farmer.additionalInfoHydrated : ""), hint: NO_HINT }) };

	pageInitFinished: Subject<void> = new Subject<void>();

	static API_URL_POST_REPORT = "/module/qs/report"

	offlineModuleStore: OfflineModuleStore;
	currentSyncEntry: OfflineEntry | undefined = undefined;

	loadUiFinishedCallback: Function = ()=>{};
	loadUiFinished = new Promise((res, _) => this.loadUiFinishedCallback = res);

	@ViewChild('syncController') syncController?: SyncOnlineControllerComponent;

	drugErrorOverlayShown: WritableSignal<boolean> = signal(false);
	drugErrorOverlayDrugName: string = "<unset>";
	drugErrorOverlayQuitRemembered: boolean = false;
	
	readonly OverlayButtonDesign: typeof OverlayButtonDesign = OverlayButtonDesign;
	drugErrorOverlayButtons = [{
		text: "OK",
		id: 1,
		design: OverlayButtonDesign.PRIMARY_COLORED
	}];
	public blockingOverlayButtons = signal([{
		text: "Verstanden und nicht mehr anzeigen",
		id: 1,
		design: OverlayButtonDesign.PRIMARY_COLORED
	}]);

	reportableDrugList: WritableSignal<CategorizedList<Drug>> = signal(new CategorizedList<Drug>());
	farmers: WritableSignal<Farmer[]> = signal([]);

	vets: WritableSignal<UserInfo[]> = signal([]);
	vetsSerializer: IStringify<UserInfo> = { display: (user) => ({ text: user.firstName + " " + user.givenName, hint: NO_HINT }) };

	offlineNullVet: UserInfo;

	afterViewInit(): void {
		this.loadUiFinishedCallback();
	}

	async loadApiData() {

		Promise.allSettled([this.getBackendService().fetchBackendData(), this.ldapBackendService.fetchBackendData(), this.entitiesBackendService.fetchBackendData(), this.loadUiFinished]).then((proms) => {
			let backendQsFetchProm = proms[0] as PromiseSettledResult<QsBackendFetch>;
			let backendLdapFetchProm = proms[1] as PromiseSettledResult<LdapQueryBackendFetch>;
			let backendEntitiesFetchProm = proms[2] as PromiseSettledResult<EntitiesBackendFetch>;

			if (backendQsFetchProm.status == 'fulfilled') {
				this.farmers.set(backendQsFetchProm.value.farmers);
				console.log("Loaded " + this.farmers().length + " farmers!");
			}

			if (backendEntitiesFetchProm.status == 'fulfilled') {
				let categorizedList: CategorizedList<Drug> = new CategorizedList<Drug>();
				categorizedList.add(backendEntitiesFetchProm.value.drugs, DRUG_CATEGORY_OK);
				categorizedList.add(backendEntitiesFetchProm.value.drugsExternal, DRUG_CATEGORY_WARN);
				this.reportableDrugList.set(categorizedList);
				console.log("Loaded " + this.reportableDrugList().length + " drugs!");
			}

			if (backendLdapFetchProm.status == 'fulfilled') {
				this.vets.set(backendLdapFetchProm.value.userlist.filter(
					user => user.permissions.userHasPermission(UserPermission.QS_REPORT)
				));

				if (this.getSessionService().getSessionType() == SessionType.OFFLINE) {
					this.vets().push(this.offlineNullVet);
				}

				console.log("Loaded " + this.vets().length + " vets!");
			}

			setTimeout(() => {
				this.qsFormGroup.controls.vetName.setValue(this.determineVetName());
				this.pageInitFinished.next();
			}, 1);
		});
	}

	findVetByQsName(qsName: string): UserInfo | null {
		return this.vets().find(v => v.vetproofVeterinaryName == qsName) || null;
	}

	determineVetName() {
		if (this.getSessionService().getSessionType() == SessionType.OFFLINE) {
			return this.offlineNullVet;
		} else {
			return this.findVetByQsName(this.getSessionService().store.qsVeterinaryName ?? "") || null;
		}
	}

	buildPatternThisAndPreviousYear() {
		let thisYear = new Date().getFullYear();
		let lastYear = thisYear - 1;
		return '^[0-3][0-9]\.[0-1][0-9]\.((' + thisYear + ')|(' + lastYear + '))$';
	}

	private formBuilder = inject(FormBuilder);
	qsFormGroup = this.formBuilder.group({
		vetName: new FormControl<UserInfo | null>(null, Validators.required),
		deliveryDate: ['', [Validators.required, Validators.pattern(this.buildPatternThisAndPreviousYear())]],
		locationNumber: new FormControl<Farmer|null>(null),
		prescriptionRows: this.formBuilder.array([new FormControl<PrescriptionRow>({} as PrescriptionRow, Validators.required)])
	});

	get prescriptionRows() {
		return this.qsFormGroup.get('prescriptionRows') as FormArray;
	}

	constructor(
		private errorlistService: ErrorlistService,
		private offlineStore: OfflineStoreService,
		private changeDetectorRef: ChangeDetectorRef,
		private loadingService: LoadingoverlayService,
		private ldapBackendService: LdapqueryBackendService,
		private entitiesBackendService: EntitiesBackendService
	) {
		super(QsreportBackendService);

		this.loadApiData();
		this.offlineModuleStore = this.offlineStore.getStore("qs")!;
		this.offlineModuleStore.recall();
		this.selectedFarmer = toSignal(this.qsFormGroup.controls["locationNumber"].valueChanges);
		
		this.offlineNullVet = NullUserInfo();
		this.offlineNullVet.firstName = "Automatisch bei nächster Online-Anmeldung";
		this.offlineNullVet.givenName = "";
	}

	toDateString(date: Date) {
		return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, '0') + "-" + String(date.getDate()).padStart(2, '0');
	}

	fromDateString(date: string) {
		return new Date(
			parseInt(date.split("-")[0]),
			parseInt(date.split("-")[1]) - 1,
			parseInt(date.split("-")[2])
		);
	}

	addPrescriptionRow(i: number) {
		this.prescriptionRows.insert(i+1, this.formBuilder.control({}, Validators.required));
	}

	removePrescriptionRow(i: number) {
		if(this.prescriptionRows.length > 1) {
			this.prescriptionRows.removeAt(i);
		}
	}

	resetForm(fullClear: boolean) {
		if (fullClear) {
			this.qsFormGroup.controls.deliveryDate.setValue(DatepickerComponent.serializeDateGerman(new Date()));
			this.qsFormGroup.controls.vetName.setValue(this.determineVetName());
		}
		this.prescriptionRowsDOM.forEach(e => {
			e.resetForm(fullClear);
		});
		while(this.prescriptionRows.length > 1) {
			this.removePrescriptionRow(this.prescriptionRows.length - 1);
		}
	}

	async deserializeObjectToForm(object: ApiInterfacePutPrescriptionRowsIn) {
		// Vet name is just a placeholder in the stored object. We need to ensure, noone can just store QS entries for another vet. Therefore we set it here to the current sessions vet name!
		this.qsFormGroup.controls["vetName"].setValue(object.drugReport.veterinary != "" ? this.findVetByQsName(object.drugReport.veterinary) : this.determineVetName());
		this.qsFormGroup.controls["deliveryDate"].setValue(DatepickerComponent.serializeDateGerman(this.fromDateString(object.drugReport.deliveryDate)));
		this.qsFormGroup.controls["locationNumber"].setValue(this.farmers().find(f => f.locationNumber == object.drugReport.locationNumber)!);

		while(this.prescriptionRows.length > object.drugReport.prescriptionRows.length) {
			this.removePrescriptionRow(this.prescriptionRows.length - 1);
		}
		while(this.prescriptionRows.length < object.drugReport.prescriptionRows.length) {
			this.addPrescriptionRow(this.prescriptionRows.length - 1);
		}

		this.changeDetectorRef.detectChanges(); // Force ViewChildren list prescriptionRowsDOM to be updated

		let i = 0;
		for(let prescRow of object.drugReport.prescriptionRows) {
			let el = this.prescriptionRowsDOM.get(i);
			if (el == undefined) {
				console.error("Error fix this!");
			} else {
				await el.deserializeObjectToForm(prescRow);
			}
			i++;
		}
	}

	applyOfflineEntry(offlineEntry: ApplyEntryEvent) {
		if (offlineEntry) {
			offlineEntry.applyFinished = new Promise(async (res, _) => {
				await this.deserializeObjectToForm(offlineEntry.entry.item);
				this.currentSyncEntry = offlineEntry.entry;
				res();
			});
		}
	}

	unloadOfflineEntry() {
		this.resetForm(true);
		this.currentSyncEntry = undefined;
	}

	serializeFormToObject(): ApiInterfacePutPrescriptionRowsIn {
		let userShort = this.getSessionService().store.lazyloadUserInfo?.accName.toUpperCase().substring(0, 3) || "<unknown>";
		let documentNumber = userShort + parseInt(String(new Date().getTime()));

		let vet = this.qsFormGroup.controls["vetName"].value;

		return {
			cacheTillOnline: true,
			drugReport: {
				veterinary: (vet != null) ? vet.vetproofVeterinaryName : "",
				deliveryDate: this.toDateString(DatepickerComponent.parseDateGerman(this.qsFormGroup.controls["deliveryDate"].value!)!),
				documentNumber: documentNumber,
				locationNumber: this.selectedFarmer()!.locationNumber,
				prescriptionRows: this.prescriptionRows.value
			}
		};
	}

	submitForm(): Promise<void> {
		return new Promise<void>((resFin, rejFin) => {
			let res = (() => {this.loadingService.hideLoadingOverlay(); resFin()});
			let rej = (() => {this.loadingService.hideLoadingOverlay(); rejFin()});

			this.qsFormGroup.updateValueAndValidity(); // Ensure the valid attribute is up-to-date.
			if (this.qsFormGroup.valid) {
				this.loadingService.showLoadingOverlay();

				let putRequest = this.serializeFormToObject();
				if (this.getSessionService().getSessionType() == SessionType.ONLINE) {
					this.getBackendService().authorizedBackendCall<ApiInterfacePutPrescriptionRowsIn, ApiInterfaceEmptyOut>(QsreportComponent.API_URL_POST_REPORT, putRequest
					).then(dat => {
						this.errorlistService.showErrorMessage("Abgabebeleg erfolgreich übermittelt!");
						if (this.syncController?.isSyncMode() && this.currentSyncEntry) {
							this.resetForm(true);
							this.syncController.deleteEntry(this.currentSyncEntry);
						} else {
							this.resetForm(false);
						}
						res();
					}).catch(_ => {
						rej();
					});
				}
				else if (this.getSessionService().getSessionType() == SessionType.OFFLINE) {
					let offlineEntry = new OfflineEntry(putRequest);
					this.offlineModuleStore.appendEntry(offlineEntry);
					this.errorlistService.showErrorMessage("Element als Offline-Synchronisierungseintrag gespeichert!");
					this.resetForm(false);
					res();
				}
			} else {
				this.errorlistService.showErrorMessage("Formular ist nicht vollständig gültig ausgefüllt!");
				console.log(this.qsFormGroup.value);
				rej();
			}
		});
	}

	commitSynchronizeEntry(entry: CommitSynchronizeEntryEvent) {
		if (this.currentSyncEntry != entry.entry) {
			this.errorlistService.showErrorMessage("Error in apply-commit-unload sequence! Commit entry does not match apply entry.");
		} else {
			entry.synchronizationSuccess = this.submitForm();
		}
	}

	showDrugErrorOverlay(drug: Drug|undefined) {
		if (drug && !this.drugErrorOverlayQuitRemembered) {
			this.drugErrorOverlayDrugName = drug.name;
			this.drugErrorOverlayShown.set(true);
			this.drugErrorOverlayQuitRemembered = true;
		} else {
			this.drugErrorOverlayShown.set(false);
		}
	}
}
