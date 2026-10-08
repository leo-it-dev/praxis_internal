import { getApiModule } from "../..";
import { DELETABLE_CHUNK_NOT_DELETED, EntityType } from "../../../api_common/generic_types/chunk";
import { Customer } from "../../../api_common/generic_types/customer";
import { EWebdavUserPrivilege, Vcard, WebdavSResourceType } from "../../../api_common/generic_types/vcard";
import { UserPermission } from "../../../api_common/permission_types";
import { ApiModuleAuthorized } from "../../api_module";
import { SqlUpdate } from "../../framework/sqlite_database";
import { WebdavSAddressBook, WebdavSContact, WebdavSPrincipal, WebdavSResource } from "../../framework/webdav/elements/storage_elements";
import { WebdavHref } from "../../framework/webdav/elements/xml/webdav_xmlelements";
import { VCard3, VCard3AdrType, VCard3Tel, VCard3TelType } from "../../framework/webdav/vcard";
import { WebdavEntityStorage } from "../../framework/webdav/webdav_entity_storage";
import { WebdavMemoryStorage } from "../../framework/webdav/webdav_memory_storage";
import { WebDAVServer } from "../../framework/webdav/webdav_server";
import { WebdavStorageController } from "../../framework/webdav/webdav_storage_controller";
import { ApiModuleEntities } from "../entities/api_entities";
const config = require('config');

export class ApiModuleCarddav extends ApiModuleAuthorized {

    private vcardList: Vcard[] = [];
    private deletedVcards: Map<string, number> = new Map();

    modname(): string {
        return "carddav";
    }

    async initialize() {
        let vcardsStored = await this.sqlReadAll(undefined);
        for (let vcard of vcardsStored) {
            if (vcard.deleted == DELETABLE_CHUNK_NOT_DELETED) {
                this.vcardList.push(vcard);
            } else {
                this.deletedVcards.set(vcard.commonId, vcard.deleted);
            }
        }
    }

    permissionRequired(): UserPermission | undefined {
        return undefined;
    }

    registerEndpoints(): void {
    }

    getVcardList() {
        return this.vcardList;
    }
    
    getDeletedList() {
        return this.deletedVcards;
    }

    protected sqliteTableCreate(): SqlUpdate[] | undefined {
        return [{
            params: [],
            update: "CREATE TABLE IF NOT EXISTS vcards (\
                    uid CHAR(64) PRIMARY KEY, \
                    vcard TEXT NOT NULL, \
                    changed DATETIME NOT NULL, \
                    deleted DATETIME NOT NULL, \
                    entityType CHAR(32) NOT NULL, \
                    principalUsername CHAR(64), \
                    principalPassword CHAR(64), \
                    displayName CHAR(128), \
                    acl TEXT, \
                    internalType CHAR(32), \
                    addressbookHome TEXT \
                );"
        }]
    }

    async sqlReadAll(commonId: string|undefined): Promise<Vcard[]> {
        return new Promise<Vcard[]>(async (res, rej) => {
            try {
                function aclFromJson(json: any): Map<string, EWebdavUserPrivilege[]> {
                    let map = new Map<string, EWebdavUserPrivilege[]>();
                    for (let [principal, permissions] of Object.entries(json)) {
                        let permList = (permissions as Array<keyof typeof EWebdavUserPrivilege>).map(perm => EWebdavUserPrivilege[perm]);
                        map.set(principal, permList);
                    }
                    return map;
                }

                let rows = commonId == undefined ? 
                    await this.sqlite().sqlFetchAll("SELECT * FROM vcards;", []) : 
                    await this.sqlite().sqlFetchAll("SELECT * FROM vcards WHERE uid=?;", [commonId]);
                let vcardChunks: Vcard[] = rows.map(row => {
                    return {
                        commonId: (row as any)['uid'],
                        changed: (row as any)['changed'],
                        deleted: (row as any)['deleted'],
                        vcard: (row as any)['vcard'],
                        principalUsername: (row as any)['principalUsername'],
                        principalPassword: (row as any)['principalPassword'],
                        entityType: (((row as any)['entityType']).split(",") as (keyof typeof WebdavSResourceType)[]).map(p => WebdavSResourceType[p]),
                        acl: aclFromJson(JSON.parse((row as any)['acl'] as string)),
                        displayName: (row as any)['displayName'],
                        internalType: (row as any)['internalType'],
                        addressbookHome: (row as any)['addressbookHome']
                    }
                });
                res(vcardChunks);
            } catch (err) {
                rej(err);
            }
        });
    }

    async sqlAddOrModify(chunk: Vcard): Promise<number> {
        return new Promise<number>(async (res, rej) => {

            function jsonFromAcl(acl: Map<string, EWebdavUserPrivilege[]>): string {
                return JSON.stringify(acl);
            }

            try {
                let deleted = 0;
                await this.sqlite().sqlUpdate({
                    params: [chunk.commonId, chunk.changed, deleted, chunk.vcard, chunk.entityType.join(','), chunk.principalUsername, chunk.principalPassword, chunk.displayName, chunk.internalType, jsonFromAcl(chunk.acl), chunk.addressbookHome],
                    update: "INSERT OR REPLACE INTO vcards(uid, changed, deleted, vcard, entityType, principalUsername, principalPassword, displayName, internalType, acl, addressbookHome) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
                });
                let row = await this.sqlite().sqlFetchFirst("SELECT last_insert_rowid()", []) as any;
                res(row["last_insert_rowid()"]);
            } catch (err) {
                rej(err);
            }
        });
    }

    async sqlDeleteChunk(commonId: string, deleted: number): Promise<void> {
        return new Promise<void>(async (res, rej) => {
            try {
                await this.sqlite().sqlUpdate({
                    params: [deleted, commonId],
                    update: "UPDATE vcards SET deleted=? WHERE uid=?"
                });

                res();
            } catch (err) {
                rej(err);
            }
        });
    }

    async addOrModifyContact(contact: Vcard) {
        await this.sqlAddOrModify(contact);
        this.vcardList = this.vcardList.filter(v => v.commonId != contact.commonId);
        this.vcardList.push(contact);
    }

    async deleteContact(commonId: string, deleted: number) {
        await this.sqlDeleteChunk(commonId, deleted);
        this.vcardList = this.vcardList.filter(v => v.commonId != commonId);
        this.deletedVcards.set(commonId, deleted);
    }


    carddavContactFromEntity(entity: Customer, carddavAdBook: WebdavSAddressBook) {
        let firstName = "";
        let givenName = "";
        if (entity.givenName.trim() == "" && entity.firstName.includes(" "))
        {
            firstName = entity.firstName.split(" ")[0];
            givenName = entity.firstName.substring(entity.firstName.indexOf(" ") + 1, entity.firstName.length);
        } else {
            firstName = entity.firstName;
            givenName = entity.givenName;
        }

        let telephones: VCard3Tel[] = [];
        if (entity.phone) {
            telephones.push({ number: entity.phone, type: [VCard3TelType.work, VCard3TelType.voice] })
        }
        if (entity.phone2) {
            telephones.push({ number: entity.phone2, type: [VCard3TelType.work, VCard3TelType.voice] })
        }
        if (entity.handy) {
            telephones.push({ number: entity.handy, type: [VCard3TelType.cell, VCard3TelType.voice] })
        }
        if (entity.fax) {
            telephones.push({ number: entity.fax, type: [VCard3TelType.fax] })
        }

        let vcard = VCard3.construct(firstName, givenName, firstName + " " + givenName, telephones, [
            {
                place: entity.place,
                plz: entity.plz+"",
                street: entity.street,
                type: [ VCard3AdrType.home ]
            }
        ], entity.commonId, entity.image, entity.memo, undefined, entity.nonpaying ? "⚠️💸" : "");

        return new WebdavSContact(
            entity.commonId, 
            new WebdavHref(this.carddavPathFromCommonId(entity.commonId, carddavAdBook), WebdavSResourceType.RESOURCE), 
            [WebdavSResourceType.RESOURCE], 
            vcard, 
            undefined,
            entity.changed
        );
    }

    private carddavPathFromCommonId(commonId: string, carddavAdBook: WebdavSAddressBook) {
        return carddavAdBook.resourceUri.path + commonId + ".vcf"; 
    }

    async startTestWebDAV() {
        let carddavApi = getApiModule(ApiModuleCarddav)!;

        // Create directory structure
        // ---- root
        let rootResourceUri = new WebdavHref("/", WebdavSResourceType.COLLECTION);
        // ---- principals
        let principalsCollectionUri = new WebdavHref("/principals/", WebdavSResourceType.COLLECTION);
        let phonePrincipalUri = new WebdavHref("/principals/crddv-mrror-phones/", WebdavSResourceType.PRINCIPAL);
        // ---- address books
        let addressbookCollectionUri = new WebdavHref("/ab/", WebdavSResourceType.COLLECTION);
        let writableAddressBookUri = new WebdavHref("/ab/carddavwr/", WebdavSResourceType.ADDRESS_BOOK);
        let readableAddressBookUri = new WebdavHref("/ab/carddav/", WebdavSResourceType.ADDRESS_BOOK);

        // ---- initialize ACL states
        let ACL_USER_READ_ONLY = new Map([ 
            [phonePrincipalUri, [EWebdavUserPrivilege.READ, EWebdavUserPrivilege.READ]]
        ]);
        let ACL_USER_READ_WRITE_BIND_UNBIND_WRITECONT = new Map([
            [phonePrincipalUri, [EWebdavUserPrivilege.READ, EWebdavUserPrivilege.WRITE, EWebdavUserPrivilege.BIND, EWebdavUserPrivilege.UNBIND, EWebdavUserPrivilege.WRITE_CONTENT]]
        ]);

        // ---- create static webdav resources to register in our webdav server
        let rootResource =                  new WebdavSResource(rootResourceUri, [WebdavSResourceType.COLLECTION], undefined, undefined);
        let principalsCollectionResource =  new WebdavSResource(principalsCollectionUri, [WebdavSResourceType.COLLECTION], undefined, undefined);
        let addressBookHome =               new WebdavSResource(addressbookCollectionUri, [WebdavSResourceType.COLLECTION], undefined, undefined);
        let phonePrincipalResource =        new WebdavSPrincipal(phonePrincipalUri, undefined, config.get("carddav-mirror.USERNAME"), config.get("carddav-mirror.PASSWORD"), undefined, addressbookCollectionUri);
        let writableAddressBookResource =   new WebdavSAddressBook(writableAddressBookUri, undefined, ACL_USER_READ_WRITE_BIND_UNBIND_WRITECONT, "Sonstiges");
        let readonlyAddressBookResource =   new WebdavSAddressBook(readableAddressBookUri,undefined, ACL_USER_READ_ONLY, "Pegasus-Mirror");

        // ---- initialize our storage backend and mount readonly / writable disk backed storage provider
        let storageController = new WebdavStorageController();
        let memoryStore = new WebdavMemoryStorage(rootResource);
        let entityStore = new WebdavEntityStorage(writableAddressBookResource, carddavApi);
        storageController.registerStorageBackend(rootResourceUri, memoryStore);
        storageController.registerStorageBackend(writableAddressBookUri, entityStore);

        // ---- register static resources in storage
        let principals = await storageController.registerResource(memoryStore.rootElement, principalsCollectionResource);
        let phonePrincipal = await storageController.registerResource(principals, phonePrincipalResource);
        let addressBookRoot = await storageController.registerResource(memoryStore.rootElement, addressBookHome);
        let carddavAddrBook = await storageController.registerResource(addressBookRoot, readonlyAddressBookResource);
        let carddavResourceWritable = await storageController.registerResource(addressBookRoot, writableAddressBookResource);

        // ---- read resources from disk storage and register in WRITABLE mount point
        entityStore.initItems();
        
        // ---- read all current customer entities from entites api and register them as readonly resources in our memory backed mount point.
        let moduleEntities = getApiModule<ApiModuleEntities>(ApiModuleEntities);
        let resources = (await moduleEntities!.getCustomerEntries())?.map(entity => this.carddavContactFromEntity(entity, readonlyAddressBookResource));
        let deletedResources = (await moduleEntities!.getDeletedCustomerEntries());

        for (let resource of resources) {
            await storageController.registerResource(carddavAddrBook, resource);
        }
        for (let deleted of deletedResources) {
            await storageController.registerDeletedCustomer(new WebdavHref(this.carddavPathFromCommonId(deleted.commonId, readonlyAddressBookResource), WebdavSResourceType.RESOURCE).path, deleted.deleted);
        }

        // ---- detect changes in the entity api's customer list and write changes to our carddav server.
        let oThis =this;
        moduleEntities?.registerDataObserver({
            async entityAdded(entityType, entity) {
                if (entityType == EntityType.CUSTOMER) {
                    await storageController.registerResource(carddavAddrBook, oThis.carddavContactFromEntity(entity as Customer, readonlyAddressBookResource));
                }
            },
            async entityDeleted(entityType, entity) {
                if (entityType == EntityType.CUSTOMER) {
                    let path = new WebdavHref(oThis.carddavPathFromCommonId(entity.commonId, readonlyAddressBookResource), WebdavSResourceType.RESOURCE);
                    let resource = storageController.getResource(path);
                    if (resource) {
                        await storageController.dropResource(resource, entity.deleted);
                    }
                }
            },
            async entityModified(entityType, entity) {
                if (entityType == EntityType.CUSTOMER) {
                    let path = new WebdavHref(oThis.carddavPathFromCommonId(entity.commonId, readonlyAddressBookResource), WebdavSResourceType.RESOURCE);
                    let resource = storageController.getResource(path);
                    if (resource) {
                        await storageController.dropResource(resource, new Date().getTime());
                        await storageController.registerResource(carddavAddrBook, oThis.carddavContactFromEntity(entity as Customer, readonlyAddressBookResource));
                    }
                }
            },
        });

        new WebDAVServer(storageController);
    }
}