import { DELETABLE_CHUNK_NOT_DELETED, EntityType } from "../../../api_common/generic_types/chunk";
import { EWebdavUserPrivilege, Vcard, WebdavSResourceType } from "../../../api_common/generic_types/vcard";
import { UserPermission } from "../../../api_common/permission_types";
import { ApiModuleAuthorized } from "../../api_module";
import { SqlUpdate } from "../../framework/sqlite_database";
const config = require('config');

export class ApiModuleCarddav extends ApiModuleAuthorized {

    private vcardList: Vcard[] = [];
    private deletedVcards: Map<string, number> = new Map();

    modname(): string {
        return "carddav";
    }

    async initialize() {
        let vcardsStored = await this.sqlReadAll(undefined);
        for (let vcard of vcardsStored) {
            if (vcard.deleted == DELETABLE_CHUNK_NOT_DELETED) {
                this.vcardList.push(vcard);
            } else {
                this.deletedVcards.set(vcard.commonId, vcard.deleted);
            }
        }
    }

    permissionRequired(): UserPermission | undefined {
        return undefined;
    }

    registerEndpoints(): void {
    }

    getVcardList() {
        return this.vcardList;
    }
    
    getDeletedList() {
        return this.deletedVcards;
    }

    protected sqliteTableCreate(): SqlUpdate[] | undefined {
        return [{
            params: [],
            update: "CREATE TABLE IF NOT EXISTS vcards (\
                    uid CHAR(64) PRIMARY KEY, \
                    vcard TEXT NOT NULL, \
                    changed DATETIME NOT NULL, \
                    deleted DATETIME NOT NULL, \
                    entityType CHAR(32) NOT NULL, \
                    principalUsername CHAR(64), \
                    principalPassword CHAR(64), \
                    displayName CHAR(128), \
                    acl TEXT, \
                    internalType CHAR(32) \
                );"
        }]
    }

    async sqlReadAll(commonId: string|undefined): Promise<Vcard[]> {
        return new Promise<Vcard[]>(async (res, rej) => {
            try {
                function aclFromJson(json: any): Map<string, EWebdavUserPrivilege[]> {
                    let map = new Map<string, EWebdavUserPrivilege[]>();
                    for (let [principal, permissions] of Object.entries(json)) {
                        let permList = (permissions as Array<keyof typeof EWebdavUserPrivilege>).map(perm => EWebdavUserPrivilege[perm]);
                        map.set(principal, permList);
                    }
                    return map;
                }

                let rows = commonId == undefined ? 
                    await this.sqlite().sqlFetchAll("SELECT * FROM vcards;", []) : 
                    await this.sqlite().sqlFetchAll("SELECT * FROM vcards WHERE uid=?;", [commonId]);
                let vcardChunks: Vcard[] = rows.map(row => {
                    return {
                        commonId: (row as any)['uid'],
                        changed: (row as any)['changed'],
                        deleted: (row as any)['deleted'],
                        vcard: (row as any)['vcard'],
                        principalUsername: (row as any)['principalUsername'],
                        principalPassword: (row as any)['principalPassword'],
                        entityType: (((row as any)['entityType']).split(",") as (keyof typeof WebdavSResourceType)[]).map(p => WebdavSResourceType[p]),
                        acl: aclFromJson(JSON.parse((row as any)['acl'] as string)),
                        displayName: (row as any)['displayName'],
                        internalType: (row as any)['internalType']
                    }
                });
                res(vcardChunks);
            } catch (err) {
                rej(err);
            }
        });
    }

    async sqlAddOrModify(chunk: Vcard): Promise<number> {
        return new Promise<number>(async (res, rej) => {

            function jsonFromAcl(acl: Map<string, EWebdavUserPrivilege[]>): string {
                return JSON.stringify(acl);
            }

            try {
                let deleted = 0;
                await this.sqlite().sqlUpdate({
                    params: [chunk.commonId, chunk.changed, deleted, chunk.vcard, chunk.entityType.join(','), chunk.principalUsername, chunk.principalPassword, chunk.displayName, chunk.internalType, jsonFromAcl(chunk.acl)],
                    update: "INSERT OR REPLACE INTO vcards(uid, changed, deleted, vcard, entityType, principalUsername, principalPassword, displayName, internalType, acl) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
                });
                let row = await this.sqlite().sqlFetchFirst("SELECT last_insert_rowid()", []) as any;
                res(row["last_insert_rowid()"]);
            } catch (err) {
                rej(err);
            }
        });
    }

    async sqlDeleteChunk(commonId: string, deleted: number): Promise<void> {
        return new Promise<void>(async (res, rej) => {
            try {
                await this.sqlite().sqlUpdate({
                    params: [deleted, commonId],
                    update: "UPDATE vcards SET deleted=? WHERE uid=?"
                });

                res();
            } catch (err) {
                rej(err);
            }
        });
    }

    async addOrModifyContact(contact: Vcard) {
        await this.sqlAddOrModify(contact);
        this.vcardList = this.vcardList.filter(v => v.commonId != contact.commonId);
        this.vcardList.push(contact);
    }

    async deleteContact(commonId: string, deleted: number) {
        await this.sqlDeleteChunk(commonId, deleted);
        this.vcardList = this.vcardList.filter(v => v.commonId != commonId);
        this.deletedVcards.set(commonId, deleted);
    }
}