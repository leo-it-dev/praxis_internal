import { WebdavSResource } from "./elements/storage_elements";
import { IWebdavStorageDirty } from "./webdav_storage_controller";

export type WebdavTreeElement = {
    resource: WebdavSResource,
    childs: WebdavTreeElement[],
    parent: WebdavTreeElement | undefined
}

export interface WebdavStorageInterface {
    registerMarkDirtyCallback(callback: IWebdavStorageDirty): void;
    registerResource(parent: WebdavTreeElement, child: WebdavTreeElement): Promise<void>;
    registerDeletedCustomer(resource: string, deleted: number): Promise<void>;
    dropResource(resource: WebdavTreeElement, deletedTime: number): Promise<void>;
    get rootElement(): WebdavTreeElement;
    get deletedResourcesList(): Map<string, number>;
}