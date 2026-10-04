import { CombinedEntity, DeletableChunk, EntityType } from "../../../api_common/generic_types/chunk";
import { EWebdavUserPrivilege, Vcard } from "../../../api_common/generic_types/vcard";
import { ApiModuleCarddav } from "../../modules/carddav/api_carddav";
import { ApiModuleEntities, IEntityUpdate } from "../../modules/entities/api_entities";
import { WebdavSAddressBook, WebdavSContact, WebdavSPrincipal, WebdavSResource } from "./elements/storage_elements";
import { WebdavHref } from "./elements/xml/webdav_xmlelements";
import { VCard3 } from "./vcard";
import { IWebdavStorageDirty } from "./webdav_storage_controller";
import { WebdavStorageInterface } from "./webdav_storage_interface";

export class WebdavEntityStorage implements WebdavStorageInterface {

    private resources: Map<string, WebdavSResource> = new Map();
    private deletedContacts: Map<string, number> = new Map();
    private storageInterface: IWebdavStorageDirty | undefined = undefined;

    private webdavResourceFromEntity(entity: Vcard): WebdavSResource | undefined {
        if (entity.internalType == "PRINCIPAL") {
            let principal = new WebdavSPrincipal(
                new WebdavHref(entity.commonId), 
                entity.vcard != "" ? new TextEncoder().encode(entity.vcard) : undefined,
                entity.principalUsername, 
                entity.principalPassword, 
                entity.acl.size > 0 ? new Map<WebdavHref, EWebdavUserPrivilege[]>(Array.from(entity.acl.entries()).map(aclEntry => [new WebdavHref(aclEntry[0]), aclEntry[1]])) : undefined
            );
            return principal;
        } else if (entity.internalType == "ADDRESSBOOK") {
            let addressBook = new WebdavSAddressBook(
                new WebdavHref(entity.commonId), 
                entity.vcard != "" ? new TextEncoder().encode(entity.vcard) : undefined,
                entity.acl.size > 0 ? new Map<WebdavHref, EWebdavUserPrivilege[]>(Array.from(entity.acl.entries()).map(aclEntry => [new WebdavHref(aclEntry[0]), aclEntry[1]])) : undefined,
                entity.displayName
            );
            return addressBook;
        } else if (entity.internalType == "CONTACT") {
            let vcard = VCard3.fromString(entity.vcard);
            if (!vcard) return undefined;
            let contact = new WebdavSContact(
                vcard.uid,
                new WebdavHref(entity.commonId),
                entity.entityType, 
                vcard,
                entity.acl.size > 0 ? new Map<WebdavHref, EWebdavUserPrivilege[]>(Array.from(entity.acl.entries()).map(aclEntry => [new WebdavHref(aclEntry[0]), aclEntry[1]])) : undefined,
                entity.changed
            );
            return contact;
        } else if (entity.internalType == "RESOURCE") {
            let resource = new WebdavSResource(
                new WebdavHref(entity.commonId),
                entity.entityType, 
                entity.vcard != "" ? new TextEncoder().encode(entity.vcard) : undefined,
                entity.acl.size > 0 ? new Map<WebdavHref, EWebdavUserPrivilege[]>(Array.from(entity.acl.entries()).map(aclEntry => [new WebdavHref(aclEntry[0]), aclEntry[1]])) : undefined
            );
            return resource;
        } else {
            throw new Error("Trying to convert from storage backend to webdav resource but entity types have no known conversion!: " + entity.entityType.join(','));
        }
    }

    private entityFromWebdavResource(resource: WebdavSResource): Vcard {
        let type = resource.type;
        if (resource instanceof WebdavSPrincipal) {
            let vcard: Vcard = {
                commonId: resource.resourceUri.path,
                vcard: resource.content ? new TextDecoder().decode(resource.content) : "",
                entityType: resource.type,
                principalPassword: resource.principalPassword,
                principalUsername: resource.principalUsername,
                acl: resource.acl ? new Map<string, EWebdavUserPrivilege[]>(Array.from(resource.acl.entries()).map(aclEntry => [aclEntry[0].path, aclEntry[1]])) : new Map(),
                displayName: "",
                changed: 0, // TODO: how to actually handle these??
                deleted: 0, // TODO: how to actually handle these??,
                internalType: "PRINCIPAL"
            }
            return vcard;
        } else if (resource instanceof WebdavSAddressBook) {
            let addressBook: Vcard = {
                commonId: resource.resourceUri.path,
                vcard: resource.content ? new TextDecoder().decode(resource.content) : "",
                entityType: resource.type,
                principalPassword: "",
                principalUsername: "",
                acl: resource.acl ? new Map<string, EWebdavUserPrivilege[]>(Array.from(resource.acl.entries()).map(aclEntry => [aclEntry[0].path, aclEntry[1]])) : new Map(),
                displayName: resource.displayName,
                changed: 0, // TODO: how to actually handle these??
                deleted: 0, // TODO: how to actually handle these??,
                internalType: "ADDRESSBOOK"
            }
            return addressBook;
        } else if (resource instanceof WebdavSContact) {
            let contact: Vcard = {
                commonId: resource.resourceUri.path,
                vcard: resource.content ? new TextDecoder().decode(resource.content) : "",
                entityType: resource.type,
                principalPassword: "",
                principalUsername: "",
                acl: resource.acl ? new Map<string, EWebdavUserPrivilege[]>(Array.from(resource.acl.entries()).map(aclEntry => [aclEntry[0].path, aclEntry[1]])) : new Map(),
                displayName: "",
                changed: resource.changed, // TODO: how to actually handle these??
                deleted: 0, // TODO: how to actually handle these??,
                internalType: "CONTACT"
            }
            return contact;
        } else if (resource instanceof WebdavSResource) {
            let res: Vcard = {
                commonId: resource.resourceUri.path,
                vcard: resource.content ? new TextDecoder().decode(resource.content) : "",
                entityType: resource.type,
                principalPassword: "",
                principalUsername: "",
                acl: resource.acl ? new Map<string, EWebdavUserPrivilege[]>(Array.from(resource.acl.entries()).map(aclEntry => [aclEntry[0].path, aclEntry[1]])) : new Map(),
                displayName: "",
                changed: 0, // TODO: how to actually handle these??
                deleted: 0, // TODO: how to actually handle these??,
                internalType: "RESOURCE"
            }
            return res;
        }
        throw new Error("Trying to convert from storage backend to webdav resource but entity types have no known conversion!: " + type.join(','));
    }

    constructor(private entityStorage: ApiModuleCarddav) {
        let entities = this.entityStorage.getVcardList();
        let deleted = this.entityStorage.getDeletedList();
        this.resources = new Map<string, WebdavSResource>();
        this.deletedContacts = new Map<string, number>();
        for (let entity of entities) {
            let resource = this.webdavResourceFromEntity(entity);
            if (resource) {
                this.resources.set(entity.commonId, resource);
            } else {
                throw new Error("Error building webdav resource from vcard entity: " + entity.commonId + "!");
            }
        }
        this.deletedContacts = deleted;
    }

    get deletedResourcesList(): Map<string, number> {
        return this.deletedContacts;
    }
    get resourcesList(): Map<string, WebdavSResource> {
        return this.resources;
    }

    async registerResource(resource: WebdavSResource): Promise<void> {
        let entity = this.entityFromWebdavResource(resource);
        await this.entityStorage.addOrModifyContact(entity);
        this.resources.set(entity.commonId, resource);
        this.storageInterface?.markSyncTokenDirty(resource);
    }

    async registerDeletedCustomer(commonId: string, deleted: number): Promise<void> {
        // not implemented in storage backed interface.
        // We handle our list of deleted contacts internally through our database, therefore no external service should call this.
    }

    async dropResource(resourcePath: string, deleted: number): Promise<void> {
        let resource = this.resources.get(resourcePath);
        if (resource) {
            await this.entityStorage.deleteContact(resourcePath, deleted);
            this.resources.delete(resourcePath)
            this.deletedContacts.set(resourcePath, deleted);
            this.storageInterface?.markSyncTokenDirty(resource);
        }
    }

    registerMarkDirtyCallback(callback: IWebdavStorageDirty): void {
        this.storageInterface = callback;
    }
}