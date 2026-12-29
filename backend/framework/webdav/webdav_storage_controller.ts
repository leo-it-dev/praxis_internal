import { Logger } from "winston";
import { EWebdavUserPrivilege, WebdavSResourceType } from "../../../api_common/generic_types/vcard";
import { DAVSyncToken, WebdavSAddressBook, WebdavSContact, WebdavSPrincipal, WebdavSResource } from "./elements/storage_elements";
import { WebdavHref, WebdavPropfindDepth } from "./elements/xml/webdav_xmlelements";
import { WebdavStorageInterface, WebdavTreeElement } from "./webdav_storage_interface";
import * as webdav from "./webdav_server";

export interface IWebdavStorageDirty {
    markSyncTokenDirtyUp(resource: WebdavTreeElement): void;
    markSyncTokenDirtyDown(resource: WebdavTreeElement): void;
}

export class WebdavStorageController implements IWebdavStorageDirty {

    private logger: Logger;
    constructor(private _logger: Logger|undefined) {
        if (_logger === undefined) {
            this.logger = new Logger();
        } else {
            this.logger = _logger;
        }
    }

    private backendStorage: Map<WebdavHref, WebdavStorageInterface> = new Map();

    public registerStorageBackend(addressBookPath: WebdavHref, backend: WebdavStorageInterface) {
        this.backendStorage.set(addressBookPath, backend);
        backend.registerMarkDirtyCallback(this);
        this.logger.info("WebDAV server registered new storage mount point", {path: addressBookPath.path, backendType: backend.constructor.name});
    }

    public traverse(tree: WebdavTreeElement, startDir: WebdavHref, out: Map<string, WebdavTreeElement>, depth: WebdavPropfindDepth, currentDepth: number) {
        // we may have the same storage provider for multiple address books.
        // Therefore the storage provider may have a structure like this:
        // /ab/
        // |- /ab/book1/
        // |- /ab/book2/
        // We would then traverse from /ab/ as this is the root element of the storage provider, though we only want the contacts from /ab/book1/
        // in that case set startDir to /ab/book1/, so elements above or elements that are siblings to that book are ignored.
        // Only child elements of startDir are added to the traverse results.

        if (tree.resource.resourceUri.belongsTo(startDir)) {
            out.set(tree.resource.resourceUri.path, tree);
        }
        if (depth == WebdavPropfindDepth.DINFINITY || (depth == WebdavPropfindDepth.D1 && currentDepth < 1)) {
            for(let child of tree.childs) {
                this.traverse(child, startDir, out, depth, currentDepth + 1);
            }
        }
    }

    private getResources(mountSearch: WebdavHref): Map<string, WebdavTreeElement> {
        let storage = this.getStorage(mountSearch);
        let resources = new Map<string, WebdavTreeElement>();
        this.traverse(storage.rootElement, mountSearch, resources, WebdavPropfindDepth.DINFINITY, 0);
        return resources;
    }

    private getDeletedContacts(mountSearch: WebdavHref): Map<string, number> {
        let storage = this.getStorage(mountSearch);
        let resources = new Map([...Array.from(storage.deletedResourcesList.entries())
            .filter(deleted => new WebdavHref(deleted[0]).belongsTo(mountSearch))])
        return resources;
    }

    private getStorage(path: WebdavHref): WebdavStorageInterface {
        let deepestMountPointLength = 0;
        let deepestMountPointStorage = undefined;
        for(let [mountPoint, store] of this.backendStorage.entries()) {
            if (path.belongsTo(mountPoint)) {
                let mountPointDepth = mountPoint.path.split("/").length;
                if (mountPointDepth > deepestMountPointLength) {
                    deepestMountPointStorage = store;
                    deepestMountPointLength = mountPointDepth;
                }
            }
        }
        if (deepestMountPointStorage) {
            return deepestMountPointStorage;
        }

        throw new Error("No mounted store for requested path found: " + path.path);
    }

    private updateSyncTokens(resource: WebdavTreeElement, syncToken: number) {
        while(!(resource.resource instanceof WebdavSAddressBook) && resource.parent) {
            resource = resource.parent;
        }
        if (resource.resource instanceof WebdavSAddressBook) {
            if (syncToken > resource.resource.getSyncToken()) {
                resource.resource.updateSyncToken(syncToken);
            }
        }
        this.logger.info("WebDAV server detected change in data, forced sync token update!", {origin: resource.resource.resourceUri.path, newToken: syncToken});
    }

    private traverseChildsFindNewestChange(tree: WebdavTreeElement, newestChange: number): number {
        for (let child of tree.childs) {
            newestChange = Math.max(newestChange, this.traverseChildsFindNewestChange(child, newestChange));
        }
        if (tree.resource instanceof WebdavSContact) {
            newestChange = Math.max(newestChange, tree.resource.changed);
        }
        return newestChange;
    }

    private findNewestSyncNumber(treeTop: WebdavTreeElement) {
        let newestChange = this.traverseChildsFindNewestChange(treeTop, 0);

        let newestDelete = 0;
        for (let deleteStamp of this.getDeletedContacts(treeTop.resource.resourceUri).values()) {
            newestDelete = Math.max(newestDelete, deleteStamp);
        }
        return Math.max(newestChange, newestDelete);
    }

    public async registerResource(parent: WebdavTreeElement, resource: WebdavSResource, inhibitLog: boolean = false): Promise<WebdavTreeElement> {
        let storage = this.getStorage(resource.resourceUri);

        let treeElement: WebdavTreeElement = {
            childs: [],
            parent: parent,
            resource: resource
        };

        await storage.registerResource(parent, treeElement);

        if (resource instanceof WebdavSContact) {
            this.updateSyncTokens(treeElement, resource.changed);
        }
        if (!inhibitLog) {
            this.logger.info("WebDAV server registered new resource!", {path: resource.resourceUri.path, resourceType: resource.type.join(",")});
        }
        return treeElement;
    }

    public async registerResourcesBulk(parent: WebdavTreeElement, resources: WebdavSResource[]): Promise<void> {
        if (resources.length == 0) {
            return;
        }
        for (let resource of resources) {
            await this.registerResource(parent, resource, true);
        }
        this.logger.info("WebDAV server registered new resources!", {parent: parent.resource.resourceUri.path, count: resources.length, firstResourceType: resources[0].type.join(",")});
    }
    
    public async registerDeletedCustomer(resource: string, deleted: number, inhibitLog: boolean = false) {
        let storage = this.getStorage(new WebdavHref(resource, WebdavSResourceType.RESOURCE));
        await storage.registerDeletedCustomer(resource, deleted);
        if (!inhibitLog) {
            this.logger.info("WebDAV server registered deleted resource!", {path: resource, deletedToken: deleted});
        }
    }

    public async registerDeletedCustomersBulk(resources: {resource: string, deleted: number}[]) {
        if (resources.length == 0) {
            return;
        }
        for (let resource of resources) {
            await this.registerDeletedCustomer(resource.resource, resource.deleted, true);
        }
        this.logger.info("WebDAV server registered multiple deleted resources!", {count: resources.length, firstItem: resources[0].resource, firstDeleteTime: resources[0].deleted});
    }

    public getResource(path: WebdavHref): WebdavTreeElement | undefined {
        return this.getResources(path).get(path.path);
    }

    public resourceExists(path: string): boolean {
        return this.getResources(new WebdavHref(path, undefined)).has(path);
    }

    public resolvePrincipalByUsername(username: string): WebdavSPrincipal | undefined {
        // search all storage locations for our principal.
        for (let storage of this.backendStorage.values()) {
            for(let [path, value] of this.getResources(storage.rootElement.resource.resourceUri).entries()) {
                if (value.resource instanceof WebdavSPrincipal) {
                    if (value.resource.principalUsername.toLowerCase() == username.toLowerCase()) {
                        return value.resource;
                    }
                }
            }
        }
        return undefined;
    }

    public async dropResource(resource: WebdavTreeElement, deleted: number) {
        let storage = this.getStorage(resource.resource.resourceUri);
        await storage.dropResource(resource, deleted);
        if (resource.resource instanceof WebdavSContact) {
            await storage.registerDeletedCustomer(resource.resource.resourceUri.path, deleted);
        }
        this.updateSyncTokens(resource, deleted);
        this.logger.info("WebDAV server dropped resource!", {path: resource.resource.resourceUri.path, deletedToken: deleted});
    }

    public getSynchronisationChangesAfter(addressBook: WebdavSAddressBook, syncStamp: DAVSyncToken): {addedOrModified: WebdavTreeElement[], deleted: string[]} {
        let resources = this.getResources(addressBook.resourceUri);
        let deletedContacts = this.getDeletedContacts(addressBook.resourceUri);

        let addedOrModifed: WebdavTreeElement[] = [];
        let deleted = [];
        for (let [uri, tree] of resources.entries()) {
            if (tree.resource instanceof WebdavSContact && tree.resource.changed > syncStamp.change || webdav.FORCE_UPDATE_COUNTER > syncStamp.forceUpdateCounter) {
                addedOrModifed.push(tree);
            }
        }
        for (let [uri, stamp] of deletedContacts.entries()) {
            if (stamp > syncStamp.change || webdav.FORCE_UPDATE_COUNTER > syncStamp.forceUpdateCounter) {
                deleted.push(uri);
            }
        }

        return { addedOrModified: addedOrModifed, deleted: deleted };
    }

    public evaluateEffectiveACLOnResource(resource: WebdavTreeElement, principal: WebdavSPrincipal): EWebdavUserPrivilege[] {
        // TODO: This is a VERY basic implementation that get's our needs implemented.
        // Maybe implement more features in the future that actually comply with the RFC.
        // TODO: inheritance, deny, all privilege, group membership...
        // TODO: Restructure resources to be a tree structure. Then we could just traverse the tree upwards.

        let currentResource: WebdavTreeElement | undefined = resource;

        let accumACL = [EWebdavUserPrivilege.READ, 
                        EWebdavUserPrivilege.WRITE, 
                        EWebdavUserPrivilege.WRITE_PROPERTIES, 
                        EWebdavUserPrivilege.WRITE_CONTENT,
                        EWebdavUserPrivilege.UNLOCK,
                        EWebdavUserPrivilege.READ_ACL, 
                        EWebdavUserPrivilege.READ_CURRENT_USER_PRIVILEGE_SET, 
                        EWebdavUserPrivilege.WRITE_ACL, 
                        EWebdavUserPrivilege.BIND, 
                        EWebdavUserPrivilege.UNBIND, 
        ];

        do {
            let currResourceACL: EWebdavUserPrivilege[]|undefined = undefined;
            if (currentResource.resource.acl) {
                for (let [princPath, perm] of currentResource.resource.acl) {
                    if (princPath.path == principal.resourceUri.path) {
                        currResourceACL = perm;
                    }
                }
            }
            if (currResourceACL) {
                accumACL = accumACL.filter(priv => currResourceACL.includes(priv))
            }
        }
        while ((currentResource = currentResource.parent) != undefined);

        if (!resource.resource.type.includes(WebdavSResourceType.COLLECTION)) {
            accumACL = accumACL.filter(priv => 
                ![EWebdavUserPrivilege.BIND, EWebdavUserPrivilege.UNBIND].includes(priv),
            )
        }

        return accumACL;
    }

    markSyncTokenDirtyUp(resource: WebdavTreeElement): void {
        let addressBook: WebdavTreeElement | undefined = resource;
        while(addressBook && !(addressBook.resource instanceof WebdavSAddressBook)) {
            addressBook = addressBook.parent;
        }
        if (addressBook) {
            let newestChange = this.findNewestSyncNumber(addressBook);
            (addressBook.resource as WebdavSAddressBook).updateSyncToken(newestChange);
        }
    }

    markSyncTokenDirtyDown(resource: WebdavTreeElement): void {
        for (let child of resource.childs) {
            this.markSyncTokenDirtyDown(child);
            if (child.resource instanceof WebdavSAddressBook) {
                let newestChange = this.findNewestSyncNumber(child);
                (child.resource as WebdavSAddressBook).updateSyncToken(newestChange);
            }
        }
    }
}