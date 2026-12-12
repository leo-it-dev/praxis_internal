import { VCard3 } from "../webdav/vcard3";
import { Chunk, CombinedEntity, DELETABLE_CHUNK_NOT_DELETED, DeletableChunk } from "./chunk"

export enum WebdavSResourceType {
    COLLECTION = "COLLECTION",
    RESOURCE = "RESOURCE",
    PRINCIPAL = "PRINCIPAL",
    ADDRESS_BOOK = "ADDRESS_BOOK"
}

/**
 * <!-- Privileges -- (Section 3)>
 * <!ELEMENT read EMPTY>
 * <!ELEMENT write EMPTY>
 * <!ELEMENT write-properties EMPTY>
 * <!ELEMENT write-content EMPTY>
 * <!ELEMENT unlock EMPTY>
 * <!ELEMENT read-acl EMPTY>
 * <!ELEMENT read-current-user-privilege-set EMPTY>
 * <!ELEMENT write-acl EMPTY>
 * <!ELEMENT bind EMPTY>
 * <!ELEMENT unbind EMPTY>
 * <!ELEMENT all EMPTY>
 */
export enum EWebdavUserPrivilege {
    READ = "read", 
    WRITE = "write", 
    WRITE_PROPERTIES = "write-properties", 
    WRITE_CONTENT = "write-content",
    UNLOCK = "unlock",
    READ_ACL = "read-acl",
    READ_CURRENT_USER_PRIVILEGE_SET = "read-current-user-privilege-set",
    WRITE_ACL = "write-acl",
    BIND = "bind",
    UNBIND = "unbind",
    ALL = "all"
}


export type IntranetVcardChunk = DeletableChunk & {
    changed: number,
    vcard: VCard3 | undefined,
    entityType: WebdavSResourceType[],
    principalUsername: string,
    principalPassword: string,
    acl: Map<string, EWebdavUserPrivilege[]>,
    displayName: string,
    internalType: string,
    addressbookHome: string,

    _moveToDifferentAddressBook: Vcard | undefined;
}

export type Vcard = CombinedEntity & IntranetVcardChunk;
export const EMPTY_VCARD: Vcard = {
    commonId: "",
    changed: 0,
    deleted: DELETABLE_CHUNK_NOT_DELETED,
    vcard: new VCard3([]),
    entityType: [],
    principalPassword: "",
    principalUsername: "",
    acl: new Map(),
    displayName: "",
    internalType: "",
    addressbookHome: "",
    _moveToDifferentAddressBook: undefined
}