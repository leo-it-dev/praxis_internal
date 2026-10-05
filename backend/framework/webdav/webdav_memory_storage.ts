import { WebdavSContact, WebdavSResource } from "./elements/storage_elements";
import { IWebdavStorageDirty } from "./webdav_storage_controller";
import { WebdavStorageInterface, WebdavTreeElement } from "./webdav_storage_interface";

export class WebdavMemoryStorage implements WebdavStorageInterface {

    private treeRoot: WebdavTreeElement;
    private deletedContacts: Map<string, number> = new Map();
    private storageInterface: IWebdavStorageDirty | undefined = undefined;

    constructor(private root: WebdavSResource) {
        this.treeRoot = {
            childs: [],
            parent: undefined,
            resource: root
        }
    }

    get deletedResourcesList(): Map<string, number> {
        return this.deletedContacts;
    }
    get rootElement(): WebdavTreeElement {
        return this.treeRoot;
    }
    registerDeletedCustomer(resource: string, deleted: number): Promise<void> {
        this.deletedContacts.set(resource, deleted);
        return Promise.resolve();
    }
    registerResource(parent: WebdavTreeElement, child: WebdavTreeElement): Promise<void> {
        if (child instanceof WebdavSContact && this.deletedContacts.has(child.resourceUri.path)) {
            this.deletedContacts.delete(child.resourceUri.path);
        }
        parent.childs.push(child);
        this.storageInterface?.markSyncTokenDirty(child);
        return Promise.resolve();
    }
    dropResource(resource: WebdavTreeElement, deletedTime: number): Promise<void> {
        if (!resource.parent) {
            return Promise.reject();
        }
        resource.parent.childs = resource.parent?.childs.filter(c => c.resource.resourceUri.path != resource.resource.resourceUri.path);
        this.storageInterface?.markSyncTokenDirty(resource);
        return Promise.resolve();
    }
    
    registerMarkDirtyCallback(callback: IWebdavStorageDirty): void {
        this.storageInterface = callback;
    }
}