import { WebdavSResource } from "./elements/storage_elements";
import { IWebdavStorageDirty } from "./webdav_storage_controller";

export interface WebdavStorageInterface {
    registerMarkDirtyCallback(callback: IWebdavStorageDirty): void;
    registerResource(resource: WebdavSResource): Promise<void>;
    registerDeletedCustomer(resource: string, deleted: number): Promise<void>;
    dropResource(resourcePath: string, deletedTime: number): Promise<void>;
    get resourcesList(): Map<string, WebdavSResource>;
    get deletedResourcesList(): Map<string, number>;
}