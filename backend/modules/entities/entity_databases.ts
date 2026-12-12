import { getApiModule } from "../..";
import { IntranetBusinessChunk, MovetaBusinessChunk } from "../../../api_common/generic_types/business";
import { DELETABLE_CHUNK_NOT_DELETED, DeletableChunk } from "../../../api_common/generic_types/chunk";
import { IntranetCustomerChunk, MovetaCustomerChunk } from "../../../api_common/generic_types/customer";
import { DrugVerifiedState, HitDrugChunk, IntranetDrugChunk, MovetaDrugChunk } from "../../../api_common/generic_types/drug";
import { IntranetPatientChunk, MovetaPatientChunk } from "../../../api_common/generic_types/patient";
import { EWebdavUserPrivilege, IntranetVcardChunk, WebdavSResourceType } from "../../../api_common/generic_types/vcard";
import { readBusinessesFromMovetaDB, readCustomersFromMovetaDB, readPatientsFromMovetaDB, readReportableDrugListFromMovetaDB } from "../../framework/moveta/moveta_functions";
import { SQLiteDB } from "../../framework/sqlite_database";
import { ApiModuleCarddav } from "../carddav/api_carddav";
import { readReportableDrugListFromHIT } from "../qs/hit_drug_crawler";
import { ReadOnlyEntityDatabase, WritableHydrationDatabase } from "./entity_database";

export class IntranetSqliteCustomerEntityDatabase extends WritableHydrationDatabase<"intranet", IntranetCustomerChunk> {
    readonly context = "intranet" as const;
    readonly databaseName = "customer" as const;

    constructor(private sqlite: SQLiteDB) {
        super();
    }

    async readAll(commonId: string|undefined): Promise<IntranetCustomerChunk[]> {
        return new Promise<IntranetCustomerChunk[]>(async (res, rej) => {
            try {
                let rows = commonId == undefined ? 
                    await this.sqlite.sqlFetchAll("SELECT * FROM customers;", []) : 
                    await this.sqlite.sqlFetchAll("SELECT * FROM customers WHERE kkenmoveta=?;", [commonId]);
                let customerChunks: IntranetCustomerChunk[] = rows.map(row => {
                    return {
                        commonId: (row as any)['kkenmoveta'],
                        changed: (row as any)['changed'],
                        deleted: (row as any)['deleted'],
                        image: (row as any)['image'],
                        nonpaying: (row as any)['nonpaying'] == 1,
                        altgpsplace: (row as any)['altgpsplace'],
                        altgpsplz: (row as any)['altgpsplz'],
                        altgpsstreet: (row as any)['altgpsstreet'],
                    }
                });
                res(customerChunks);
            } catch (err) {
                rej(err);
            }
        });
    }

    async addOrModify(chunk: IntranetCustomerChunk): Promise<number> {
        return new Promise<number>(async (res, rej) => {
            try {
                chunk.changed = new Date().getTime();
                let deleted = 0;
                await this.sqlite.sqlUpdate({
                    params: [chunk.commonId, chunk.changed, deleted, chunk.image, chunk.nonpaying, chunk.altgpsstreet, chunk.altgpsplz, chunk.altgpsplace],
                    update: "INSERT OR REPLACE INTO customers(kkenmoveta, changed, deleted, image, nonpaying, altgpsstreet, altgpsplz, altgpsplace) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
                });
                let row = await this.sqlite.sqlFetchFirst("SELECT last_insert_rowid()", []) as any;
                res(row["last_insert_rowid()"]);
            } catch (err) {
                rej(err);
            }
        });
    }

    async deleteChunk(chunk: IntranetCustomerChunk): Promise<void> {
        return new Promise<void>(async (res, rej) => {
            try {
                let deleted = new Date().getTime();
                await this.sqlite.sqlUpdate({
                    params: [deleted, chunk.commonId],
                    update: "UPDATE customers SET deleted=? WHERE kkenmoveta=?;"
                });
                res();
            } catch (err) {
                rej(err);
            }
        });
    }

    constructDefaultChunk(commonId: string) {
        return {
            commonId: commonId,
            changed: new Date().getTime(),
            deleted: DELETABLE_CHUNK_NOT_DELETED,
            altgpsplace: null,
            altgpsplz: null,
            altgpsstreet: null,
            image: undefined,
            nonpaying: false
        }
    }
}

export class IntranetSqliteBusinessEntityDatabase extends WritableHydrationDatabase<"intranet", IntranetBusinessChunk> {
    readonly context = "intranet" as const;
    readonly databaseName = "business" as const;

    constructor(private sqlite: SQLiteDB) {
        super();
    }

    async readAll(commonId: string|undefined): Promise<IntranetBusinessChunk[]> {
        return new Promise<IntranetBusinessChunk[]>(async (res, rej) => {
            try {
                let rows = commonId == undefined ? await this.sqlite.sqlFetchAll("SELECT * FROM business;", [])
                                                :  await this.sqlite.sqlFetchAll("SELECT * FROM business WHERE bkenmoveta=?;", [commonId]);
                let businessChunks: IntranetBusinessChunk[] = rows.map(row => {
                    return {
                        commonId: (row as any)['bkenmoveta'],
                        changed: (row as any)['changed'],
                        deleted: (row as any)['deleted'],
                        dummy: ""
                    }
                });
                res(businessChunks);
            } catch (err) {
                rej(err);
            }
        });
    }

    async addOrModify(chunk: IntranetBusinessChunk): Promise<number> {
        return new Promise<number>(async (res, rej) => {
            try {
                chunk.changed = new Date().getTime();
                let deleted = 0;
                await this.sqlite.sqlUpdate({
                    params: [chunk.commonId, chunk.changed, deleted],
                    update: "INSERT OR REPLACE INTO business(bkenmoveta, changed, deleted) VALUES (?, ?, ?)"
                });
                let row = await this.sqlite.sqlFetchFirst("SELECT last_insert_rowid()", []) as any;
                res(row["last_insert_rowid()"]);
            } catch (err) {
                rej(err);
            }
        });
    }

    async deleteChunk(chunk: IntranetBusinessChunk): Promise<void> {
        return new Promise<void>(async (res, rej) => {
            try {
                let deleted = new Date().getTime();
                await this.sqlite.sqlUpdate({
                    params: [deleted, chunk.commonId],
                    update: "UPDATE business SET deleted=? WHERE bkenmoveta=?;"
                });
                res();
            } catch (err) {
                rej(err);
            }
        });
    }

    constructDefaultChunk(commonId: string) {
        return {
            commonId: commonId,
            changed: new Date().getTime(),
            deleted: DELETABLE_CHUNK_NOT_DELETED,
            dummy: ""
        }
    }
}





export class IntranetSqlitePatientEntityDatabase extends WritableHydrationDatabase<"intranet", IntranetPatientChunk> {
    readonly context = "intranet" as const;
    readonly databaseName = "patient" as const;

    constructor(private sqlite: SQLiteDB) {
        super();
    }

    async readAll(commonId: string|undefined): Promise<IntranetPatientChunk[]> {
        return new Promise<IntranetPatientChunk[]>(async (res, rej) => {
            try {
                let rows = commonId == undefined ? await this.sqlite.sqlFetchAll("SELECT * FROM patients;", [])
                                                :  await this.sqlite.sqlFetchAll("SELECT * FROM patients WHERE patken=?;", [commonId]);
                let patientChunks: IntranetPatientChunk[] = rows.map(row => {
                    return {
                        commonId: (row as any)['patken'],
                        changed: (row as any)['changed'],
                        deleted: (row as any)['deleted'],
                        dummy: ""
                    }
                });
                res(patientChunks);
            } catch (err) {
                rej(err);
            }
        });
    }

    async addOrModify(chunk: IntranetPatientChunk): Promise<number> {
        return new Promise<number>(async (res, rej) => {
            try {
                chunk.changed = new Date().getTime();
                let deleted = 0;
                await this.sqlite.sqlUpdate({
                    params: [chunk.commonId, chunk.changed, deleted],
                    update: "INSERT OR REPLACE INTO patients(patken, changed, deleted) VALUES (?, ?, ?)"
                });
                let row = await this.sqlite.sqlFetchFirst("SELECT last_insert_rowid()", []) as any;
                res(row["last_insert_rowid()"]);
            } catch (err) {
                rej(err);
            }
        });
    }

    async deleteChunk(chunk: IntranetPatientChunk): Promise<void> {
        return new Promise<void>(async (res, rej) => {
            try {
                let deleted = new Date().getTime();
                await this.sqlite.sqlUpdate({
                    params: [deleted, chunk.commonId],
                    update: "UPDATE patients SET deleted=? WHERE patken=?;"
                });
                res();
            } catch (err) {
                rej(err);
            }
        });
    }

    constructDefaultChunk(commonId: string) {
        return {
            commonId: commonId,
            changed: new Date().getTime(),
            deleted: DELETABLE_CHUNK_NOT_DELETED,
            dummy: ""
        }
    }
}



export class MovetaCustomerEntityDatabase extends ReadOnlyEntityDatabase<"moveta", MovetaCustomerChunk> {
    readonly context = "moveta" as const;
    readonly databaseName = "customer" as const;

    constructor() {
        super();
    }

    async readAll(commonId: string|undefined): Promise<MovetaCustomerChunk[]> {
        return readCustomersFromMovetaDB(commonId);
    }
}

export class MovetaBusinessEntityDatabase extends ReadOnlyEntityDatabase<"moveta", MovetaBusinessChunk> {
    readonly context = "moveta" as const;
    readonly databaseName = "business" as const;

    constructor() {
        super();
    }

    async readAll(commonId: string|undefined): Promise<MovetaBusinessChunk[]> {
        return readBusinessesFromMovetaDB(commonId);
    }
}

export class MovetaPatientEntityDatabase extends ReadOnlyEntityDatabase<"moveta", MovetaPatientChunk> {
    readonly context = "moveta" as const;
    readonly databaseName = "patient" as const;

    constructor() {
        super();
    }

    async readAll(commonId: string|undefined): Promise<MovetaPatientChunk[]> {
        return readPatientsFromMovetaDB(commonId);
    }
}

export class IntranetSqliteDrugEntityDatabase extends WritableHydrationDatabase<"intranet", IntranetDrugChunk> {
    readonly context = "intranet" as const;
    readonly databaseName = "drug" as const;

    constructor(private sqlite: SQLiteDB) {
        super();
    }

    async readAll(commonId: string|undefined): Promise<IntranetDrugChunk[]> {
        return new Promise<IntranetDrugChunk[]>(async (res, rej) => {
            try {
                let rows = commonId == undefined ? await this.sqlite.sqlFetchAll("SELECT * FROM drugs;", []) 
                                                : await this.sqlite.sqlFetchAll("SELECT * FROM drugs WHERE dkenmoveta=?;", [commonId]);
                let drugChunks: IntranetDrugChunk[] = rows.map(row => {
                    return {
                        commonId: (row as any)['dkenmoveta'],
                        changed: (row as any)['changed'],
                        deleted: (row as any)['deleted'],
                        reportabilityVerifierMarkedErronous: (row as any)['markedErronous'],
                    }
                });
                res(drugChunks);
            } catch (err) {
                rej(err);
            }
        });
    }

    async addOrModify(chunk: IntranetDrugChunk): Promise<number> {
        return new Promise<number>(async (res, rej) => {
            try {
                chunk.changed = new Date().getTime();
                let deleted = 0;
                await this.sqlite.sqlUpdate({
                    params: [chunk.commonId, chunk.changed, deleted, chunk.reportabilityVerifierMarkedErronous],
                    update: "INSERT OR REPLACE INTO drugs(dkenmoveta, changed, deleted, markedErronous) VALUES (?, ?, ?, ?)"
                });
                let row = await this.sqlite.sqlFetchFirst("SELECT last_insert_rowid()", []) as any;
                res(row["last_insert_rowid()"]);
            } catch (err) {
                rej(err);
            }
        });
    }

    async deleteChunk(chunk: IntranetDrugChunk): Promise<void> {
        return new Promise<void>(async (res, rej) => {
            try {
                let deleted = new Date().getTime();
                await this.sqlite.sqlUpdate({
                    params: [deleted, chunk.commonId],
                    update: "UPDATE drugs SET deleted=? WHERE dkenmoveta=?;"
                });
                res();
            } catch (err) {
                rej(err);
            }
        });
    }

    constructDefaultChunk(commonId: string) {
        return {
            commonId: commonId,
            changed: new Date().getTime(),
            deleted: 0,
            reportabilityVerifierMarkedErronous: DrugVerifiedState.eNOT_TESTED
        }
    }
}

export class MovetaDrugEntityDatabase extends ReadOnlyEntityDatabase<"moveta", MovetaDrugChunk> {
    readonly context = "moveta" as const;
    readonly databaseName = "drug" as const;

    constructor() {
        super();
    }

    async readAll(commonId: string|undefined): Promise<MovetaDrugChunk[]> {
        return readReportableDrugListFromMovetaDB(commonId);
    }
}

export class HitDrugEntityDatabase extends ReadOnlyEntityDatabase<"hit", HitDrugChunk & MovetaDrugChunk & IntranetDrugChunk> {
    readonly context = "hit" as const;
    readonly databaseName = "drug" as const;

    constructor() {
        super();
    }

    async readAll(_: string|undefined): Promise<(HitDrugChunk & MovetaDrugChunk & IntranetDrugChunk)[]> {
        let drugs = await readReportableDrugListFromHIT();
        return drugs.map(drug => {
            return {
                ...drug,
                shortsearch: "",
                changed: 0,
                deleted: DELETABLE_CHUNK_NOT_DELETED,
                reportabilityVerifierMarkedErronous: DrugVerifiedState.eVERIFIED_SUCCESSFULLY_REPORTABLE,
            };
        });
    }
}

export class DummyEntityDatabase extends WritableHydrationDatabase<"dummy", DeletableChunk> {
    readonly context = "dummy" as const;
    readonly databaseName = "dummy" as const;

    constructor() {
        super();
    }

    async readAll(_: string|undefined): Promise<IntranetDrugChunk[]> {
        return new Promise<IntranetDrugChunk[]>(async (res, rej) => {
            res([]);
        });
    }

    async addOrModify(chunk: IntranetDrugChunk): Promise<number> {
        return new Promise<number>(async (res, rej) => {
            res(-1);
        });
    }

    async deleteChunk(chunk: IntranetDrugChunk): Promise<void> {
        return new Promise<void>(async (res, rej) => {
            res();
        });
    }

    constructDefaultChunk(commonId: string) {
        return {
            commonId: commonId,
            deleted: DELETABLE_CHUNK_NOT_DELETED
        }
    }
}

export class CarddavCustomerDatabase extends ReadOnlyEntityDatabase<"carddav", IntranetVcardChunk> {
    readonly context = "carddav" as const;
    readonly databaseName = "vcard" as const;

    private carddavApi: ApiModuleCarddav | undefined;

    constructor() {
        super();
    }

    async readAll(commonId: string|undefined): Promise<IntranetVcardChunk[]> {
        if (this.carddavApi === undefined) {
            this.carddavApi = getApiModule<ApiModuleCarddav>(ApiModuleCarddav);
        }

        return new Promise<IntranetVcardChunk[]>(async (res, rej) => {
            if (!this.carddavApi) {
                throw new Error("Error reading current list of external customers from carddav API! Api Module could not be referenced");
            }

            try {
                res(this.carddavApi.getVcardList());
            } catch (err) {
                rej(err);
            }
        });
    }

    constructDefaultChunk(commonId: string) {
        return {
            commonId: commonId,
            changed: new Date().getTime(),
            deleted: DELETABLE_CHUNK_NOT_DELETED,
            vcard: "",
            entityType: [],
            principalUsername: "",
            principalPassword: "",
            acl: new Map(),
            displayName: "",
            internalType: ""
        }
    }
}
