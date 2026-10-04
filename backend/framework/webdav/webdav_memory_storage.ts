import { WebdavSContact, WebdavSResource } from "./elements/storage_elements";
import { IWebdavStorageDirty } from "./webdav_storage_controller";
import { WebdavStorageInterface } from "./webdav_storage_interface";

export class WebdavMemoryStorage implements WebdavStorageInterface {

    private resources: Map<string, WebdavSResource> = new Map();
    private deletedContacts: Map<string, number> = new Map();

    get deletedResourcesList(): Map<string, number> {
        return this.deletedContacts;
    }
    get resourcesList(): Map<string, WebdavSResource> {
        return this.resources;
    }
    registerDeletedCustomer(resource: string, deleted: number): Promise<void> {
        this.deletedContacts.set(resource, deleted);
        return Promise.resolve();
    }
    registerResource(resource: WebdavSResource): Promise<void> {
        if (resource instanceof WebdavSContact && this.deletedContacts.has(resource.resourceUri.path)) {
            this.deletedContacts.delete(resource.resourceUri.path);
        }
        this.resources.set(resource.resourceUri.path, resource);
        return Promise.resolve();
    }
    dropResource(resourcePath: string, deletedTime: number): Promise<void> {
        this.resources.delete(resourcePath);
        return Promise.resolve();
    }
    
    registerMarkDirtyCallback(callback: IWebdavStorageDirty): void {} // unused as this storage is completely stored by the storage controller, no external changes possible
}