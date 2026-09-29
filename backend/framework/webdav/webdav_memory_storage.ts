import { WebdavSAddressBook, WebdavSContact, WebdavSPrincipal, WebdavSResource, WebdavSResourceType } from "./elements/storage_elements";
import { WebdavHref, WebdavPropfindDepth } from "./elements/xml/webdav_xmlelements";

export class WebdavMemoryStorage {

    private resources: Map<string, WebdavSResource> = new Map();
    private deletedContacts: Map<string, number> = new Map();

    public updateSyncTokens(href: WebdavHref, syncToken: number) {
        for (let resource of this.resources.values()) {
            if (resource instanceof WebdavSAddressBook && href.belongsTo(resource.resourceUri)) {
                if (syncToken > resource.syncToken) {
                    resource.syncToken = syncToken;
                }
            }
        }
    }

    public registerResource(resource: WebdavSResource): boolean {
        if(resource.type.includes(WebdavSResourceType.COLLECTION) && !resource.resourceUri.href.endsWith("/")) {
            resource.resourceUri.href += "/";
        }

        if (resource instanceof WebdavSContact && this.deletedContacts.has(resource.resourceUri.href)) {
            this.deletedContacts.delete(resource.resourceUri.href);
        }

        this.resources.set(resource.resourceUri.href, resource);

        if (resource instanceof WebdavSContact) {
            this.updateSyncTokens(resource.resourceUri, resource.changed);
        }
        return true;
    }

    public registerDeletedCustomer(resource: string, deleted: number) {
        this.deletedContacts.set(resource, deleted);
    }

    public getResource(path: WebdavHref): WebdavSResource | undefined {
        return this.resources.has(path.href) ? this.resources.get(path.href) : undefined;
    }

    public resourceExists(path: string): boolean {
        return this.resources.has(path);
    }

    public isPrincipal(path: string): boolean {
        return this.resources.get(path) instanceof WebdavSPrincipal;
    }

    public resolvePrincipalByUsername(username: string): WebdavSPrincipal | undefined {
        for(let [path, value] of this.resources.entries()) {
            if (this.isPrincipal(path)) {
                let principal = value as WebdavSPrincipal;
                if (principal.principalUsername.toLowerCase() == username.toLowerCase()) {
                    return principal;
                }
            }
        }
        return undefined;
    }

    public dropResource(path: string, deleted: number) {
        let resource = this.resources.get(path);
        if (resource) {
            this.resources.delete(path);
            if (resource instanceof WebdavSContact) {
                this.deletedContacts.set(path, deleted);
            }
            this.updateSyncTokens(resource.resourceUri, deleted);
        }
    }

    public getResourceChilds(path: WebdavHref, depth: WebdavPropfindDepth): WebdavSResource[] {
        if (depth == WebdavPropfindDepth.D0) {
            let resource = this.getResource(path);
            return resource ? [resource] : [];
        }

        let childs: WebdavSResource[] = [];
        for(let resource of this.resources.values()) {
            if (resource.belongsTo(path)) {
                childs.push(resource);
            }
        }
        return childs;
    }

    public getSynchronisationChangesAfter(syncStamp: number): {addedOrModified: string[], deleted: string[]} {
        let addedOrModifed = [];
        let deleted = [];
        for (let [uri, res] of this.resources.entries()) {
            if (res instanceof WebdavSContact && res.changed > syncStamp) {
                addedOrModifed.push(uri);
            }
        }
        for (let [uri, stamp] of this.deletedContacts.entries()) {
            if (stamp > syncStamp) {
                deleted.push(uri);
            }
        }

        return { addedOrModified: addedOrModifed, deleted: deleted };
    }
}