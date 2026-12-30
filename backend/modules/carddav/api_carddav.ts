import { isDeepStrictEqual } from "util";
import { getApiModule } from "../..";
import { ApiInterfaceDropCardIn, ApiInterfaceDropCardOut, ApiInterfaceMoveCard, ApiInterfaceMoveCardOut, ApiInterfacePatchCardIn, ApiInterfacePatchCardOut } from "../../../api_common/api_carddav";
import { DELETABLE_CHUNK_NOT_DELETED, EntityType } from "../../../api_common/generic_types/chunk";
import { Customer } from "../../../api_common/generic_types/customer";
import { EMPTY_VCARD, EWebdavUserPrivilege, Vcard, WebdavSResourceType } from "../../../api_common/generic_types/vcard";
import { UserPermission } from "../../../api_common/permission_types";
import { VCard3, VCard3AdrType, VCard3Tel, VCard3TelType } from "../../../api_common/webdav/vcard3";
import { ApiModuleAuthorized } from "../../api_module";
import { SqlUpdate } from "../../framework/sqlite_database";
import { WebdavSAddressBook, WebdavSContact, WebdavSPrincipal, WebdavSResource } from "../../framework/webdav/elements/storage_elements";
import { WebdavHref } from "../../framework/webdav/elements/xml/webdav_xmlelements";
import { WebdavEntityStorage } from "../../framework/webdav/webdav_entity_storage";
import { WebdavMemoryStorage } from "../../framework/webdav/webdav_memory_storage";
import { WebDAVServer } from "../../framework/webdav/webdav_server";
import { WebdavStorageController } from "../../framework/webdav/webdav_storage_controller";
import { ApiModuleEntities } from "../entities/api_entities";
import { CarddavCustomerDatabase } from "../entities/entity_databases";
import { Patient } from "../../../api_common/generic_types/patient";
const config = require('config');

const emojiAnimalTypeLookup: Record<string, string> = {
    "Alpaka": "🦙",
    "Esel": "🫏",
    "Gockel": "🐔",
    "Hamster": "🐹",
    "Hase": "🐇",
    "Huhn": "🐔",
    "Hund": "🦮",
    "Hündin": "🐕‍🦺",
    "Kaninchen": "🐰",
    "Kater": "😼",
    "Katze": "😽",
    "Katzer": "😽",
    "Meerschweinchen": "🐹",
    "Pferd": "🐎",
    "Pony": "🐴",
    "Schildkröte": "🐢",
    "Stubenvogel": "🐦",
    "_default": "🔳"
}

const customerGroupLookup: Record<string, string> = {
    "A": "Andere",
    "K": "Kleintier",
    "P": "Pferd",
    "R": "Rind",
    "S": "Schwein",
}

export class ApiModuleCarddav extends ApiModuleAuthorized {

    private vcardList: Vcard[] = [];
    private deletedVcards: Map<string, number> = new Map();
    private entitiesApi: ApiModuleEntities | undefined;
    private webdavServer!: WebDAVServer;

    modname(): string {
        return "carddav";
    }

    async initialize() {
        this.entitiesApi = getApiModule(ApiModuleEntities);
        if (!this.entitiesApi) {
            throw new Error("Error resolving entities module during carddav initialization!");
        }

        let vcardsStored = await this.sqlReadAll(undefined);
        for (let vcard of vcardsStored) {
            if (vcard.deleted == DELETABLE_CHUNK_NOT_DELETED) {
                this.vcardList.push(vcard);
            } else {
                this.deletedVcards.set(vcard.commonId, vcard.deleted);
            }
        }
    }

    async allModulesInitialized(): Promise<void> {
        this.webdavServer = await this.startContactCardDavServer();
        await this.entitiesApi!.pushDatabaseChangeNotification(CarddavCustomerDatabase);
    }

    permissionRequired(): UserPermission | undefined {
        return UserPermission.CARDDAV_ALTER;
    }

    registerEndpoints(): void {
        this.postJson<ApiInterfaceDropCardIn, ApiInterfaceDropCardOut>("drop-card", async (req, user) => {
            let card = req.body.vcard;
            try {
                let localVcard = this.vcardList.find(locEntity => locEntity.commonId == card.commonId);
                let vcardEntity = this.webdavServer.getStorageController().getResource(new WebdavHref(localVcard?.commonId, WebdavSResourceType.RESOURCE));

                if (!localVcard || !vcardEntity || !(vcardEntity.resource instanceof WebdavSContact)) {
                    return { error: "Vcard to delete does not exist with given commonId!", responseObject: undefined, statusCode: 400};
                }
                if (localVcard.changed != card.changed && !req.body.forcePush) {
                    let localBusinessEqualityCheck = {...localVcard};
                    localBusinessEqualityCheck.changed = card.changed;
                    if(!isDeepStrictEqual(localBusinessEqualityCheck, card)) {
                        return { error: undefined, responseObject: {mergeConflict: true, requestInvalidated: false, cardReadback: localVcard}, statusCode: 200};
                    }
                }

                await this.webdavServer.getStorageController().dropResource(vcardEntity, new Date().getTime());
                this.logger().info("Successfully dropped contact from database!", {contact: card});
                return { error: undefined, responseObject: {cardReadback: card, mergeConflict: false, requestInvalidated: false}, statusCode: 200};
            } catch(err) {
                this.logger().error("Error dropping contact from database!", {contact: card, error: err});
                return { error: "Error dropping contact!", responseObject: undefined, statusCode: 500};
            }
        });
        this.postJson<ApiInterfaceMoveCard, ApiInterfaceMoveCardOut>("move-card", async (req, user) => {
            let card = req.body.vcard;
            try {
                let localVcard = this.vcardList.find(locEntity => locEntity.commonId == card.commonId);
                let localAddressbook = this.vcardList.find(locEnt => locEnt.commonId == card._moveToDifferentAddressBook?.commonId || "");

                let vcardEntity = localVcard ? this.webdavServer.getStorageController().getResource(new WebdavHref(localVcard?.commonId, WebdavSResourceType.RESOURCE)) : undefined;
                let parentEntity = localAddressbook ? this.webdavServer.getStorageController().getResource(new WebdavHref(localAddressbook?.commonId, WebdavSResourceType.ADDRESS_BOOK)) : undefined;
                
                if (!localVcard || !localAddressbook || !vcardEntity || !parentEntity || vcardEntity.parent === undefined || !(vcardEntity.resource instanceof WebdavSContact) || !(parentEntity.resource instanceof WebdavSAddressBook)) {
                    return { error: "Vcard to move between address books does not exist with given commonId or invalid target address book!", responseObject: {
                        mergeConflict: false,
                        requestInvalidated: true,
                        newCard: EMPTY_VCARD,
                        oldCard: EMPTY_VCARD
                    }, statusCode: 200};
                }

                // there is no "merge conflict" when moving a card. Either the card still exists at given place and it can be moved or the card has been moved
                // previously and does not exist at given place anymore. Both results are valid, no merge conflict. It just invalidates the users request.

                await this.webdavServer.getStorageController().dropResource(vcardEntity, new Date().getTime());

                // pop old addressbook path from contact and plug new one in!.
                // yes, we ~may~ overwrite another contact like this, but it is actually expected.
                // We expect the uids to be UUIDs, therefore unique. They only stay the same if we move a contact.
                // If a contact is moved twice (between addressbooks) we may encounter a vcard that already existed erlier then got deleted in the moving process on the old address book.
                // In that case we actually want to overwrite that vcard to remove the deletion date and show up on carddav again!
                let vcardName = vcardEntity.resource.resourceUri.path.split("/").pop()!;
                let newVcardCommonId = localAddressbook.commonId + vcardName;

                vcardEntity.resource.changed = new Date().getTime();
                vcardEntity.parent = parentEntity;
                vcardEntity.resource.resourceUri = new WebdavHref(newVcardCommonId, WebdavSResourceType.RESOURCE);
                localVcard.commonId = newVcardCommonId;

                await this.webdavServer.getStorageController().registerResource(
                    vcardEntity.parent,
                    vcardEntity.resource,
                    false
                );

                this.logger().info("Successfully moved contact from one addressbook to another!", {contact: card.commonId, addressbook: localAddressbook.commonId});
                return { error: undefined, responseObject: {oldCard: card, newCard: localVcard, mergeConflict: false, requestInvalidated: false}, statusCode: 200};
            } catch(err) {
                this.logger().error("Error moving contact from one addressbook to another!", {contact: card.commonId, addressbook: card._moveToDifferentAddressBook?.commonId, error: err});
                return { error: "Error moving contact contact from one addressbook to another!", responseObject: undefined, statusCode: 500};
            }
        });
        
        this.postJson<ApiInterfacePatchCardIn, ApiInterfacePatchCardOut>("patch-card", async (req, user) => {
            let card = req.body.vcard;
            try {
                let localCard = this.vcardList.find(locEntity => locEntity.commonId == card.commonId);
                let vcardEntity = localCard ? this.webdavServer.getStorageController().getResource(new WebdavHref(localCard?.commonId, WebdavSResourceType.RESOURCE)) : undefined;

                if (!localCard || !vcardEntity || vcardEntity.parent === undefined || !(vcardEntity.resource instanceof WebdavSContact) || card.vcard === undefined) {
                    return { error: "Card to patch does not exist with given commonId!", responseObject: undefined, statusCode: 400};
                }

                if (localCard.changed != card.changed && !req.body.forcePush) {
                    let localCardEqualityCheck = {...localCard};
                    localCardEqualityCheck.changed = card.changed;
                    if(!isDeepStrictEqual(localCardEqualityCheck, card)) {
                        return { error: undefined, responseObject: {mergeConflict: true, requestInvalidated: false, cardReadback: localCard}, statusCode: 200};
                    }
                }

                let changeTimestamp = new Date().getTime();
                await this.webdavServer.getStorageController().dropResource(vcardEntity, changeTimestamp);

                let newResource = new WebdavSContact(
                    vcardEntity.resource.uid,
                    vcardEntity.resource.resourceUri,
                    vcardEntity.resource.type,
                    VCard3.reconstructFromSerializedObject(card.vcard, changeTimestamp),
                    vcardEntity.resource.acl,
                    changeTimestamp
                );

                await this.webdavServer.getStorageController().registerResource(
                    vcardEntity.parent,
                    newResource,
                    false
                );

                this.logger().info("Successfully patched vcard!", {contact: card.commonId});
                return { error: undefined, responseObject: {cardReadback: this.vcardList.find(e => e.commonId == card.commonId)!, mergeConflict: false, requestInvalidated: false}, statusCode: 200};
            } catch(err) {
                this.logger().error("Error writing vcard patch to database!", {card: card.commonId, error: err});
                return { error: "Error updating vcard!", responseObject: undefined, statusCode: 500};
            }
        });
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
                        vcard: VCard3.fromString((row as any)['vcard']),
                        principalUsername: (row as any)['principalUsername'],
                        principalPassword: (row as any)['principalPassword'],
                        entityType: (((row as any)['entityType']).split(",") as (keyof typeof WebdavSResourceType)[]).map(p => WebdavSResourceType[p]),
                        acl: aclFromJson(JSON.parse((row as any)['acl'] as string)),
                        displayName: (row as any)['displayName'],
                        internalType: (row as any)['internalType'],
                        addressbookHome: (row as any)['addressbookHome'],
                        _moveToDifferentAddressBook: undefined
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
                    params: [chunk.commonId, chunk.changed, deleted, chunk.vcard?.toString() ?? "", chunk.entityType.join(','), chunk.principalUsername, chunk.principalPassword, chunk.displayName, chunk.internalType, jsonFromAcl(chunk.acl), chunk.addressbookHome],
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
        await this.entitiesApi!.pushDatabaseChangeNotification(CarddavCustomerDatabase);
    }

    async deleteContact(commonId: string, deleted: number) {
        await this.sqlDeleteChunk(commonId, deleted);
        this.vcardList = this.vcardList.filter(v => v.commonId != commonId);
        this.deletedVcards.set(commonId, deleted);
        await this.entitiesApi!.pushDatabaseChangeNotification(CarddavCustomerDatabase);
    }

    carddavContactFromEntity(entity: Customer, patients: Patient[], carddavAdBook: WebdavSAddressBook) {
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

        let memo = (entity.memo || "") + ((entity.text && entity.memo) ? " " + entity.text : "");

        let customerGroup = customerGroupLookup[entity.customerGroup] || entity.customerGroup;
        let abrnames: Record<string, string> = {
            'Suchbegriff': entity.search,
            'Kundengruppe': customerGroup
        };

        if (memo) {
            abrnames['Notiz'] = memo;
        }

        let patientGroups: Record<string, string[]> = {};
        for (let patient of patients.filter(p => !p.dead)) {
            let emoji = patient.patientType in emojiAnimalTypeLookup ? emojiAnimalTypeLookup[patient.patientType] : emojiAnimalTypeLookup['_default'];
            if ((emoji + patient.patientType) in patientGroups) {
                patientGroups[emoji + patient.patientType].push(patient.name);
            } else {
                patientGroups[emoji + patient.patientType] = [patient.search];
            }
        }
        for (let patientType in patientGroups) {
            abrnames[patientType] = patientGroups[patientType].join(', ');
        }


        let vcard = VCard3.construct(firstName, givenName, firstName + " " + givenName, telephones, [
            {
                place: entity.place,
                plz: entity.plz+"",
                street: entity.street,
                type: [ VCard3AdrType.home ]
            }
        ], entity.commonId, entity.changed, entity.image, memo, undefined, (entity.nonpaying ? "⚠️💸 · " : "") + entity.customerGroup, undefined, abrnames);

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

    async startContactCardDavServer(): Promise<WebDAVServer> {
        // Create directory structure
        // ---- root
        let rootResourceUri = new WebdavHref("/", WebdavSResourceType.COLLECTION);
        // ---- principals
        let principalsCollectionUri = new WebdavHref("/principals/", WebdavSResourceType.COLLECTION);
        let phonePrincipalUriPropose = new WebdavHref("/principals/crddv-mrror-phones-chg/", WebdavSResourceType.PRINCIPAL);
        let phonePrincipalUriSource = new WebdavHref("/principals/crddv-mrror-phones-src/", WebdavSResourceType.PRINCIPAL);
        // ---- address books
        let addressbookCollectionUri = new WebdavHref("/ab/", WebdavSResourceType.COLLECTION);

        // important! IOS has no option to select which address book to write modified read-only contacts to.
        // BUT it seems like it selects the first writable address book, ordered in alphabetic by the address book's URL.
        // Therefore as we want to have edited contacts from out read-only addressbook to appear in the first address book 
        // reliably it's URL must be the first based on alphabetic ordering. -> keep /ab/carddavwredit/ the highest in alphabetic ordering.
        let writableAddressBookOthUri    = new WebdavHref("/ab/carddavwroth/", WebdavSResourceType.ADDRESS_BOOK);
        let writableAddressBookVetUri    = new WebdavHref("/ab/carddavwrvet/", WebdavSResourceType.ADDRESS_BOOK);
        let writableAddressBookLabUri    = new WebdavHref("/ab/carddavwrlab/", WebdavSResourceType.ADDRESS_BOOK);
        let writableAddressBookPhaUri    = new WebdavHref("/ab/carddavwrpha/", WebdavSResourceType.ADDRESS_BOOK);
        let readableAddressBookUri = new WebdavHref("/ab/carddav/", WebdavSResourceType.ADDRESS_BOOK);

        let writableAddressBookEditedUri = new WebdavHref("/ab/carddavwredit/", WebdavSResourceType.ADDRESS_BOOK);

        // ---- initialize ACL states
        let ACL_USER_READ_WRITE_BIND_UNBIND_WRITECONT_CHANGE_PROPOSE = new Map([
            [phonePrincipalUriPropose, [EWebdavUserPrivilege.READ, EWebdavUserPrivilege.WRITE, EWebdavUserPrivilege.BIND, EWebdavUserPrivilege.UNBIND, EWebdavUserPrivilege.WRITE_CONTENT]],
            [phonePrincipalUriSource, []],
        ]);
        let ACL_USER_READ_ONLY_SOURCE_CONTACTS = new Map([ 
            [phonePrincipalUriSource, [EWebdavUserPrivilege.READ]],
            [phonePrincipalUriPropose, []],
        ]);
        let ACL_USER_READ_WRITE_BIND_UNBIND_WRITECONT_SOURCE_CONTACTS = new Map([
            [phonePrincipalUriSource, [EWebdavUserPrivilege.READ, EWebdavUserPrivilege.WRITE, EWebdavUserPrivilege.BIND, EWebdavUserPrivilege.UNBIND, EWebdavUserPrivilege.WRITE_CONTENT]],
            [phonePrincipalUriPropose, []],
        ]);

        // ---- create static webdav resources to register in our webdav server
        let rootResource =                  new WebdavSResource(rootResourceUri, [WebdavSResourceType.COLLECTION], undefined, undefined);
        let principalsCollectionResource =  new WebdavSResource(principalsCollectionUri, [WebdavSResourceType.COLLECTION], undefined, undefined);
        let addressBookHome =               new WebdavSResource(addressbookCollectionUri, [WebdavSResourceType.COLLECTION], undefined, undefined);
        let phonePrincipalResourceSource = new WebdavSPrincipal(phonePrincipalUriSource, undefined, config.get("carddav-mirror.USERNAME_SOURCE"), config.get("carddav-mirror.PASSWORD"), undefined, addressbookCollectionUri);
        let phonePrincipalResourceChangeProposal =  new WebdavSPrincipal(phonePrincipalUriPropose, undefined, config.get("carddav-mirror.USERNAME_CHANGE_PROPOSAL"), config.get("carddav-mirror.PASSWORD"), undefined, addressbookCollectionUri);

        // accessable for 'change-proposal' principle
        let writableEditedAddressBookResource = new WebdavSAddressBook(writableAddressBookEditedUri, undefined, ACL_USER_READ_WRITE_BIND_UNBIND_WRITECONT_CHANGE_PROPOSE, "Pegasus-Änderungsanfragen");
        // accessable for 'source' principle
        let readonlyAddressBookResource       = new WebdavSAddressBook(readableAddressBookUri,    undefined, ACL_USER_READ_ONLY_SOURCE_CONTACTS, "Pegasus-Kunden");
        let writableOthAddressBookResource    = new WebdavSAddressBook(writableAddressBookOthUri, undefined, ACL_USER_READ_WRITE_BIND_UNBIND_WRITECONT_SOURCE_CONTACTS, "Sonstiges");
        let writableLabAddressBookResource    = new WebdavSAddressBook(writableAddressBookLabUri, undefined, ACL_USER_READ_WRITE_BIND_UNBIND_WRITECONT_SOURCE_CONTACTS, "Labor");
        let writableVetAddressBookResource    = new WebdavSAddressBook(writableAddressBookVetUri, undefined, ACL_USER_READ_WRITE_BIND_UNBIND_WRITECONT_SOURCE_CONTACTS, "Ärzte");
        let writablePhaAddressBookResource    = new WebdavSAddressBook(writableAddressBookPhaUri, undefined, ACL_USER_READ_WRITE_BIND_UNBIND_WRITECONT_SOURCE_CONTACTS, "Pharmazie");

        // ---- initialize our storage backend and mount readonly root directory structure
        let storageController = new WebdavStorageController(this.logger());
        let memoryStore = new WebdavMemoryStorage(rootResource);
        storageController.registerStorageBackend(rootResourceUri, memoryStore);
        // ---- register readonly static resources in storage
        let principals = await storageController.registerResource(memoryStore.rootElement, principalsCollectionResource);
        let phonePrincipalPeg = await storageController.registerResource(principals, phonePrincipalResourceSource);
        let phonePrincipalOth = await storageController.registerResource(principals, phonePrincipalResourceChangeProposal);
        let addressBookRootMemory = await storageController.registerResource(memoryStore.rootElement, addressBookHome);
        let carddavAddrBook = await storageController.registerResource(addressBookRootMemory, readonlyAddressBookResource);

        // ---- initialize our writable sub-storage backend and mount writable directory structures
        let entityStore = new WebdavEntityStorage(addressBookRootMemory, this);
        storageController.registerStorageBackend(writableAddressBookEditedUri, entityStore);
        storageController.registerStorageBackend(writableAddressBookLabUri,    entityStore);
        storageController.registerStorageBackend(writableAddressBookVetUri,    entityStore);
        storageController.registerStorageBackend(writableAddressBookPhaUri,    entityStore);
        storageController.registerStorageBackend(writableAddressBookOthUri,    entityStore);

        let carddavResourceWritableEdit = await storageController.registerResource(entityStore.rootElement, writableEditedAddressBookResource);
        let carddavResourceWritableVet  = await storageController.registerResource(entityStore.rootElement, writableVetAddressBookResource);
        let carddavResourceWritablePha  = await storageController.registerResource(entityStore.rootElement, writablePhaAddressBookResource);
        let carddavResourceWritableLab  = await storageController.registerResource(entityStore.rootElement, writableLabAddressBookResource);
        let carddavResourceWritableOth  = await storageController.registerResource(entityStore.rootElement, writableOthAddressBookResource);

        // ---- read resources from disk storage and register in WRITABLE mount point
        entityStore.initItems();

        // ---- read all current customer entities from entites api and register them as readonly resources in our memory backed mount point.
        let moduleEntities = getApiModule<ApiModuleEntities>(ApiModuleEntities);
        let allPatients = await moduleEntities!.getPatientEntries();
        let allCustomers = await moduleEntities!.getCustomerEntries();
        let resources = [];
        for (let customer of allCustomers) {
            let patients = allPatients.filter(pat => pat.customerId == customer.commonId);
            resources.push(this.carddavContactFromEntity(customer, patients, readonlyAddressBookResource));
        }
        let deletedResources = (await moduleEntities!.getDeletedCustomerEntries());

        await storageController.registerResourcesBulk(carddavAddrBook, resources);
        await storageController.registerDeletedCustomersBulk(deletedResources.map(r => ({
            resource: new WebdavHref(this.carddavPathFromCommonId(r.commonId, readonlyAddressBookResource), WebdavSResourceType.RESOURCE).path,
            deleted: r.deleted
        })));

        // ---- detect changes in the entity api's customer list and write changes to our carddav server.
        let oThis =this;
        moduleEntities?.registerDataObserver({
            async entityAdded(entityType, entity) {
                if (entityType == EntityType.CUSTOMER) {
                    let allPatients = await moduleEntities!.getPatientEntries();
                    await storageController.registerResource(carddavAddrBook, oThis.carddavContactFromEntity(entity as Customer, allPatients.filter(pat => pat.customerId == entity.commonId), readonlyAddressBookResource));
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
                        let allPatients = await moduleEntities!.getPatientEntries();
                        await storageController.dropResource(resource, new Date().getTime());
                        await storageController.registerResource(carddavAddrBook, oThis.carddavContactFromEntity(entity as Customer, allPatients.filter(pat => pat.customerId == entity.commonId), readonlyAddressBookResource));
                    }
                }
            },
        });

        return new WebDAVServer(storageController, this.logger());
    }
}