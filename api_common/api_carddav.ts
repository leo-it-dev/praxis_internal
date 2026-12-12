import { ApiInterfaceConflictableGenericOut } from "./api_entities";
import { ApiModuleInterfaceB2F, ApiModuleInterfaceF2B } from "./backend_call"
import { Vcard } from "./generic_types/vcard";

/* Api endpoint generateToken */

export interface ApiInterfaceDropCardIn extends ApiModuleInterfaceF2B { 
    vcard: Vcard,
    forcePush: boolean
};
export interface ApiInterfaceDropCardOut extends ApiModuleInterfaceB2F, ApiInterfaceConflictableGenericOut {
    cardReadback: Vcard;
};
export interface ApiInterfaceMoveCard extends ApiModuleInterfaceF2B { 
    vcard: Vcard
};
export interface ApiInterfaceMoveCardOut extends ApiModuleInterfaceB2F, ApiInterfaceConflictableGenericOut {
    oldCard: Vcard;
    newCard: Vcard;
};



export interface ApiInterfacePatchCardIn extends ApiModuleInterfaceF2B {
    vcard: Vcard;
    forcePush: boolean;
};

export interface ApiInterfacePatchCardOut extends ApiModuleInterfaceB2F, ApiInterfaceConflictableGenericOut {
    cardReadback: Vcard;
};
