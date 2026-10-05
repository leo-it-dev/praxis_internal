import { EWebdavUserPrivilege, WebdavSResourceType } from "../../../api_common/generic_types/vcard";
import { WebdavSAddressBook, WebdavSContact, WebdavSPrincipal, WebdavSResource } from "./elements/storage_elements";
import { WebdavHref, WebdavPropfindDepth } from "./elements/xml/webdav_xmlelements";
import { WebdavStorageInterface } from "./webdav_storage_interface";

export interface IWebdavStorageDirty {
    markSyncTokenDirty(resource: WebdavSResource): void;
}

export class WebdavStorageController implements IWebdavStorageDirty {

    private backendStorage: Map<WebdavHref, WebdavStorageInterface> = new Map();

    public registerStorageBackend(addressBookPath: WebdavHref, backend: WebdavStorageInterface) {
        this.backendStorage.set(addressBookPath, backend);
        backend.registerMarkDirtyCallback(this);
    }

    private getResources(mountSearch: WebdavHref): Map<string, WebdavSResource> {
        let resources = new Map();
        for (let [path, store] of this.backendStorage.entries()) {
            resources = new Map([...Array.from(resources.entries()), ...Array.from(store.resourcesList.entries())])
        }
        return resources;
    }
    private getDeletedContacts(mountSearch: WebdavHref): Map<string, number> {
        let resources = new Map();
        for (let [path, store] of this.backendStorage.entries()) {
            resources = new Map([...Array.from(resources.entries()), ...Array.from(store.deletedResourcesList.entries())])
        }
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

    private updateSyncTokens(href: WebdavHref, syncToken: number) {
        for (let resource of this.getResources(href).values()) {
            if (resource instanceof WebdavSAddressBook && href.belongsTo(resource.resourceUri)) {
                if (syncToken > resource.getSyncToken()) {
                    resource.updateSyncToken(syncToken);
                }
            }
        }
    }

    private findNewestSyncNumber(treeTop: WebdavSResource) {
        let resources = this.getResources(treeTop.resourceUri);
        let deleted = this.getDeletedContacts(treeTop.resourceUri);

        let newestChange = 0;
        for (let resource of resources.values()) {
            if (resource instanceof WebdavSContact && resource.resourceUri.belongsTo(treeTop.resourceUri)) {
                newestChange = Math.max(newestChange, resource.changed);
            }
        }

        let newestDelete = 0;
        for (let deleteStamp of deleted.values()) {
            newestDelete = Math.max(newestDelete, deleteStamp);
        }
        return Math.max(newestChange, newestDelete);
    }
    
    public registerResource(resource: WebdavSResource): boolean {
        let storage = this.getStorage(resource.resourceUri);
 
        if(resource.type.includes(WebdavSResourceType.COLLECTION) && !resource.resourceUri.href.endsWith("/")) {
            resource.resourceUri.href += "/";
        }

        storage.registerResource(resource);

        if (resource instanceof WebdavSContact) {
            this.updateSyncTokens(resource.resourceUri, resource.changed);
        }
        return true;
    }

    public registerDeletedCustomer(resource: string, deleted: number) {
        let storage = this.getStorage(new WebdavHref(resource));
        storage.registerDeletedCustomer(resource, deleted);
    }

    public getResource(path: WebdavHref): WebdavSResource | undefined {
        return this.getResources(path).get(path.path);
    }

    public resourceExists(path: string): boolean {
        return this.getResources(new WebdavHref(path)).has(path);
    }

    public isPrincipal(path: string): boolean {
        return this.getResources(new WebdavHref(path)).get(path) instanceof WebdavSPrincipal;
    }

    public resolvePrincipalByUsername(mountPath: string, username: string): WebdavSPrincipal | undefined {
        for(let [path, value] of this.getResources(new WebdavHref(mountPath)).entries()) {
            if (value instanceof WebdavSPrincipal) {
                if (value.principalUsername.toLowerCase() == username.toLowerCase()) {
                    return value;
                }
            }
        }
        return undefined;
    }

    public async dropResource(path: string, deleted: number) {
        let storage = this.getStorage(new WebdavHref(path));
        let resource = this.getResources(new WebdavHref(path)).get(path);
        if (resource) {
            await storage.dropResource(path, deleted);
            if (resource instanceof WebdavSContact) {
                await storage.registerDeletedCustomer(path, deleted);
            }
            this.updateSyncTokens(resource.resourceUri, deleted);
        }
    }

    public getResourceChilds(path: WebdavHref, depth: WebdavPropfindDepth): WebdavSResource[] {
        let resources = this.getResources(path);
        if (depth == WebdavPropfindDepth.D0) {
            let resource = this.getResource(path);
            return resource ? [resource] : [];
        }

        let childs: WebdavSResource[] = [];
        for(let resource of resources.values()) {
            if ((depth == WebdavPropfindDepth.D1 && (resource.directChildOf(path) || resource.resourceUri.path == path.path)) || (depth == WebdavPropfindDepth.DINFINITY && resource.belongsTo(path))) {
                childs.push(resource);
            }
        }
        return childs;
    }

    public getSynchronisationChangesAfter(addressBook: WebdavSAddressBook, syncStamp: number): {addedOrModified: string[], deleted: string[]} {
        let resources = this.getResources(addressBook.resourceUri);
        let deletedContacts = this.getDeletedContacts(addressBook.resourceUri);

        let addedOrModifed = [];
        let deleted = [];
        for (let [uri, res] of resources.entries()) {
            if (res.resourceUri.belongsTo(addressBook.resourceUri) && res instanceof WebdavSContact && res.changed > syncStamp) {
                addedOrModifed.push(uri);
            }
        }
        for (let [uri, stamp] of deletedContacts.entries()) {
            if (new WebdavHref(uri).belongsTo(addressBook.resourceUri) && stamp > syncStamp) {
                deleted.push(uri);
            }
        }

        return { addedOrModified: addedOrModifed, deleted: deleted };
    }

    public findParent(resource: WebdavHref): WebdavSResource|undefined {
        let rPath = resource.path;
        if (!rPath.endsWith("/")) rPath += "/";
        
        for (let parentResource of this.getResources(resource).values()) {
            let pPath = parentResource.resourceUri.path;
            if (!pPath.endsWith("/")) pPath += "/";
            if (resource.belongsTo(new WebdavHref(pPath)) && rPath.split("/").length == pPath.split("/").length + 1) {
                return parentResource;
            }
        }
        return undefined;
    }

    public evaluateEffectiveACLOnResource(resource: WebdavSResource, principal: WebdavSPrincipal): EWebdavUserPrivilege[] {
        // TODO: This is a VERY basic implementation that get's our needs implemented.
        // Maybe implement more features in the future that actually comply with the RFC.
        // TODO: inheritance, deny, all privilege, group membership...
        // TODO: Restructure resources to be a tree structure. Then we could just traverse the tree upwards.

        let currentResource: WebdavSResource | undefined = resource;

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
            let currResourceACL: EWebdavUserPrivilege[] = [];
            if (currentResource.acl) {
                for (let ac of currentResource.acl) {
                    if (ac[0].path == principal.resourceUri.path) {
                        currResourceACL = ac[1];
                    }
                }
            }
            if (currResourceACL) {
                accumACL = accumACL.filter(priv => currResourceACL.includes(priv))
            }
        }
        while ((currentResource = this.findParent(currentResource.resourceUri)) != undefined);

        return accumACL;
    }

    markSyncTokenDirty(resource: WebdavSResource): void {
        let addressBook: WebdavSResource | undefined = resource;
        while(addressBook && !(addressBook instanceof WebdavSAddressBook)) {
            addressBook = this.findParent(addressBook.resourceUri);
        }
        if (addressBook) {
            let newestChange = this.findNewestSyncNumber(addressBook);
            (addressBook as WebdavSAddressBook).updateSyncToken(newestChange);
        }
    }
}