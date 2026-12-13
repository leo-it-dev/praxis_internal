import { afterNextRender, Component, computed, ElementRef, inject, Injector, runInInjectionContext, Signal, signal, ViewChild, WritableSignal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Subject } from 'rxjs';
import { ApiInterfaceDropCardIn, ApiInterfaceDropCardOut, ApiInterfaceMoveCard, ApiInterfaceMoveCardOut, ApiInterfacePatchCardIn, ApiInterfacePatchCardOut } from '../../../../../api_common/api_carddav';
import { ApiInterfaceConflictableGenericOut, ApiInterfacePatchBusinessIn, ApiInterfacePatchBusinessOut, ApiInterfacePatchCustomerIn, ApiInterfacePatchCustomerOut, ApiInterfacePatchDrugIn, ApiInterfacePatchDrugOut, ApiInterfacePatchPatientIn, ApiInterfacePatchPatientOut } from '../../../../../api_common/api_entities';
import { ApiModuleInterfaceF2B } from '../../../../../api_common/backend_call';
import { Business, EMPTY_BUSINESS } from '../../../../../api_common/generic_types/business';
import { CombinedEntity, EntityType } from '../../../../../api_common/generic_types/chunk';
import { Customer, EMPTY_CUSTOMER } from '../../../../../api_common/generic_types/customer';
import { Drug, EMPTY_DRUG } from '../../../../../api_common/generic_types/drug';
import { EMPTY_PATIENT, Patient } from '../../../../../api_common/generic_types/patient';
import { EMPTY_VCARD, Vcard, WebdavSResourceType } from '../../../../../api_common/generic_types/vcard';
import { VCard3 } from '../../../../../api_common/webdav/vcard3';
import { BezierConnectorComponent, BezierCurveDirection } from '../bezier-connector/bezier-connector.component';
import { BlockingoverlayComponent, OverlayButton, OverlayButtonDesign } from '../blockingoverlay/blockingoverlay.component';
import { Hint, NO_HINT } from '../hint-ok/hint.component';
import { ImagePickerComponent } from '../image-picker/image-picker.component';
import { LoadingoverlayService } from '../loadingoverlay/loadingoverlay.service';
import { ModuleComponent } from '../module/module/module.component';
import { EntitiesBackendFetch, EntitiesBackendService } from '../modules/entities/entities-backend.service';
import { IStringify, SearchDropdownComponent } from '../search-dropdown/search-dropdown.component';
import { OfflineEntry } from '../shared-service/offline-sync/offline-entry';
import { OfflineModuleStore } from '../shared-service/offline-sync/offline-module-store';
import { OfflineStoreService } from '../shared-service/offline-sync/offline-store.service';
import { SessionType } from '../shared-service/session/session-provider.service';
import { ApplyEntryEvent, CommitSynchronizeEntryEvent, SyncOnlineControllerComponent } from '../sync-online-controller/sync-online-controller.component';
import { ErrorlistService } from '../timed-popups/popuplist/errorlist.service';
import { EntityBusinessComponent } from './entity-business/entity-business.component';
import { EntityCustomerComponent } from './entity-customer/entity-customer.component';
import { EntityDrugComponent } from './entity-drug/entity-drug.component';
import { EntityVcardComponent } from './entity-vcard/entity-vcard.component';
import { EntityPatientComponent } from './entity-patient/entity-patient.component';

export type TaggedVcard = {
	vcard: Vcard;
	tag: Hint;
}

@Component({
	selector: 'app-entities',
	imports: [ReactiveFormsModule, SearchDropdownComponent, SyncOnlineControllerComponent, EntityCustomerComponent, EntityBusinessComponent, EntityDrugComponent, EntityPatientComponent, EntityVcardComponent, BezierConnectorComponent, BlockingoverlayComponent],
	templateUrl: './entities.component.html',
	styleUrl: './entities.component.scss'
})
export class EntitiesComponent extends ModuleComponent {

	static API_URL_PATCH_CUSTOMER = "/module/entities/patch-customer"
	static API_URL_PATCH_BUSINESS = "/module/entities/patch-business"
	static API_URL_PATCH_PATIENT = "/module/entities/patch-patient"
	static API_URL_PATCH_DRUG = "/module/entities/patch-drug"
	static API_URL_PATCH_VCARD = "/module/carddav/patch-card"
	static API_URL_DROP_VCARD = "/module/carddav/drop-card"
	static API_URL_MOVE_VCARD = "/module/carddav/move-card"

	selectedEntityType = EntityType.CUSTOMER;

	customerList: WritableSignal<Customer[]> = signal([]);
	patientList: WritableSignal<Patient[]> = signal([]);
	businessList: WritableSignal<Business[]> = signal([]);
	drugsList: WritableSignal<Drug[]> = signal([]);
	vcardList: WritableSignal<Vcard[]> = signal([]);

	customerSerializer: IStringify<Customer> = { display: (customer) => ({ text: customer.search + " " + customer.firstName + " " + customer.givenName, hint: NO_HINT }) };
	businessSerializer: IStringify<Business> = {
		display: (business) => {
			const customer = this.customerList().find(c => c.commonId == business.customerMovetaId);
			return { text: (customer ? customer.search + " " + customer?.firstName + " " + customer?.givenName : "[?]") + " " + business.businessType + " " + business.vvvo, hint: NO_HINT }
		}
	};

	patientSerializer: IStringify<Patient> = {
		display: (patient) => {
			const customer = this.customerList().find(c => c.commonId == patient.customerId);
			return { text: (customer ? customer.search + " " + customer?.firstName + " " + customer?.givenName : "[?]") + " " + patient.patientType + " " + patient.search.replaceAll('"', ""), hint: NO_HINT }
		}
	};
	
	drugSerializer: IStringify<Drug> = { display: (drug) => ({ text: drug.name + " - " + drug.forms.map(form => form.package + " " + form.unitSuggestion?.name).join(", "), hint: NO_HINT }) };
	vcardSerializer: IStringify<TaggedVcard> = { display: (vcard) => ({text: vcard.vcard.displayName || (vcard.vcard.vcard?.firstName + " " + vcard.vcard.vcard?.surName).trim(), hint: vcard.tag}) };

	pageInitFinished: Subject<void> = new Subject<void>();
	offlineModuleStore: OfflineModuleStore;
	currentSyncEntry: OfflineEntry | undefined = undefined;

	addressbookList: Signal<Vcard[]> = computed(() => this.vcardList().filter(v => v.entityType.includes(WebdavSResourceType.ADDRESS_BOOK)));
	addressbookSerializer: IStringify<Vcard> = { display: (vcard) => ({ text: vcard.displayName, hint: NO_HINT }) };

	@ViewChild('syncController') syncController?: SyncOnlineControllerComponent;
	@ViewChild('imageSelector') imageSelector?: ElementRef<HTMLInputElement>;

	@ViewChild('bezierCurves') bezierCurveOverlay?: BezierConnectorComponent;
	@ViewChild('fromVcard') mainVcardDOM?: EntityVcardComponent;
	@ViewChild('toCustomer') 
	set compareCustomerDOM(element: EntityCustomerComponent) {
		if (element) {
			let from = this.mainVcardDOM?.getImageDOM();
			let to = element.getImageDOM();
			if (from && to) {
				this.compareComponentsLoadedAddBeziers(from, to);
			}
		}
	}

	@ViewChild('toVcard') 
	set compareVcardDOM(element: EntityVcardComponent) {
		if (element) {
			let from = this.mainVcardDOM?.getImageDOM();
			let to = element.getImageDOM();
			if (from && to) {
				this.compareComponentsLoadedAddBeziers(from, to);
			}
		}
	}

	@ViewChild('conflictContainer') conflictContainer?: ElementRef<HTMLElement>;

	private formBuilder = inject(FormBuilder);

	dropdownFormGroup = this.formBuilder.group({
		businessDropdown: [{ value: EMPTY_BUSINESS, disabled: false }],
		patientDropdown: [{ value: EMPTY_PATIENT, disabled: false }],
		customerDropdown: [{ value: EMPTY_CUSTOMER, disabled: false }],
		drugDropdown: [{ value: EMPTY_DRUG, disabled: false }],
		vcardDropdown: [{ value: EMPTY_VCARD, disabled: false }],

		customerEntity: EMPTY_CUSTOMER,
		patientEntity: EMPTY_PATIENT,
		businessEntity: EMPTY_BUSINESS,
		drugEntity: EMPTY_DRUG,
		vcardEntity: EMPTY_VCARD,

		mergeConflictCustomerServer: EMPTY_CUSTOMER,
		mergeConflictBusinessServer: EMPTY_BUSINESS,
		mergeConflictPatientServer: EMPTY_PATIENT,
		mergeConflictDrugServer: EMPTY_DRUG,
		mergeConflictVcardServer: EMPTY_VCARD,

		filterVcardMustCorrespondToCustomer: [{ value: false, disabled: false }],
		filterVcardSpecificAddressBook: [{ value: EMPTY_VCARD, disabled: false }]
	});

	customerMergeConflict: Signal<Customer | null> = toSignal(this.dropdownFormGroup.controls.mergeConflictCustomerServer.valueChanges, { initialValue: EMPTY_CUSTOMER });
	businessMergeConflict: Signal<Business | null> = toSignal(this.dropdownFormGroup.controls.mergeConflictBusinessServer.valueChanges, { initialValue: EMPTY_BUSINESS });
	patientMergeConflict: Signal<Patient | null> = toSignal(this.dropdownFormGroup.controls.mergeConflictPatientServer.valueChanges, { initialValue: EMPTY_PATIENT });
	drugMergeConflict: Signal<Drug | null> = toSignal(this.dropdownFormGroup.controls.mergeConflictDrugServer.valueChanges, { initialValue: EMPTY_DRUG });
	vcardMergeConflict: Signal<Vcard | null> = toSignal(this.dropdownFormGroup.controls.mergeConflictVcardServer.valueChanges, { initialValue: EMPTY_VCARD });
	customerLoaded: Signal<Customer | null> = toSignal(this.dropdownFormGroup.controls.customerEntity.valueChanges, { initialValue: EMPTY_CUSTOMER });
	patientLoaded: Signal<Patient | null> = toSignal(this.dropdownFormGroup.controls.patientEntity.valueChanges, { initialValue: EMPTY_PATIENT });
	businessLoaded: Signal<Business | null> = toSignal(this.dropdownFormGroup.controls.businessEntity.valueChanges, { initialValue: EMPTY_BUSINESS });
	drugLoaded: Signal<Drug | null> = toSignal(this.dropdownFormGroup.controls.drugEntity.valueChanges, { initialValue: EMPTY_DRUG });
	vcardLoaded: Signal<Vcard | null> = toSignal(this.dropdownFormGroup.controls.vcardEntity.valueChanges, { initialValue: EMPTY_VCARD });

	filterVcardMustCorrespondToCustomer: Signal<boolean | null> = toSignal(this.dropdownFormGroup.controls.filterVcardMustCorrespondToCustomer.valueChanges, { initialValue: false });
	filterVcardMustBelongToAddressBook: Signal<Vcard | null> = toSignal(this.dropdownFormGroup.controls.filterVcardSpecificAddressBook.valueChanges, { initialValue: EMPTY_VCARD });

	isMergeConflictBusinessGUIshown = computed(() => !!this.businessMergeConflict()?.commonId);
	isMergeConflictPatientGUIshown  = computed(() => !!this.patientMergeConflict()?.commonId);
	isMergeConflictDrugGUIshown     = computed(() => !!this.drugMergeConflict()?.commonId);
	isMergeConflictVcardGUIshown    = computed(() => !!this.vcardMergeConflict()?.commonId);
	isMergeConflictCustomerGUIshown = computed(() => !!this.customerMergeConflict()?.commonId);
	
	isEditableBusinessGUIshown = computed(() => !!this.businessLoaded()?.commonId);
	isEditablePatientGUIshown  = computed(() => !!this.patientLoaded()?.commonId);
	isEditableDrugGUIshown     = computed(() => !!this.drugLoaded()?.commonId);
	isEditableCustomerGUIshown = computed(() => !!this.customerLoaded()?.commonId);
	isEditableVcardGUIshown    = computed(() => !!this.vcardLoaded()?.commonId);

	vcardListFiltered: Signal<TaggedVcard[]> = computed(() => {
		let filterCustomers = this.filterVcardMustCorrespondToCustomer();
		let filterAddressbook = this.filterVcardMustBelongToAddressBook();
		return this.vcardList()
			.filter(vcard => vcard.entityType.includes(WebdavSResourceType.RESOURCE))
			.filter(vcard => filterAddressbook?.commonId ? vcard.commonId.startsWith(filterAddressbook.commonId) : true).map(vcard => {
			let customer = this.customerList().find(customer => customer.firstName == vcard.vcard?.firstName + " " + vcard.vcard?.surName);
			if (filterCustomers && !customer) {
				return undefined;
			}

			let hint: Hint;
			if (customer) {
				hint = {
					text: "Kunde",
					color: 'var(--error)',
					tooltip: 'Bearbeiteter Kunde',
					textColor: 'var(--background)',
					clickable: false
				};
			} else {
				hint = {
					text: "Externa",
					color: 'var(--notification)',
					tooltip: 'Kein zugeordneter Kunde im Pegasus',
					textColor: 'var(--background)',
					clickable: false
				}
			}
			return {vcard: vcard, tag: hint};
		}).filter(cust => cust != undefined);
	});

	isVcardCustomerMatchGuiShown = computed(() => this.vcardLoaded() && this.dropdownFormGroup.value.customerEntity);

	overlayButtonSubmitImage: OverlayButton = {
		design: OverlayButtonDesign.PRIMARY_COLORED,
		id: 1,
		text: "Bild übernehmen"
	};

	overlayButtonSubmitMove: OverlayButton = {
		design: OverlayButtonDesign.PRIMARY_COLORED,
		id: 1,
		text: "Kontakt verschieben"
	};

	overlayButtonAbort: OverlayButton = {
		design: OverlayButtonDesign.BASIC_BLANK,
		id: 2,
		text: "Abbrechen"
	};

	submitImageToCustomerOverlayShown: boolean = false;
	submitImageToCustomerOverlayButtons: WritableSignal<OverlayButton[]> = signal([
		this.overlayButtonSubmitImage,
		this.overlayButtonAbort
	]);

	selectCustomers() { this.selectedEntityType = EntityType.CUSTOMER }
	selectBusinesses() { this.selectedEntityType = EntityType.BUSINESS }
	selectPatient() { this.selectedEntityType = EntityType.PATIENT }
	selectDrugs() { this.selectedEntityType = EntityType.DRUG }
	selectVcards() { this.selectedEntityType = EntityType.VCARD }
	isBusinessSelected() { return this.selectedEntityType == EntityType.BUSINESS }
	isPatientsSelected() { return this.selectedEntityType == EntityType.PATIENT }
	isCustomersSelected() { return this.selectedEntityType == EntityType.CUSTOMER }
	isDrugsSelected() { return this.selectedEntityType == EntityType.DRUG }
	isVcardsSelected() { return this.selectedEntityType == EntityType.VCARD }

	customerSelected(customer: Customer | undefined) {
		if (customer != undefined) {
			this.dropdownFormGroup.controls.customerEntity.setValue(customer);
		} else {
			this.dropdownFormGroup.controls.customerEntity.reset();
		}
	}
	businessSelected(business: Business | undefined) {
		if (business != undefined) {
			this.dropdownFormGroup.controls.businessEntity.setValue(business);
		} else {
			this.dropdownFormGroup.controls.businessEntity.reset();
		}
	}
	patientSelected(patient: Patient | undefined) {
		if (patient != undefined) {
			this.dropdownFormGroup.controls.patientEntity.setValue(patient);
		} else {
			this.dropdownFormGroup.controls.patientEntity.reset();
		}
	}
	drugSelected(drug: Drug | undefined) {
		if (drug != undefined) {
			this.dropdownFormGroup.controls.drugEntity.setValue(drug);
		} else {
			this.dropdownFormGroup.controls.drugEntity.reset();
		}
	}
	vcardSelected(data: Vcard | undefined) {
		if (data != undefined) {
			this.dropdownFormGroup.controls.vcardEntity.setValue(data);

			let belongingCustomer = this.customerList().find(customer => customer.firstName == data.vcard?.firstName + " " + data.vcard?.surName);
			if (belongingCustomer) {
				this.dropdownFormGroup.controls.customerEntity.setValue(belongingCustomer);
			} else {
				this.dropdownFormGroup.controls.customerEntity.reset();
			}
		} else {
			this.dropdownFormGroup.controls.vcardEntity.reset();
			this.dropdownFormGroup.controls.customerEntity.reset();
		}
	}

	override afterViewInit(): void {}

	constructor(private loadingService: LoadingoverlayService, private errorlistService: ErrorlistService, private offlineStore: OfflineStoreService, private injector: Injector) {
		super(EntitiesBackendService);
		Promise.allSettled([this.getBackendService().fetchBackendData()]).then((proms) => {
			let backendEntitiesProms = proms[0] as PromiseSettledResult<EntitiesBackendFetch>;

			if (backendEntitiesProms.status == 'fulfilled') {
				this.customerList.set(backendEntitiesProms.value.customers);
				this.businessList.set(backendEntitiesProms.value.businesses);
				this.patientList.set(backendEntitiesProms.value.patients);
				this.drugsList.set(backendEntitiesProms.value.drugs);
				this.vcardList.set(backendEntitiesProms.value.vcards);
				console.log("Loaded " + this.customerList().length + " customers, " + this.businessList().length + " betriebe, " + this.drugsList().length + " arzneien, " + this.vcardList().length + " externe VCards!");

				setTimeout(() => {
					this.pageInitFinished.next();
				}, 1);
			}
		});

		this.offlineModuleStore = this.offlineStore.getStore("entities")!;
		this.offlineModuleStore.recall();
	}

	resetForm() {
		if (this.isCustomersSelected()) this.customerSelected(undefined);
		if (this.isBusinessSelected()) this.businessSelected(undefined);
		if (this.isDrugsSelected()) this.drugSelected(undefined);
		if (this.isVcardsSelected()) this.vcardSelected(undefined);
		if (this.isPatientsSelected()) this.patientSelected(undefined);
	
		this.dropdownFormGroup.controls.businessDropdown.enable();
		this.dropdownFormGroup.controls.patientDropdown.enable();
		this.dropdownFormGroup.controls.customerDropdown.enable();
		this.dropdownFormGroup.controls.drugDropdown.enable();
		this.dropdownFormGroup.controls.vcardDropdown.enable();
		this.dropdownFormGroup.controls.filterVcardMustCorrespondToCustomer.enable();

		this.dropdownFormGroup.controls.mergeConflictCustomerServer.reset();
		this.dropdownFormGroup.controls.customerEntity.reset();
		this.dropdownFormGroup.controls.customerDropdown.reset();

		this.dropdownFormGroup.controls.mergeConflictBusinessServer.reset();
		this.dropdownFormGroup.controls.businessEntity.reset();
		this.dropdownFormGroup.controls.businessDropdown.reset();

		this.dropdownFormGroup.controls.mergeConflictPatientServer.reset();
		this.dropdownFormGroup.controls.patientEntity.reset();
		this.dropdownFormGroup.controls.patientDropdown.reset();

		this.dropdownFormGroup.controls.mergeConflictDrugServer.reset();
		this.dropdownFormGroup.controls.drugEntity.reset();
		this.dropdownFormGroup.controls.drugDropdown.reset();

		this.dropdownFormGroup.controls.mergeConflictVcardServer.reset();
		this.dropdownFormGroup.controls.vcardEntity.reset();
		this.dropdownFormGroup.controls.vcardDropdown.reset();

		this.dropdownFormGroup.controls.filterVcardMustCorrespondToCustomer.reset();
	}

	storeEntity<TRequest extends ApiModuleInterfaceF2B, TResponse extends ApiInterfaceConflictableGenericOut, TEntity extends CombinedEntity>(url: string, checkValidity: () => boolean, extractFunc: () => TEntity | undefined, buildRequest: (entity: TEntity) => TRequest): Promise<TResponse | undefined> {
		return new Promise<TResponse | undefined>((resFin, rejFin) => {
			let res = ((entityPatched: TResponse | undefined) => { this.loadingService.hideLoadingOverlay(); resFin(entityPatched) });
			let rej = (() => { this.loadingService.hideLoadingOverlay(); rejFin() });

			if (checkValidity()) {
				let entity = extractFunc();
				if (entity != undefined) {
					this.loadingService.showLoadingOverlay();

					let putRequest = buildRequest(entity);
					if (this.getSessionService().getSessionType() == SessionType.ONLINE) {
						this.getBackendService().authorizedBackendCall<TRequest, TResponse>(url, putRequest).then(async dat => {
							if (!dat.mergeConflict) {
								if (dat.requestInvalidated) {
									this.errorlistService.showErrorMessage("Anfrage bezog sich auf ein unbekanntes Objekt! Vermutlich wurde es bereits verschoben?");
								} else {
									this.errorlistService.showErrorMessage("Entität erfolgreich gespeichert!");
								}
								if (this.syncController?.isSyncMode() && this.currentSyncEntry) {
									await this.syncController.deleteEntry(this.currentSyncEntry);

									// ensure multiple synch entries don't think they force push as the last entry kept it's merge conflict window open.
									this.dropdownFormGroup.controls.mergeConflictBusinessServer.reset();
									this.dropdownFormGroup.controls.mergeConflictPatientServer.reset();
									this.dropdownFormGroup.controls.mergeConflictCustomerServer.reset();
									this.dropdownFormGroup.controls.mergeConflictDrugServer.reset();
									this.dropdownFormGroup.controls.mergeConflictVcardServer.reset();
								} else {
									this.resetForm();
								}
							}
							res(dat);
						}).catch(err => {
							rej();
						});
					}
					else if (this.getSessionService().getSessionType() == SessionType.OFFLINE) {
						let offlineEntry = new OfflineEntry({
							endpoint: url,
							item: putRequest
						});
						this.offlineModuleStore.appendEntry(offlineEntry);
						this.errorlistService.showErrorMessage("Element als Offline-Synchronisierungseintrag gespeichert!");
						this.resetForm();
						res(undefined);
					}
				}
			} else {
				this.errorlistService.showErrorMessage("Formular ist nicht vollständig gültig ausgefüllt!");
				rej();
			}
		});
	}

	storeCustomer(): Promise<void> {
		return new Promise((res, rej) => {
			this.storeEntity<ApiInterfacePatchCustomerIn, ApiInterfacePatchCustomerOut, Customer>(EntitiesComponent.API_URL_PATCH_CUSTOMER, () => {
				this.dropdownFormGroup.updateValueAndValidity();
				return this.dropdownFormGroup.controls.customerEntity.valid
			}, () => this.dropdownFormGroup.value.customerEntity!, (entity) => {
				return {
					cacheTillOnline: false,
					customer: entity,
					forcePush: this.isMergeConflictCustomerGUIshown()
				};
			}).then((readback: ApiInterfacePatchCustomerOut | undefined) => {
				if (readback !== undefined) {
					// restore objects
					if (readback.customerReadback.birthday) {
						readback.customerReadback.birthday = new Date(readback.customerReadback.birthday);
					}
					if (readback.mergeConflict) {
						this.dropdownFormGroup.controls.mergeConflictCustomerServer.setValue(readback.customerReadback);
						this.errorlistService.showErrorMessage("Mergekonflikt! Bitte Versionen vergleichen und dann absenden.");
						rej();
					} else {
						let localCustomer = this.customerList().find(cust => cust.commonId == readback.customerReadback.commonId);
						if (localCustomer !== undefined) {
							Object.assign(localCustomer, readback.customerReadback);
						}
						this.getBackendService().updateBackendCache().finally(() => res());
					}
				}
			});
		});
	}

	storeBusiness(): Promise<void> {
		return new Promise((res, rej) => {
			this.storeEntity<ApiInterfacePatchBusinessIn, ApiInterfacePatchBusinessOut, Business>(EntitiesComponent.API_URL_PATCH_BUSINESS, () => {
				this.dropdownFormGroup.updateValueAndValidity();
				return this.dropdownFormGroup.controls.businessEntity.valid
			}, () => this.dropdownFormGroup.value.businessEntity!, (entity) => {
				return {
					cacheTillOnline: false,
					business: entity,
					forcePush: this.isMergeConflictBusinessGUIshown()
				}
			}).then((readback: ApiInterfacePatchBusinessOut | undefined) => {
				if (readback !== undefined) {
					if (readback.mergeConflict) {
						this.dropdownFormGroup.controls.mergeConflictBusinessServer.setValue(readback.businessReadback);
						this.errorlistService.showErrorMessage("Mergekonflikt! Bitte Versionen vergleichen und dann absenden.");
						rej();
					} else {
						let localBusiness = this.businessList().find(business => business.commonId == readback.businessReadback.commonId);
						if (localBusiness !== undefined) {
							Object.assign(localBusiness, readback.businessReadback);
						}
						this.getBackendService().updateBackendCache().finally(() => res());
					}
				}
			});
		});
	}

	storePatient(): Promise<void> {
		return new Promise((res, rej) => {
			this.storeEntity<ApiInterfacePatchPatientIn, ApiInterfacePatchPatientOut, Patient>(EntitiesComponent.API_URL_PATCH_PATIENT, () => {
				this.dropdownFormGroup.updateValueAndValidity();
				return this.dropdownFormGroup.controls.patientEntity.valid
			}, () => this.dropdownFormGroup.value.patientEntity!, (entity) => {
				return {
					cacheTillOnline: false,
					patient: entity,
					forcePush: this.isMergeConflictBusinessGUIshown()
				}
			}).then((readback: ApiInterfacePatchPatientOut | undefined) => {
				if (readback !== undefined) {
					if (readback.mergeConflict) {
						this.dropdownFormGroup.controls.mergeConflictPatientServer.setValue(readback.patientReadback);
						this.errorlistService.showErrorMessage("Mergekonflikt! Bitte Versionen vergleichen und dann absenden.");
						rej();
					} else {
						let localPatient = this.patientList().find(patient => patient.commonId == readback.patientReadback.commonId);
						if (localPatient !== undefined) {
							Object.assign(localPatient, readback.patientReadback);
						}
						this.getBackendService().updateBackendCache().finally(() => res());
					}
				}
			});
		});
	}


	storeDrug(): Promise<void> {
		return new Promise((res, rej) => {
			this.storeEntity<ApiInterfacePatchDrugIn, ApiInterfacePatchDrugOut, Drug>(EntitiesComponent.API_URL_PATCH_DRUG, () => {
				this.dropdownFormGroup.updateValueAndValidity();
				return this.dropdownFormGroup.controls.drugEntity.valid
			}, () => this.dropdownFormGroup.value.drugEntity!, (entity) => {
				return {
					cacheTillOnline: false,
					drug: entity,
					forcePush: this.isMergeConflictDrugGUIshown()
				}
			}).then((readback: ApiInterfacePatchDrugOut | undefined) => {
				if (readback !== undefined) {
					if (readback.mergeConflict) {
						this.dropdownFormGroup.controls.mergeConflictDrugServer.setValue(readback.drugReadback);
						this.errorlistService.showErrorMessage("Mergekonflikt! Bitte Versionen vergleichen und dann absenden.");
						rej();
					} else {
						let localDrug = this.drugsList().find(drug => drug.commonId == readback.drugReadback.commonId);
						if (localDrug !== undefined) {
							Object.assign(localDrug, readback.drugReadback);
						}
						this.getBackendService().updateBackendCache().finally(() => res());
					}
				}
			});
		});
	}

	dropVcard(): Promise<void> {
		return new Promise((res, rej) => {
			this.storeEntity<ApiInterfaceDropCardIn, ApiInterfaceDropCardOut, Vcard>(EntitiesComponent.API_URL_DROP_VCARD, () => {
				this.dropdownFormGroup.updateValueAndValidity();
				return this.dropdownFormGroup.controls.vcardEntity.valid
			}, () => this.dropdownFormGroup.value.vcardEntity!, (entity) => {
				return {
					cacheTillOnline: false,
					vcard: entity,
					forcePush: this.isMergeConflictVcardGUIshown()
				}
			}).then((readback: ApiInterfaceDropCardOut | undefined) => {
				if (readback !== undefined) {
					if (readback.mergeConflict) {
						let vcard = readback.cardReadback as Vcard;
						if (vcard.vcard) {
							vcard.vcard = VCard3.reconstructFromSerializedObject(vcard.vcard);
						}
						this.dropdownFormGroup.controls.mergeConflictVcardServer.setValue(vcard);
						this.errorlistService.showErrorMessage("Mergekonflikt! Bitte Versionen vergleichen und dann absenden.");
						rej();
					} else {
						this.vcardList.set(this.vcardList().filter(v => v.commonId != readback.cardReadback.commonId));
						this.getBackendService().updateBackendCache().finally(() => res());
					}
				}
			});
		});
	}

	storeVcard(): Promise<void> {
		return new Promise((res, rej) => {
			this.storeEntity<ApiInterfacePatchCardIn, ApiInterfacePatchCardOut, Vcard>(EntitiesComponent.API_URL_PATCH_VCARD, () => {
				this.dropdownFormGroup.updateValueAndValidity();
				return this.dropdownFormGroup.controls.vcardEntity.valid
			}, () => this.dropdownFormGroup.value.vcardEntity!, (entity) => {
				return {
					cacheTillOnline: false,
					vcard: entity,
					forcePush: this.isMergeConflictVcardGUIshown()
				}
			}).then((readback: ApiInterfacePatchCardOut | undefined) => {
				if (readback !== undefined) {
					if (readback.cardReadback.vcard) {
						readback.cardReadback.vcard = VCard3.reconstructFromSerializedObject(readback.cardReadback.vcard);
					}
					if (readback.mergeConflict) {
						this.dropdownFormGroup.controls.mergeConflictVcardServer.setValue(readback.cardReadback);
						this.errorlistService.showErrorMessage("Mergekonflikt! Bitte Versionen vergleichen und dann absenden.");
						rej();
					} else {
						let localVcard = this.vcardList().find(vcard => vcard.commonId == readback.cardReadback.commonId);
						console.log("local pre: ", localVcard, "given: ", readback.cardReadback);
						if (localVcard !== undefined) {
							Object.assign(localVcard, readback.cardReadback);
						}
						console.log("local post: ", localVcard);
						this.getBackendService().updateBackendCache().finally(() => res());
					}
				}
			});
		});
	}

	restoreCustomer(customer: Customer) {
		customer.birthday = customer.birthday ? new Date(customer.birthday) : null;
		return customer;
	}

	applyOfflineEntry(offlineEntry: ApplyEntryEvent) {
		if (offlineEntry) {
			offlineEntry.applyFinished = new Promise(async (res, _) => {
				let entityTypeEndpoint = offlineEntry.entry.item["endpoint"];
				runInInjectionContext(this.injector, () => {

					this.dropdownFormGroup.controls.filterVcardMustCorrespondToCustomer.disable();

					switch (entityTypeEndpoint) {
						case EntitiesComponent.API_URL_PATCH_BUSINESS:
							this.selectBusinesses();
							afterNextRender(async () => {
								await this.businessSelected(offlineEntry.entry.item["item"]["business"]);
								this.dropdownFormGroup.controls.businessDropdown.disable();
								this.dropdownFormGroup.controls.businessEntity.markAsDirty();
								this.currentSyncEntry = offlineEntry.entry;
								res();
							});
							break;
						case EntitiesComponent.API_URL_PATCH_CUSTOMER:
							this.selectCustomers();
							afterNextRender(async () => {
								await this.customerSelected(this.restoreCustomer(offlineEntry.entry.item["item"]["customer"]));
								this.dropdownFormGroup.controls.customerDropdown.disable();
								this.dropdownFormGroup.controls.customerEntity.markAsDirty();
								this.currentSyncEntry = offlineEntry.entry;
								res();
							});
							break;
						case EntitiesComponent.API_URL_PATCH_DRUG:
							this.selectDrugs();
							afterNextRender(async () => {
								await this.drugSelected(offlineEntry.entry.item["item"]["drug"]);
								this.dropdownFormGroup.controls.drugDropdown.disable();
								this.dropdownFormGroup.controls.drugEntity.markAsDirty();
								this.currentSyncEntry = offlineEntry.entry;
								res();
							});
							break;
						case EntitiesComponent.API_URL_DROP_VCARD:
						case EntitiesComponent.API_URL_PATCH_VCARD:
						case EntitiesComponent.API_URL_MOVE_VCARD:
							this.selectVcards();
							this.vcardSelected(undefined);
							afterNextRender(async () => {
								let vcard = offlineEntry.entry.item["item"]["vcard"] as Vcard;
								if (vcard.vcard) {
									vcard.vcard = VCard3.reconstructFromSerializedObject(vcard.vcard);
								}
								await this.vcardSelected(vcard);
								this.dropdownFormGroup.controls.vcardDropdown.disable();
								this.dropdownFormGroup.controls.vcardEntity.markAsDirty();
								this.currentSyncEntry = offlineEntry.entry;
								res();
							});
							break;
					}

				});
			});
		}
	}

	unloadOfflineEntry() {
		this.resetForm();
		this.currentSyncEntry = undefined;
	}

	commitSynchronizeEntry(entry: CommitSynchronizeEntryEvent) {
		if (this.currentSyncEntry != entry.entry) {
			this.errorlistService.showErrorMessage("Error in apply-commit-unload sequence! Commit entry does not match apply entry.");
		} else {
			let entityTypeEndpoint = entry.entry.item["endpoint"];
			switch (entityTypeEndpoint) {
				case EntitiesComponent.API_URL_PATCH_BUSINESS:
					entry.synchronizationSuccess = this.storeBusiness();
					break;
				case EntitiesComponent.API_URL_PATCH_CUSTOMER:
					entry.synchronizationSuccess = this.storeCustomer();
					break;
				case EntitiesComponent.API_URL_PATCH_DRUG:
					entry.synchronizationSuccess = this.storeDrug();
					break;
				case EntitiesComponent.API_URL_DROP_VCARD:
					entry.synchronizationSuccess = this.dropVcard();
					break;
				case EntitiesComponent.API_URL_MOVE_VCARD:
					entry.synchronizationSuccess = this.submitMoveCustomerToAddressBook(this.dropdownFormGroup.controls.vcardEntity.value!);
					break;
			}
		}
	}

	compareComponentsLoadedAddBeziers(from: ImagePickerComponent, to: ImagePickerComponent) {
		if (this.bezierCurveOverlay && from && to) {
			let vcardCustomerImagesDontMatch = this.isVcardCustomerMatchGuiShown() && (this.dropdownFormGroup.value.vcardEntity?.vcard?.photoB64 || "") != (this.dropdownFormGroup.value.customerEntity?.image || "");
			let vcardVcardImagesDontMatch = this.isMergeConflictVcardGUIshown() && (this.dropdownFormGroup.value.vcardEntity?.vcard?.photoB64 || "") != (this.dropdownFormGroup.value.mergeConflictVcardServer?.vcard?.photoB64 || "");

			if (vcardCustomerImagesDontMatch) {
				this.bezierCurveOverlay.addBezierOverlay(from.getDOM(), (from.getDOM().nativeElement as HTMLElement).parentElement!,
														 to.getDOM(), (to.getDOM().nativeElement as HTMLElement).parentElement!, "pictureVcardToCustomer", BezierCurveDirection.eLEFT_TO_RIGHT);
			}
			if (vcardVcardImagesDontMatch) {
				this.bezierCurveOverlay.addBezierOverlay(from.getDOM(), (from.getDOM().nativeElement as HTMLElement).parentElement!,
														 to.getDOM(), (to.getDOM().nativeElement as HTMLElement).parentElement!, "pictureVcardFromVcard", BezierCurveDirection.eRIGHT_TO_LEFT);
			}
		}
	}

	bezierCurveClicked(curveId: string) {
		if (curveId == "pictureVcardToCustomer") {
			this.submitImageToCustomerOverlayShown = true;
		} else if (curveId == "pictureVcardFromVcard") {
			let localVcard = this.dropdownFormGroup.controls.vcardEntity.value;
			if (localVcard?.vcard) {
				localVcard.vcard.photoB64 = this.dropdownFormGroup.controls.mergeConflictVcardServer.value?.vcard?.photoB64 || "";
				this.dropdownFormGroup.controls.vcardEntity.patchValue(localVcard);
				this.bezierCurveOverlay?.clearBeziers();
			}
		}
	}

	submitVcardImageToCustomer(event: OverlayButton) {
		this.submitImageToCustomerOverlayShown = false;
		let loadedVcard = this.dropdownFormGroup.value.vcardEntity?.commonId;
		if (loadedVcard && event.id == this.overlayButtonSubmitImage.id && this.dropdownFormGroup.value.customerEntity) {
			this.dropdownFormGroup.value.customerEntity.image = this.dropdownFormGroup.value.vcardEntity?.vcard?.photoB64;
			this.storeCustomer().then(() => {
				this.vcardSelected(this.vcardList().find(c => c.commonId == loadedVcard));
			});
		}
	}

	submitMoveCustomerToAddressBook(targetAddressbook: Vcard): Promise<void> {
		return new Promise((res, rej) => {
			this.storeEntity<ApiInterfaceMoveCard, ApiInterfaceMoveCardOut, Vcard>(EntitiesComponent.API_URL_MOVE_VCARD, () => {
				this.dropdownFormGroup.updateValueAndValidity();
				return this.dropdownFormGroup.controls.vcardEntity.valid
			}, () => this.dropdownFormGroup.value.vcardEntity!, (entity) => {
				return {
					cacheTillOnline: false,
					vcard: entity,
					forcePush: this.isMergeConflictVcardGUIshown()
				}
			}).then((readback: ApiInterfaceMoveCardOut | undefined) => {
				if (readback !== undefined) {
					if (readback.mergeConflict) {
						let vcard = readback.newCard as Vcard;
						if (vcard.vcard) {
							vcard.vcard = VCard3.reconstructFromSerializedObject(vcard.vcard);
						}
						this.dropdownFormGroup.controls.mergeConflictVcardServer.setValue(vcard);
						this.errorlistService.showErrorMessage("Mergekonflikt! Bitte Versionen vergleichen und dann absenden.");
						rej();
					} else {
						let vcardOld = this.vcardList().find(vcard => vcard.commonId == readback.oldCard.commonId);
						this.vcardList.set(this.vcardList().filter(v => v.commonId != readback.oldCard.commonId));
						if (!readback.requestInvalidated) {
							// the server could return a requestInvalidated error, if the element we want to move does not actually exist the given place.
							// This is a verrryyy rare edge case in which e.g. a local synchronization entry wants to move a vcard between addressbooks, but 
							// the entry has already been moved to a different address book or been deleted from the server before the synchronization entry
							// is submitted to the server. In either case, our locally stored copy of that entry is not valid anymore.
							// Therefore we filtered it out of our local list in the previous two lines and don't add it back with it's theoretical new commonId.
							// On the other hand, if everything worked smoothly and we moved the entry, just add a new copy in our local list at it's new location.
							vcardOld!.commonId = readback.newCard.commonId;
							this.vcardList().push(vcardOld!);
						}
						this.getBackendService().updateBackendCache().finally(() => res());
					}
				}
			});
		});
	}
}