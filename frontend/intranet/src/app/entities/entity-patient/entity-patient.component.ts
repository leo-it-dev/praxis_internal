import { AfterViewInit, Component, effect, ElementRef, inject, Injector, Input, Signal, signal } from '@angular/core';
import { AbstractControl, ControlValueAccessor, FormBuilder, NgControl, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { DELETABLE_CHUNK_NOT_DELETED } from '../../../../../../api_common/generic_types/chunk';
import { Patient } from '../../../../../../api_common/generic_types/patient';
import { makeUntabbableRecursive } from '../../utilities/dom-util';

@Component({
	selector: 'app-entity-patient',
	imports: [ReactiveFormsModule],
	templateUrl: './entity-patient.component.html',
	styleUrl: './entity-patient.component.scss'
})
export class EntityPatientComponent implements ControlValueAccessor, AfterViewInit {

	WRITABLE_ENTRIES: (keyof Patient)[] = [];

	mergeConflictValidator = (attribute: keyof Patient) => {
		return (control: AbstractControl): ValidationErrors | null => {
			let comparePatient = this.comparePatient();
			if (!comparePatient) {
				return null;
			}

			const validator = control.value !== comparePatient[attribute]
				? { mergeConflict: true }
				: null;
			return validator;
		}
	};

	@Input({ required: false })
	public comparePatient: Signal<Patient | null> = signal(null);

	private onChange: (value: Patient | undefined) => void = () => { };

	constructor(private controlDir: NgControl, public injector: Injector, private elRef: ElementRef) {
		controlDir.valueAccessor = this;

		this.patientFormGroup.valueChanges.subscribe(() => {
			this.onChange(this.extractPatientFromFormGroup());
			this.patientFormGroup.valid ? this.controlDir.control?.setErrors(null) : this.controlDir.control?.setErrors({ 'invalid': true })
		});

		effect(() => {
			this.comparePatient();
			Object.values(this.patientFormGroup.controls).forEach(control => control.updateValueAndValidity({ emitEvent: false }));
			this.patientFormGroup.updateValueAndValidity({ emitEvent: false });
		})
	}

	private formBuilder = inject(FormBuilder);

	patientFormGroup = this.formBuilder.group({
		changed: [0],
		customerId: [{ value: "", disabled: true }, Validators.required],
		patientId: [{ value: "", disabled: true }, Validators.required],
		name: [{ value: "", disabled: true }, Validators.required],
		dead: [{ value: false, disabled: true }, Validators.required],
		note: [{ value: "", disabled: true }, Validators.required],
		patientnumber: [{ value: 0, disabled: true }, Validators.required],
		chipnumber: [{ value: "", disabled: true }, Validators.required],
		lifenumber: [{ value: "", disabled: true }, Validators.required],
		type: [{ value: "", disabled: true }, Validators.required],
		commonId: [{ value: "", disabled: true }, Validators.required],
	});

	registerOnChange(fn: any): void {
		this.onChange = fn;
	}
	registerOnTouched(fn: any): void {

	}
	setDisabledState(isDisabled: boolean): void {

	}
	writeValue(obj: any): void {
		this.patientSelected(obj);
	}
	patientSelected(patient: Patient | undefined) {
		if (patient) {
			this.patientFormGroup.patchValue({
				changed: patient.changed,
				customerId: patient.customerId,
				patientId: patient.search,
				name: patient.name,
				dead: patient.dead,
				note: patient.text,
				patientnumber: patient.patientNumber,
				chipnumber: patient.chipNumber,
				lifenumber: patient.lifeNumber,
				type: patient.patientType,
				commonId: patient.commonId
			}, { emitEvent: false });

			Object.entries(this.patientFormGroup.controls).filter(e => this.WRITABLE_ENTRIES.includes(e[0] as keyof Patient)).forEach(e => e[1].enable({ emitEvent: false }));
		} else {
			this.patientFormGroup.disable({ emitEvent: false })
			this.patientFormGroup.reset({}, { emitEvent: false })
		}
	}

	extractPatientFromFormGroup(): Patient | undefined {
		this.patientFormGroup.updateValueAndValidity({ emitEvent: false });
		if (this.patientFormGroup.value) {
			let value = this.patientFormGroup.getRawValue();
			let patient: Patient = {
				// readonly
				customerId: value.customerId!,
				search: value.patientId!,
				name: value.name!,
				dead: value.dead!,
				text: value.note!,
				patientNumber: value.patientnumber!,
				chipNumber: value.chipnumber!,
				lifeNumber: value.lifenumber!,
				patientType: value.type!,
				commonId: value.commonId!,
				// writable
				dummy: "",
				changed: value.changed || 0,
				deleted: DELETABLE_CHUNK_NOT_DELETED
			};
			// update values here
			return patient;
		}
		return undefined;
	}

	ngAfterViewInit(): void {
		if (this.comparePatient()) {
			makeUntabbableRecursive(this.elRef.nativeElement);
		}
	}
}