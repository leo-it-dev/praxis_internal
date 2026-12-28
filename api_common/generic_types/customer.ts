import { Chunk, CombinedEntity, DELETABLE_CHUNK_NOT_DELETED, DeletableChunk } from "./chunk"

export type MovetaCustomerChunk = Chunk & {
    // commonId: movetaCustomerId
    firstName: string // knam1
    givenName: string // knam2
    search: string, // ksuch
    street: string, // kstr
    plz: number | null, // kplz
    place: string, // kort
    phone: string | undefined, // ktel,
    phone2: string | undefined, // ktel2
    handy: string | undefined, // ktelhandy
    memo: string | undefined, // ktext
    text: string | undefined,
    fax: string | undefined, // ktelfax
    email: string, // kemail
    birthday: Date | null // kgebdat
    uid: number // kid,
    customerGroup: string // kkgr
    // derived fields
    nonpaying: boolean
}

export type IntranetCustomerChunk = DeletableChunk & {
    changed: number,
    image: string | undefined;
    altgpsstreet: string | null;
    altgpsplz: number | null;
    altgpsplace: string | null;
}

export type Customer = CombinedEntity & MovetaCustomerChunk & IntranetCustomerChunk;
export const EMPTY_CUSTOMER: Customer = {
    commonId: "",
    changed: 0,
    deleted: DELETABLE_CHUNK_NOT_DELETED,
    altgpsplace: "",
    altgpsplz: null,
    altgpsstreet: "",
    email: "",
    fax: "",
    firstName: "",
    givenName: "",
    image: "",
    memo: "",
    nonpaying: false,
    phone: "",
    phone2: "",
    handy: "",
    place: "",
    plz: 0,
    search: "",
    street: "",
    uid: 0,
    birthday: null,
    customerGroup: "",
    text: ""
}