import { WebdavSPrincipal, WebdavSResource, WebdavSResourceType } from "./elements/storage_elements";
import { WebdavHref, WebdavPropfindDepth } from "./elements/xml/webdav_xmlelements";

export class WebdavMemoryStorage {

    private resources: Map<string, WebdavSResource> = new Map();

    public registerResource(resource: WebdavSResource): boolean {
        if(resource.type.includes(WebdavSResourceType.COLLECTION) && !resource.resourceUri.href.endsWith("/")) {
            resource.resourceUri.href += "/";
        }

        if (this.resources.has(resource.resourceUri.href)) {
            return false;
        }
        this.resources.set(resource.resourceUri.href, resource);
        return true;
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

    public dropResource(path: string): boolean {
        if (this.resources.has(path)) {
            this.resources.delete(path);
            return true;
        }
        return false;
    }

    public replaceStorage(resources: WebdavSResource[]) {
        this.resources = new Map(resources.map(r => [r.resourceUri.href, r]));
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
}