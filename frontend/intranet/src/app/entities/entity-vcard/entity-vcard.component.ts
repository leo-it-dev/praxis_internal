import { NgFor } from '@angular/common';
import { AfterViewInit, Component, computed, effect, ElementRef, EventEmitter, inject, Injector, Input, Output, signal, Signal, ViewChild, WritableSignal } from '@angular/core';
import { AbstractControl, ControlValueAccessor, FormArray, FormBuilder, FormControl, NgControl, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { EMPTY_VCARD, Vcard, WebdavSResourceType } from '../../../../../../api_common/generic_types/vcard';
import { EMPTY_VCARD_ADDR, EMPTY_VCARD_TEL, VCard3, VCard3Adr, VCard3AdrTypeNames, VCard3Tel, VCard3TelTypeNames } from '../../../../../../api_common/webdav/vcard3';
import { ImagePickerComponent } from '../../image-picker/image-picker.component';
import { IPlaceholderSerializer } from '../../placeholder-field/placeholder-field.component';
import { NO_HINT } from '../../hint-ok/hint.component';
import { IStringify, SearchDropdownComponent } from '../../search-dropdown/search-dropdown.component';

@Component({
	selector: 'app-entity-vcard',
	imports: [ReactiveFormsModule, NgFor, ImagePickerComponent, SearchDropdownComponent],
	templateUrl: './entity-vcard.component.html',
	styleUrl: './entity-vcard.component.scss'
})
export class EntityVcardComponent implements ControlValueAccessor, AfterViewInit {

	protected loadedResourceHasVCard = false;

	@Input({required: true})
	addressbookList!: Signal<Vcard[]>;
	addressbookListFiltered: Signal<Vcard[]> = computed(() => this.addressbookList().filter(a => !this.vcardFormGroup.controls.commonId.value?.startsWith(a.commonId)));
	addressbookSerializer: IStringify<Vcard> = { display: (vcard) => ({ text: vcard.displayName, hint: NO_HINT }) };

	@Input({required: false})
	public compareVcard: Signal<Vcard | null> = signal(null);

	public collapseVcardMetadata: boolean = true;

	@ViewChild('vPicture')
	private vImage?: ImagePickerComponent;

	@Output('moveVcard')
	public moveContactEmitter = new EventEmitter<Vcard>();

	mergeConflictValidator = (attribute: keyof Vcard, vcardAttr: keyof VCard3 | undefined = undefined, transform: "JSON"|undefined = undefined) => {
		return (control: AbstractControl): ValidationErrors | null => {
			let compareVcard = this.compareVcard();
			if (!compareVcard) {
				return null;
			}

			if (vcardAttr == undefined) {
				if (control.value instanceof Array && compareVcard[attribute] instanceof Array) {
					let compareArr = compareVcard[attribute] as Array<any>;
					const validator = (control.value.filter((v, i, a) => i >= compareArr.length || compareArr[i] != v).length > 0)
						? { mergeConflict: true }
						: null;
					return validator;
				} else {
					let compareVal = transform == 'JSON' ? JSON.stringify(compareVcard[attribute]) : compareVcard[attribute];
					const validator = control.value !== compareVal
						? { mergeConflict: true }
						: null;
					return validator;
				}
			} else {
				const validator = compareVcard['vcard'] == undefined || control.value !== compareVcard['vcard'][vcardAttr]
					? { mergeConflict: true }
					: null;
				return validator;
			}
		}
	};


	private onChange: (value: Vcard | undefined) => void = () => { };
	entityTypeSerializer: IPlaceholderSerializer<WebdavSResourceType> = { serialize: (value) => value }
	telephoneSerializer: IPlaceholderSerializer<VCard3Tel> = { serialize: (value) => (value && value != EMPTY_VCARD_TEL) ? 
		value.type.map(type => (type in VCard3TelTypeNames) ? VCard3TelTypeNames[type as keyof typeof VCard3TelTypeNames] : type).join(",") + ": " + value.number : "" }
	addressSerializer: IPlaceholderSerializer<VCard3Adr> = { serialize: (value) => (value && value != EMPTY_VCARD_ADDR) ? 
		value.type.map(type => (type in VCard3AdrTypeNames) ? VCard3AdrTypeNames[type as keyof typeof VCard3AdrTypeNames] : type).join(",") + ": " + value.street + "," + value.plz + ", " + value.place : ""}

	get entityTypes() {
		return this.vcardFormGroup.get('entityTypes') as FormArray;
	}
	get telephones() {
		return this.vcardFormGroup.get('v_tel') as FormArray;
	}
	get addresses() {
		return this.vcardFormGroup.get('v_adr') as FormArray;
	}

	constructor(private controlDir: NgControl, public injector: Injector, private elRef: ElementRef) {
		controlDir.valueAccessor = this;

		this.vcardFormGroup.valueChanges.subscribe(() => {
			this.onChange(this.extractVcardFromForm());
			this.vcardFormGroup.valid ? this.controlDir.control?.setErrors(null) : this.controlDir.control?.setErrors({ 'invalid': true })
		});

		effect(() => {
			this.compareVcard();
			Object.values(this.vcardFormGroup.controls).forEach(control => control.updateValueAndValidity({emitEvent: false}) );
			this.vcardFormGroup.updateValueAndValidity({emitEvent: false});
		});
	}

	private formBuilder = inject(FormBuilder);

	vcardFormGroup = this.formBuilder.group({
		entityTypes: this.formBuilder.array([new FormControl<WebdavSResourceType>({value: {} as WebdavSResourceType, disabled: false}, Validators.required)], [this.mergeConflictValidator("entityType")]),
		commonId: 				new FormControl({value: "", disabled: false}),
		principalUsername: 		new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("principalUsername")]),
		principalPassword: 		new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("principalPassword")]),
		principalPasswordOrig: 	new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("principalPassword")]),
		acl: 					new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("acl", undefined, "JSON")]),
		displayName: 			new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("displayName")]),
		entityTypeInternal: 	new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("internalType")]),
		addressbookHome: 		new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("addressbookHome")]),

		v_picture: 				new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("vcard", "photoB64")]),
		v_fullName: 			new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("vcard", "fullName")]),
		v_surName: 				new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("vcard", "surName")]),
		v_givenName: 			new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("vcard", "firstName")]),
		v_uid: 					new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("vcard", "uid")]),
		v_note: 				new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("vcard", "note")]),
		v_prodid: 				new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("vcard", "prodid")]),
		v_org: 					new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("vcard", "org")]),
		v_title: 				new FormControl({value: "", disabled: false}, [this.mergeConflictValidator("vcard", "title")]),
		v_tel: this.formBuilder.array([new FormControl<VCard3Tel>(EMPTY_VCARD_TEL)], [this.mergeConflictValidator("vcard", "tel")]),
		v_adr: this.formBuilder.array([new FormControl<VCard3Adr>(EMPTY_VCARD_ADDR)], [this.mergeConflictValidator("vcard", "addr")]),

		vcardTargetAddressbook: new FormControl({ value: EMPTY_VCARD, disabled: false }, [this.mergeConflictValidator("commonId")]),

		changed: [0],
		deleted: [0],
	});

	registerOnChange(fn: any): void {
		this.onChange = fn;
	}
	registerOnTouched(fn: any): void {

	}
	setDisabledState(isDisabled: boolean): void {

	}
	writeValue(obj: Vcard): void {
		this.vcardSelected(obj);
	}
	vcardSelected(data: Vcard | undefined) {
		console.log(data);
		if (data) {
			this.loadedResourceHasVCard = data.vcard !== undefined;
			data._moveToDifferentAddressBook = this.addressbookList().find(v => v.commonId == data._moveToDifferentAddressBook?.commonId);
			this.vcardFormGroup.patchValue({
				entityTypes: data.entityType,
				commonId: data.commonId,
				changed: data.changed,
				deleted: data.deleted,
				principalPassword: new Array(data.principalPassword.length).join('*'),
				principalPasswordOrig: data.principalPassword,
				principalUsername: data.principalUsername,
				acl: JSON.stringify(data.acl),
				displayName: data.displayName,
				entityTypeInternal: data.internalType,
				addressbookHome: data.addressbookHome,

				v_picture: data.vcard?.photoB64 ?? "",
				v_givenName: data.vcard?.firstName ?? "<unbekannt>",
				v_surName: data.vcard?.surName ?? "<unbekannt>",
				v_fullName: data.vcard?.fullName ?? "<unbekannt>",
				v_uid: data.vcard?.uid ?? "<unbekannt>",
				v_note: data.vcard?.note ?? "<unbekannt>",
				v_prodid: data.vcard?.prodid ?? "<unbekannt>",
				v_org: data.vcard?.org ?? "<unbekannt>",

				vcardTargetAddressbook: data._moveToDifferentAddressBook
			}, { emitEvent: false });

			this.telephones.clear();
			this.addresses.clear();
			if (data.vcard) {
				if (data.vcard.tel.length > 0) {
					console.log("telephones: ", data.vcard.tel);
					this.vcardFormGroup.setControl('v_tel', this.formBuilder.array(
						data.vcard.tel.map(tel => new FormControl<VCard3Tel>(tel, Validators.required))
					))
				} else {
					this.vcardFormGroup.setControl('v_tel', this.formBuilder.array(
						[new FormControl<VCard3Tel>(EMPTY_VCARD_TEL, Validators.required)]
					))
				}
				if(data.vcard.addr.length > 0) {
					this.vcardFormGroup.setControl('v_adr', this.formBuilder.array(
						data.vcard.addr.map(addr => new FormControl<VCard3Adr>(addr, Validators.required))
					))
				} else {
					this.vcardFormGroup.setControl('v_adr', this.formBuilder.array(
						[new FormControl<VCard3Adr>(EMPTY_VCARD_ADDR, Validators.required)]
					))
				}

				// this.vcardFormGroup.controls.v_tel.disable({emitEvent: false});
				// this.vcardFormGroup.controls.v_adr.disable({emitEvent: false});
			}
			this.vcardFormGroup.disable({emitEvent: false});
			this.vcardFormGroup.controls.vcardTargetAddressbook.enable();
			this.vcardFormGroup.controls.v_picture.enable();
		} else {
			this.vcardFormGroup.disable({ emitEvent: false })
			this.vcardFormGroup.reset({}, { emitEvent: false })
			this.loadedResourceHasVCard = false;
		}
	}

	extractVcardFromForm(): Vcard | undefined {
		this.vcardFormGroup.updateValueAndValidity({ emitEvent: false });
		if (this.vcardFormGroup.value) {
			let value = this.vcardFormGroup.getRawValue();
			let vcard: Vcard = {
				acl: JSON.parse(value.acl || "{}"),
				addressbookHome: value.addressbookHome || "",
				changed: value.changed || 0,
				commonId: value.commonId || "",
				deleted: value.deleted || 0,
				displayName: value.displayName || "",
				entityType: value.entityTypes.filter(f => f !== null) || [],
				internalType: value.entityTypeInternal || "",
				principalPassword: value.principalUsername || "",
				principalUsername: value.principalPasswordOrig || "",
				vcard: VCard3.construct(
					value.v_givenName || "",
					value.v_surName || "",
					value.v_fullName || "",
					value.v_tel.filter(v => v !== null).filter(v => v != EMPTY_VCARD_TEL),
					value.v_adr.filter(a => a !== null).filter(v => v != EMPTY_VCARD_ADDR),
					value.v_uid || "",
					0,
					value.v_picture || "",
					value.v_note || "",
					value.v_prodid || "",
					value.v_org || "",
					value.v_title || "",
					{}
				),
				_moveToDifferentAddressBook: value.vcardTargetAddressbook || undefined
			};
			// update values here
			return vcard;
		}
		return undefined;
	}

	moveVcardToOtherAddressbook() {
		if (this.vcardFormGroup.controls.vcardTargetAddressbook.value) {
			let vcard = this.extractVcardFromForm();
			if (vcard) {
				this.moveContactEmitter.emit(vcard);
			}
		}
	}

	ngAfterViewInit(): void {}

	public getImageDOM(): ImagePickerComponent | undefined {
		return this.vImage;
	}
}

