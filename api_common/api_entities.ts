import { ApiModuleInterfaceB2F, ApiModuleInterfaceF2B } from "./backend_call"
import { Business } from "./generic_types/business"
import { Customer } from "./generic_types/customer"
import { Drug } from "./generic_types/drug"
import { Patient } from "./generic_types/patient"
import { Vcard } from "./generic_types/vcard"

/* Api endpoint news */

export interface ApiInterfaceEntitiesListOut extends ApiModuleInterfaceB2F {
    customers: Customer[],
    patients: Patient[],
    businesses: Business[],
    drugs: Drug[],
    drugsExternal: Drug[],
    contactsExternal: Vcard[]
};

export interface ApiInterfaceConflictableGenericOut {
    mergeConflict: boolean;
    requestInvalidated: boolean;
}

export interface ApiInterfacePatchCustomerIn extends ApiModuleInterfaceF2B {
    customer: Customer
    forcePush: boolean
};
export interface ApiInterfacePatchPatientIn extends ApiModuleInterfaceF2B {
    patient: Patient
    forcePush: boolean
};
export interface ApiInterfacePatchBusinessIn extends ApiModuleInterfaceF2B {
    business: Business
    forcePush: boolean
};
export interface ApiInterfacePatchDrugIn extends ApiModuleInterfaceF2B {
    drug: Drug
    forcePush: boolean
};

export interface ApiInterfacePatchCustomerOut extends ApiModuleInterfaceB2F, ApiInterfaceConflictableGenericOut {
    customerReadback: Customer;
};
export interface ApiInterfacePatchPatientOut extends ApiModuleInterfaceB2F, ApiInterfaceConflictableGenericOut {
    patientReadback: Patient;
};
export interface ApiInterfacePatchBusinessOut extends ApiModuleInterfaceB2F, ApiInterfaceConflictableGenericOut {
    businessReadback: Business;
};
export interface ApiInterfacePatchDrugOut extends ApiModuleInterfaceB2F, ApiInterfaceConflictableGenericOut {
    drugReadback: Drug;
};