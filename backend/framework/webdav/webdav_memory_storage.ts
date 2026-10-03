import { WebdavSAddressBook, WebdavSContact, WebdavSPrincipal, WebdavSResource, WebdavSResourceType } from "./elements/storage_elements";
import { EWebdavUserPrivilege, WebdavHref, WebdavPropfindDepth } from "./elements/xml/webdav_xmlelements";

export class WebdavMemoryStorage {

    private resources: Map<string, WebdavSResource> = new Map();
    private deletedContacts: Map<string, number> = new Map();

    public carddavPathFromCommonId(commonId: string) {
        return "/ab/carddav/" + commonId + ".vcf";
    }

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

        if (resource instanceof WebdavSContact && this.deletedContacts.has(resource.resourceUri.path)) {
            this.deletedContacts.delete(resource.resourceUri.path);
        }

        this.resources.set(resource.resourceUri.path, resource);

        if (resource instanceof WebdavSContact) {
            this.updateSyncTokens(resource.resourceUri, resource.changed);
        }
        return true;
    }

    public registerDeletedCustomer(resource: string, deleted: number) {
        this.deletedContacts.set(resource, deleted);
    }

    public getResource(path: WebdavHref): WebdavSResource | undefined {
        return this.resources.get(path.path);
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
            if ((depth == WebdavPropfindDepth.D1 && resource.directChildOf(path)) || (depth == WebdavPropfindDepth.DINFINITY && resource.belongsTo(path))) {
                childs.push(resource);
            }
        }
        return childs;
    }

    public getSynchronisationChangesAfter(addressBook: WebdavSAddressBook, syncStamp: number): {addedOrModified: string[], deleted: string[]} {
        let addedOrModifed = [];
        let deleted = [];
        for (let [uri, res] of this.resources.entries()) {
            if (res.resourceUri.belongsTo(addressBook.resourceUri) && res instanceof WebdavSContact && res.changed > syncStamp) {
                addedOrModifed.push(uri);
            }
        }
        for (let [uri, stamp] of this.deletedContacts.entries()) {
            if (new WebdavHref(uri).belongsTo(addressBook.resourceUri) && stamp > syncStamp) {
                deleted.push(uri);
            }
        }

        return { addedOrModified: addedOrModifed, deleted: deleted };
    }

    public findParent(resource: WebdavSResource): WebdavSResource|undefined {
        for (let parentResource of this.resources.values()) {
            if (resource.belongsTo(parentResource.resourceUri) && resource.resourceUri.path != parentResource.resourceUri.path) {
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
            let currResourceACL = currentResource.acl?.get(principal);
            if (currResourceACL) {
                accumACL = accumACL.filter(priv => currResourceACL.includes(priv))
            }
        }
        while ((currentResource = this.findParent(currentResource)) != undefined);

        return accumACL;
    }
}