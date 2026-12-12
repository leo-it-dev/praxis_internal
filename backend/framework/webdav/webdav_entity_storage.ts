import { EWebdavUserPrivilege, Vcard, WebdavSResourceType } from "../../../api_common/generic_types/vcard";
import { VCard3 } from "../../../api_common/webdav/vcard3";
import { getLogger } from "../../logger";
import { ApiModuleCarddav } from "../../modules/carddav/api_carddav";
import { WebdavSAddressBook, WebdavSContact, WebdavSPrincipal, WebdavSResource } from "./elements/storage_elements";
import { WebdavHref } from "./elements/xml/webdav_xmlelements";
import { IWebdavStorageDirty } from "./webdav_storage_controller";
import { WebdavStorageInterface, WebdavTreeElement } from "./webdav_storage_interface";

export class WebdavEntityStorage implements WebdavStorageInterface {

    private logger = getLogger("webdav-entity-store");

    private treeRoot: WebdavTreeElement;
    private deletedContacts: Map<string, number> = new Map();
    private storageInterface: IWebdavStorageDirty | undefined = undefined;

    private webdavResourceFromEntity(entity: Vcard): WebdavSResource | undefined {
        if (entity.internalType == "PRINCIPAL") {
            let principal = new WebdavSPrincipal(
                new WebdavHref(entity.commonId, WebdavSResourceType.PRINCIPAL), 
                entity.vcard !== undefined ? new TextEncoder().encode(entity.vcard.toString()) : undefined,
                entity.principalUsername, 
                entity.principalPassword, 
                entity.acl.size > 0 ? new Map<WebdavHref, EWebdavUserPrivilege[]>(Array.from(entity.acl.entries()).map(aclEntry => [new WebdavHref(aclEntry[0], WebdavSResourceType.PRINCIPAL), aclEntry[1]])) : undefined,
                new WebdavHref(entity.addressbookHome, WebdavSResourceType.COLLECTION)
            );
            return principal;
        } else if (entity.internalType == "ADDRESSBOOK") {
            let addressBook = new WebdavSAddressBook(
                new WebdavHref(entity.commonId, WebdavSResourceType.ADDRESS_BOOK), 
                entity.vcard !== undefined ? new TextEncoder().encode(entity.vcard?.toString()) : undefined,
                entity.acl.size > 0 ? new Map<WebdavHref, EWebdavUserPrivilege[]>(Array.from(entity.acl.entries()).map(aclEntry => [new WebdavHref(aclEntry[0], WebdavSResourceType.PRINCIPAL), aclEntry[1]])) : undefined,
                entity.displayName
            );
            return addressBook;
        } else if (entity.internalType == "CONTACT") {
            if (!entity.vcard) return undefined;
            let contact = new WebdavSContact(
                entity.vcard.uid,
                new WebdavHref(entity.commonId, WebdavSResourceType.RESOURCE),
                entity.entityType, 
                entity.vcard,
                entity.acl.size > 0 ? new Map<WebdavHref, EWebdavUserPrivilege[]>(Array.from(entity.acl.entries()).map(aclEntry => [new WebdavHref(aclEntry[0], WebdavSResourceType.PRINCIPAL), aclEntry[1]])) : undefined,
                entity.changed
            );
            return contact;
        } else if (entity.internalType == "RESOURCE") {
            let resource = new WebdavSResource(
                new WebdavHref(entity.commonId, WebdavSResourceType.RESOURCE),
                entity.entityType, 
                entity.vcard != undefined ? new TextEncoder().encode(entity.vcard.toString()) : undefined,
                entity.acl.size > 0 ? new Map<WebdavHref, EWebdavUserPrivilege[]>(Array.from(entity.acl.entries()).map(aclEntry => [new WebdavHref(aclEntry[0], WebdavSResourceType.PRINCIPAL), aclEntry[1]])) : undefined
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
                vcard: resource.content ? VCard3.fromString(new TextDecoder().decode(resource.content)) : undefined,
                entityType: resource.type,
                principalPassword: resource.principalPassword,
                principalUsername: resource.principalUsername,
                acl: resource.acl ? new Map<string, EWebdavUserPrivilege[]>(Array.from(resource.acl.entries()).map(aclEntry => [aclEntry[0].path, aclEntry[1]])) : new Map(),
                displayName: "",
                changed: 0, // TODO: how to actually handle these??
                deleted: 0, // TODO: how to actually handle these??,
                internalType: "PRINCIPAL",
                addressbookHome: resource.addressbookHome.path,
                _moveToDifferentAddressBook: undefined
            }
            return vcard;
        } else if (resource instanceof WebdavSAddressBook) {
            let addressBook: Vcard = {
                commonId: resource.resourceUri.path,
                vcard: resource.content ? VCard3.fromString(new TextDecoder().decode(resource.content)) : undefined,
                entityType: resource.type,
                principalPassword: "",
                principalUsername: "",
                acl: resource.acl ? new Map<string, EWebdavUserPrivilege[]>(Array.from(resource.acl.entries()).map(aclEntry => [aclEntry[0].path, aclEntry[1]])) : new Map(),
                displayName: resource.displayName,
                changed: 0, // TODO: how to actually handle these??
                deleted: 0, // TODO: how to actually handle these??,
                internalType: "ADDRESSBOOK",
                addressbookHome: "",
                _moveToDifferentAddressBook: undefined
            }
            return addressBook;
        } else if (resource instanceof WebdavSContact) {
            let contact: Vcard = {
                commonId: resource.resourceUri.path,
                vcard: resource.content ? VCard3.fromString(new TextDecoder().decode(resource.content)) : undefined,
                entityType: resource.type,
                principalPassword: "",
                principalUsername: "",
                acl: resource.acl ? new Map<string, EWebdavUserPrivilege[]>(Array.from(resource.acl.entries()).map(aclEntry => [aclEntry[0].path, aclEntry[1]])) : new Map(),
                displayName: "",
                changed: resource.changed, // TODO: how to actually handle these??
                deleted: 0, // TODO: how to actually handle these??,
                internalType: "CONTACT",
                addressbookHome: "",
                _moveToDifferentAddressBook: undefined
            }
            return contact;
        } else if (resource instanceof WebdavSResource) {
            let res: Vcard = {
                commonId: resource.resourceUri.path,
                vcard: resource.content ? VCard3.fromString(new TextDecoder().decode(resource.content)) : undefined,
                entityType: resource.type,
                principalPassword: "",
                principalUsername: "",
                acl: resource.acl ? new Map<string, EWebdavUserPrivilege[]>(Array.from(resource.acl.entries()).map(aclEntry => [aclEntry[0].path, aclEntry[1]])) : new Map(),
                displayName: "",
                changed: 0, // TODO: how to actually handle these??
                deleted: 0, // TODO: how to actually handle these??,
                internalType: "RESOURCE",
                addressbookHome: "",
                _moveToDifferentAddressBook: undefined
            }
            return res;
        }
        throw new Error("Trying to convert from storage backend to webdav resource but entity types have no known conversion!: " + type.join(','));
    }

    private findTreeElement(path: string): WebdavTreeElement | undefined {
        if (this.treeRoot.resource.resourceUri.path == path) {
            return this.treeRoot;
        }
        let pathAccum = this.treeRoot.resource.resourceUri.path;
        let currentEntity = this.treeRoot;
        for (let pathPart of path.substring(this.treeRoot.resource.resourceUri.path.length, path.length).split("/")) {
            if (pathPart == "") {
                continue;
            }
            pathAccum += pathPart + "/";

            let child = currentEntity.childs.find(c => c.resource.resourceUri.path == pathAccum);
            if (!child) {
                return undefined;
            }
            currentEntity = child;
        }
        return currentEntity;
    }

    constructor(private root: WebdavSResource | WebdavTreeElement, private entityStorage: ApiModuleCarddav) {
        if (root instanceof WebdavSResource) {
            this.treeRoot = {
                childs: [],
                parent: undefined,
                resource: root
            }
        } else {
            this.treeRoot = root;
        }
    }

    initItems(): void {
        // reconstruct tree structure from flat relational database entries.
        // we sort our entries layer wise. The first items processed are at the root layer, the next are one layer down and so on.
        // this way for each entry to be added we already have created it's parent and can find it in the entry list.
        // the following algorithm is not neccessarily fast, but works and is only run once at startup therefore it should be good enough.

        let entities = this.entityStorage.getVcardList();
        entities.sort((e1, e2) => { // sort in ascending depth -> depth0 (1 element) -> depth1 (x elements) -> depth2 (y elements)
            let c1 = e1.commonId.endsWith("/") ? e1.commonId : e1.commonId + "/";
            let c2 = e2.commonId.endsWith("/") ? e2.commonId : e2.commonId + "/";
            let depth1 = c1.split("/").length;
            let depth2 = c2.split("/").length;
            return depth1 - depth2;
        });

        for (let entity of entities) { // now progressivly build our tree
            if (entity.commonId == this.treeRoot.resource.resourceUri.path) {
                continue;
            }

            let entityPath = entity.commonId.endsWith("/") ? entity.commonId : entity.commonId + "/";
            let entityPathParts = entityPath.split("/");
            let parentPath = entityPathParts.slice(0, entityPathParts.length - 2).join("/") + "/";
            let parentEntity = this.findTreeElement(parentPath);

            // there is a suble edge case:
            // if there are addressbooks mounted under the root element of this storage's root we may already have collections mounted for each of the address books.
            // additionally, each of these addressbooks are stored in sqlite as they are seen as regular entities. Therefore we have to skip elements that already
            // exist under the same path instead of registering it twice
            let entityItself = this.findTreeElement(entity.commonId);
            if (entityItself !== undefined) {
                this.logger.info("Skipping reregistering entity in entity storage! Propably pre-defined mount point!", {mountPath: entity.commonId});
                continue;
            }

            let resource = this.webdavResourceFromEntity(entity);
            if (resource && parentEntity) {
                let treeEl: WebdavTreeElement = {
                    childs: [],
                    parent: parentEntity,
                    resource: resource
                }
                parentEntity.childs.push(treeEl);
            } else {
                throw new Error("Error building webdav resource from vcard entity: " + entity.commonId + "!");
            }
        }
        this.deletedContacts = this.entityStorage.getDeletedList();
        this.storageInterface?.markSyncTokenDirtyDown(this.treeRoot);
    }

    get deletedResourcesList(): Map<string, number> {
        return this.deletedContacts;
    }
    get rootElement(): WebdavTreeElement {
        return this.treeRoot;
    }

    async registerResource(parent: WebdavTreeElement, child: WebdavTreeElement): Promise<void> {
        let entity = this.entityFromWebdavResource(child.resource);
        await this.entityStorage.addOrModifyContact(entity);
        if (child.resource instanceof WebdavSContact && this.deletedContacts.has(child.resource.resourceUri.path)) {
            this.deletedContacts.delete(child.resource.resourceUri.path);
        }
        parent.childs.push(child);
        this.storageInterface?.markSyncTokenDirtyUp(child);
        return Promise.resolve();
    }

    async registerDeletedCustomer(commonId: string, deleted: number): Promise<void> {
        // not implemented in storage backed interface.
        // We handle our list of deleted contacts internally through our database, therefore no external service should call this.
    }

    async dropResource(resource: WebdavTreeElement, deletedTime: number): Promise<void> {
        await this.entityStorage.deleteContact(resource.resource.resourceUri.path, deletedTime);
        if (!resource.parent) {
            return Promise.reject();
        }
        resource.parent.childs = resource.parent?.childs.filter(child => child.resource.resourceUri.path != resource.resource.resourceUri.path);
        this.deletedContacts.set(resource.resource.resourceUri.path, deletedTime);
        this.storageInterface?.markSyncTokenDirtyUp(resource);
    }

    registerMarkDirtyCallback(callback: IWebdavStorageDirty): void {
        this.storageInterface = callback;
    }
}