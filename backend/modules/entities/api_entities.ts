import { Mutex } from "async-mutex";
import { isDeepStrictEqual } from "util";
import { getRepeatedScheduler } from "../..";
import { ApiInterfaceEntitiesListOut, ApiInterfacePatchBusinessIn, ApiInterfacePatchBusinessOut, ApiInterfacePatchCustomerIn, ApiInterfacePatchCustomerOut, ApiInterfacePatchDrugIn, ApiInterfacePatchDrugOut, ApiInterfacePatchPatientIn, ApiInterfacePatchPatientOut } from "../../../api_common/api_entities";
import { ApiInterfaceEmptyIn, ApiInterfaceEmptyOut } from "../../../api_common/backend_call";
import { Business } from "../../../api_common/generic_types/business";
import { Chunk, CombinedEntity, DELETABLE_CHUNK_NOT_DELETED, DeletableChunk, EntityType } from "../../../api_common/generic_types/chunk";
import { Customer } from "../../../api_common/generic_types/customer";
import { Drug } from "../../../api_common/generic_types/drug";
import { Patient } from "../../../api_common/generic_types/patient";
import { Vcard } from "../../../api_common/generic_types/vcard";
import { UserPermission } from "../../../api_common/permission_types";
import { ApiModuleAuthorized } from "../../api_module";
import { SqlUpdate } from "../../framework/sqlite_database";
import { ReadOnlyEntityDatabase, WritableHydrationDatabase } from "./entity_database";
import { CarddavCustomerDatabase, DummyEntityDatabase, HitDrugEntityDatabase, IntranetSqliteBusinessEntityDatabase, IntranetSqliteCustomerEntityDatabase, IntranetSqliteDrugEntityDatabase, IntranetSqlitePatientEntityDatabase, MovetaBusinessEntityDatabase, MovetaCustomerEntityDatabase, MovetaDrugEntityDatabase, MovetaPatientEntityDatabase } from "./entity_databases";
const config = require('config');

type Combine<
  TPrimary,
  TSecondary extends readonly unknown[]
> =
  TSecondary extends readonly []
    ? TPrimary
    : TPrimary & TSecondary[number];

type EntityOf<T> =
  T extends ReadOnlyEntityDatabase<any, infer TEntity>
    ? TEntity
    : T extends WritableHydrationDatabase<any, infer TEntity>
      ? TEntity
      : Chunk;

      
type EntityProvider<TPrimary extends ReadOnlyEntityDatabase<any, any>, TSecondary extends readonly WritableHydrationDatabase<any, any>[], TEntity extends Combine<EntityOf<TPrimary>, EntityOf<TSecondary[number]>>> = {
    sources: {
        primary: TPrimary;
        secondary: TSecondary;
    };
    entities: TEntity[];
    deleted: DeletableChunk[];
    updateStrategy: EDatabaseChangeDetection
};

enum EDatabaseChangeDetection {
    POLL, PUSH
}

type EntityProviders = {
    customer: EntityProvider<MovetaCustomerEntityDatabase, [IntranetSqliteCustomerEntityDatabase], Customer>,
    patient: EntityProvider<MovetaPatientEntityDatabase, [IntranetSqlitePatientEntityDatabase], Patient>,
    business: EntityProvider<MovetaBusinessEntityDatabase, [IntranetSqliteBusinessEntityDatabase], Business>,
    drugs: EntityProvider<MovetaDrugEntityDatabase, [IntranetSqliteDrugEntityDatabase], Drug>,
    drugsExternal: EntityProvider<HitDrugEntityDatabase, [DummyEntityDatabase], Drug>,
    contactsExternal: EntityProvider<CarddavCustomerDatabase, [DummyEntityDatabase], Vcard>
};

type DataSourceCombinationResult<
    TPrimary extends ReadOnlyEntityDatabase<any, any>, 
    TChunk extends DeletableChunk, 
    TSecondary extends readonly WritableHydrationDatabase<any, TChunk>[],
    TEntity extends Combine<EntityOf<TPrimary>, EntityOf<TSecondary[number]>[]>> = {
    
    combinedEntities: Array<TEntity>;
    deletedEntities: Array<DeletableChunk>;
    newlyDeletedEntities: Set<DeletableChunk>;
    newlyAddedEntities: Set<TEntity>;
}
type EntityCombinationResult<
    TPrimary extends ReadOnlyEntityDatabase<any, any>, 
    TSecondary extends readonly WritableHydrationDatabase<any, DeletableChunk>[], 
    TEntity extends Combine<EntityOf<TPrimary>, EntityOf<TSecondary[number]>[]>> = {

    entity: TEntity|undefined;
    modifiedEntities: Set<{old: TEntity, new: TEntity}>;
    newlyDeletedEntities: Set<DeletableChunk>;
    newlyAddedEntities: Set<TEntity>;
}
type EntityStoreResult<
    TPrimary extends ReadOnlyEntityDatabase<any, any>, 
    TSecondary extends readonly WritableHydrationDatabase<any, DeletableChunk>[], 
    TEntity extends Combine<EntityOf<TPrimary>, EntityOf<TSecondary[number]>[]>> = {

    entity: TEntity|undefined;
    newlyDeletedEntities: Set<DeletableChunk>
    newlyAddedEntities: Set<TEntity>;
}

type EntityCombinationResults = {
    customer: EntityCombinationResult<MovetaCustomerEntityDatabase, [IntranetSqliteCustomerEntityDatabase], Customer> | undefined;
    business: EntityCombinationResult<MovetaBusinessEntityDatabase, [IntranetSqliteBusinessEntityDatabase], Business> | undefined;
    drug: EntityCombinationResult<MovetaDrugEntityDatabase, [IntranetSqliteDrugEntityDatabase], Drug> | undefined;
    patients: EntityCombinationResult<MovetaPatientEntityDatabase, [IntranetSqlitePatientEntityDatabase], Patient> | undefined;
};

export interface IEntityUpdate {
    entityModified(entityType: EntityType, entity: CombinedEntity): Promise<void>;
    entityDeleted(entityType: EntityType, entity: DeletableChunk): Promise<void>;
    entityAdded(entityType: EntityType, entity: CombinedEntity): Promise<void>;
}

export class ApiModuleEntities extends ApiModuleAuthorized {

    private updateEntityMutex = new Mutex();
    private entityProviders!: EntityProviders;
    private dataObservers: IEntityUpdate[] = [];

    private resolveEntitiesLoaded!: () => void;
    private entitiesLoadedPromise: Promise<void> = new Promise((res, rej) => {
        this.resolveEntitiesLoaded = res;
    });

    moduleInitialized(): void {
        this.entityProviders = {
            customer: {
                sources: {
                    primary: new MovetaCustomerEntityDatabase(),
                    secondary: [new IntranetSqliteCustomerEntityDatabase(this.sqlite())]
                },
                entities: [],
                deleted: [],
                updateStrategy: EDatabaseChangeDetection.POLL
            },
            patient: {
                sources: {
                    primary: new MovetaPatientEntityDatabase(),
                    secondary: [new IntranetSqlitePatientEntityDatabase(this.sqlite())]
                },
                entities: [],
                deleted: [],
                updateStrategy: EDatabaseChangeDetection.POLL
            },
            business: {
                sources: {
                    primary: new MovetaBusinessEntityDatabase(),
                    secondary: [new IntranetSqliteBusinessEntityDatabase(this.sqlite())]
                },
                entities: [],
                deleted: [],
                updateStrategy: EDatabaseChangeDetection.POLL
            },
            drugs: {
                sources: {
                    primary: new MovetaDrugEntityDatabase(),
                    secondary: [new IntranetSqliteDrugEntityDatabase(this.sqlite())]
                },
                entities: [],
                deleted: [],
                updateStrategy: EDatabaseChangeDetection.POLL
            },
            drugsExternal: {
                sources: {
                    primary: new HitDrugEntityDatabase(),
                    secondary: [new DummyEntityDatabase()]
                },
                entities: [],
                deleted: [],
                updateStrategy: EDatabaseChangeDetection.POLL
            },
            contactsExternal: {
                sources: {
                    primary: new CarddavCustomerDatabase(),
                    secondary: [new DummyEntityDatabase()]
                },
                entities: [],
                deleted: [],
                updateStrategy: EDatabaseChangeDetection.PUSH
            }
        };
    }

    public pushDatabaseChangeNotification(roDatabase: typeof ReadOnlyEntityDatabase<any, any>): Promise<void> {
        return new Promise<void>((res, rej) => {
            return this.updateEntityMutex.runExclusive(async () => {
                if (roDatabase == MovetaCustomerEntityDatabase
                    && this.entityProviders.customer.updateStrategy == EDatabaseChangeDetection.PUSH
                ) {
                    // not implemented
                }
                if (roDatabase == MovetaBusinessEntityDatabase
                    && this.entityProviders.business.updateStrategy == EDatabaseChangeDetection.PUSH
                ) {
                    // not implemented
                }
                if (roDatabase == MovetaDrugEntityDatabase
                    && this.entityProviders.drugs.updateStrategy == EDatabaseChangeDetection.PUSH
                ) {
                    // not implemented
                }
                if (roDatabase == HitDrugEntityDatabase
                    && this.entityProviders.drugsExternal.updateStrategy == EDatabaseChangeDetection.PUSH
                ) {
                    // not implemented
                }
                if (roDatabase == CarddavCustomerDatabase
                    && this.entityProviders.contactsExternal.updateStrategy == EDatabaseChangeDetection.PUSH
                ) {
                    await this.buildCombinedEntities("contactsExternal", this.entityProviders.contactsExternal, undefined);
                }
                this.logger().info("Processed entity database update push!", { databaseRequest: roDatabase.constructor.name });
                res();
            });
        });
    }

    protected sqliteTableCreate(): SqlUpdate[] | undefined {
        return [{
            params: [],
            update: "CREATE TABLE IF NOT EXISTS customers (\
                   kkenmoveta CHAR(8) PRIMARY KEY, \
                   changed DATETIME NOT NULL, \
                   deleted DATETIME NOT NULL, \
                   image TEXT, \
                   altgpsstreet VARCHAR(64), \
                   altgpsplz NUMBER, \
                   altgpsplace VARCHAR(64)\
                );"
        },
        {
            params: [],
            update: "CREATE TABLE IF NOT EXISTS patients (\
                   patken CHAR(8) PRIMARY KEY, \
                   changed DATETIME, \
                   deleted DATETIME NOT NULL, \
                   dummy CHAR(1) \
                );"
        },
        {
            params: [],
            update: "CREATE TABLE IF NOT EXISTS business (\
                   bkenmoveta CHAR(8) PRIMARY KEY, \
                   changed DATETIME, \
                   deleted DATETIME NOT NULL, \
                   dummy CHAR(1) \
                );"
        },
        {
            params: [],
            update: "CREATE TABLE IF NOT EXISTS drugs (\
                   dkenmoveta CHAR(32) PRIMARY KEY, \
                   changed DATETIME, \
                   deleted DATETIME NOT NULL, \
                   markedErronous INTEGER NOT NULL \
                );"
        },
        ]
    }

    modname(): string {
        return "entities";
    }

    permissionRequired(): UserPermission | undefined {
        return UserPermission.ENTITIES_LIST;
    }

    registerEndpoints(): void {
        this.get<ApiInterfaceEmptyIn, ApiInterfaceEntitiesListOut>("entities", async (req, user) => {
            return {
                statusCode: 200, responseObject: {
                    customers: this.entityProviders.customer.entities,
                    patients: this.entityProviders.patient.entities,
                    businesses: this.entityProviders.business.entities,
                    drugs: this.entityProviders.drugs.entities,
                    drugsExternal: this.entityProviders.drugsExternal.entities,
                    contactsExternal: this.entityProviders.contactsExternal.entities
                }, error: undefined
            };
        });
        this.postJson<ApiInterfacePatchBusinessIn, ApiInterfacePatchBusinessOut>("patch-business", async (req, user) => {
            let business = req.body.business;
            try {
                let localBusiness = this.entityProviders.business.entities.find(locEntity => locEntity.commonId == business.commonId);
                if (!localBusiness) {
                    return { error: "Business to patch does not exist with given commonId!", responseObject: undefined, statusCode: 400};
                }
                if (localBusiness.changed != business.changed && !req.body.forcePush) {
                    let localBusinessEqualityCheck = {...localBusiness};
                    localBusinessEqualityCheck.changed = business.changed;
                    if(!isDeepStrictEqual(localBusinessEqualityCheck, business)) {
                        return { error: undefined, responseObject: {mergeConflict: true, requestInvalidated: false, businessReadback: localBusiness}, statusCode: 200};
                    }
                }

                let patchedBusiness = await this.addOrUpdateBusinessEntry(business);
                if (patchedBusiness === undefined) {
                    this.logger().info("Error patching business entry! Seems like it worked, but readback failed!", {business: business});
                    return { error: "Error reading back business!", responseObject: undefined, statusCode: 500};
                } else {
                    this.logger().info("Successfully wrote business patch to database!", {business: business});
                    return { error: undefined, responseObject: {businessReadback: patchedBusiness, requestInvalidated: false, mergeConflict: false}, statusCode: 200};
                }
            } catch(err) {
                this.logger().error("Error writing business patch to database!", {business: business, error: err});
                return { error: "Error updating business!", responseObject: undefined, statusCode: 500};
            }
        });
        this.postJson<ApiInterfacePatchPatientIn, ApiInterfacePatchPatientOut>("patch-patient", async (req, user) => {
            let patient = req.body.patient;
            try {
                let localPatient = this.entityProviders.patient.entities.find(locEntity => locEntity.commonId == patient.commonId);
                if (!localPatient) {
                    return { error: "Patient to patch does not exist with given commonId!", responseObject: undefined, statusCode: 400};
                }
                if (localPatient.changed != patient.changed && !req.body.forcePush) {
                    let localPatientEqualityCheck = {...localPatient};
                    localPatientEqualityCheck.changed = patient.changed;
                    if(!isDeepStrictEqual(localPatientEqualityCheck, patient)) {
                        return { error: undefined, responseObject: {mergeConflict: true, requestInvalidated: false, patientReadback: localPatient}, statusCode: 200};
                    }
                }

                let patchedPatient = await this.addOrUpdatePatientEntry(patient);
                if (patchedPatient === undefined) {
                    this.logger().info("Error patching patient entry! Seems like it worked, but readback failed!", {patient: patient});
                    return { error: "Error reading back patient!", responseObject: undefined, statusCode: 500};
                } else {
                    this.logger().info("Successfully wrote patient patch to database!", {patient: patient});
                    return { error: undefined, responseObject: {patientReadback: patchedPatient, requestInvalidated: false, mergeConflict: false}, statusCode: 200};
                }
            } catch(err) {
                this.logger().error("Error writing patient patch to database!", {patient: patient, error: err});
                return { error: "Error updating patient!", responseObject: undefined, statusCode: 500};
            }
        });
        this.postJson<ApiInterfaceEmptyIn, ApiInterfaceEmptyOut>("reload", async (req, user) => {
            return new Promise(async (res, rej) => {
                await this.updateInternalEntitiesRepresentation(() => {
                    res({
                        error: "",
                        responseObject: undefined,
                        statusCode: 200
                    });
                });
            });
        });
        this.postJson<ApiInterfacePatchCustomerIn, ApiInterfacePatchCustomerOut>("patch-customer", async (req, user) => {
            let customer = req.body.customer;
            try {
                let localCustomer = this.entityProviders.customer.entities.find(locEntity => locEntity.commonId == customer.commonId);
                if (!localCustomer) {
                    return { error: "Customer to patch does not exist with given commonId!", responseObject: undefined, statusCode: 400};
                }
                if (localCustomer.changed != customer.changed && !req.body.forcePush) {
                    let localCustomerEqualityCheck = {...localCustomer};
                    localCustomerEqualityCheck.changed = customer.changed;
                    if(!isDeepStrictEqual(localCustomerEqualityCheck, customer)) {
                        return { error: undefined, responseObject: {customerReadback: localCustomer, requestInvalidated: false, mergeConflict: true}, statusCode: 200};
                    }
                }

                let patchedCustomer = await this.addOrUpdateCustomerEntry(customer);
                if (patchedCustomer === undefined) {
                    this.logger().info("Error patching customer entry! Seems like it worked, but readback failed!", {customer: customer});
                    return { error: "Error reading back customer!", responseObject: undefined, statusCode: 500};
                } else {
                    this.logger().info("Successfully wrote customer patch to database!", {customer: customer});
                    return { error: undefined, responseObject: {customerReadback: patchedCustomer, requestInvalidated: false, mergeConflict: false}, statusCode: 200};
                }
            } catch(err) {
                this.logger().error("Error writing customer patch to database!", {customer: customer, error: err});
                return { error: "Error updating customer!", responseObject: undefined, statusCode: 500};
            }
        });
        this.postJson<ApiInterfacePatchDrugIn, ApiInterfacePatchDrugOut>("patch-drug", async (req, user) => {
            let drug = req.body.drug;
            try {
                let localDrug = this.entityProviders.drugs.entities.find(locEntity => locEntity.commonId == drug.commonId);
                if (!localDrug) {
                    return { error: "Drug to patch does not exist with given commonId!", responseObject: undefined, statusCode: 400};
                }
                if (localDrug.changed != drug.changed && !req.body.forcePush) {
                    let localDrugEqualityCheck = {...localDrug};
                    localDrugEqualityCheck.changed = drug.changed;
                    if(!isDeepStrictEqual(localDrugEqualityCheck, drug)) {
                        return { error: undefined, responseObject: {drugReadback: localDrug, requestInvalidated: false, mergeConflict: true}, statusCode: 200};
                    }
                }

                let patchedDrug = await this.addOrUpdateDrugEntry(drug);
                if (patchedDrug === undefined) {
                    this.logger().info("Error patching drug entry! Seems like it worked, but readback failed!", {drug: drug});
                    return { error: "Error reading back drug!", responseObject: undefined, statusCode: 500};
                } else {
                    this.logger().info("Successfully wrote drug patch to database!", {drug: drug});
                    return { error: undefined, responseObject: {drugReadback: patchedDrug, requestInvalidated: false, mergeConflict: false}, statusCode: 200};
                }
            } catch(err) {
                this.logger().error("Error writing drug patch to database!", {drug: drug, error: err});
                return { error: "Error updating drug!", responseObject: undefined, statusCode: 500};
            }
        });
    }

    async initialize() {
        getRepeatedScheduler().scheduleRepeatedEvent(this, "entities-moveta-poll", config.get('movetaOdbcConnection.ENTITIES_POLL_INTERVAL_MINUTES') * 60, this.updateInternalEntitiesRepresentation.bind(this), true);
    }

    private async updateInternalEntitiesRepresentation(finished: () => void): Promise<void> {
        return new Promise(async (res, rej) => {
            await this.updateEntityMutex.acquire();
            let results: EntityCombinationResults | undefined = undefined;
            this.buildCombinedEntitiesList().then(_results => {
                results = _results;
                this.logger().info("Successfully updated internal entity representation!", { customerCount: this.entityProviders.customer.entities.length, businessCount: this.entityProviders.business.entities.length });
                this.resolveEntitiesLoaded();
            }).catch(error => {
                this.logger().error("An error occurred updating our internal entity representation!", { error: error });
            }).finally(async () => {
                this.updateEntityMutex.release();
                if (results) {
                    await this.announceEntityChangesToObservers(results);
                }
                finished();
            });
        });
    }

    private async announceEntityChangesToObservers(changes: EntityCombinationResults) {
        if (changes.customer) {
            for (let obs of this.dataObservers) {
                for (let del of changes.customer.newlyDeletedEntities) {
                    await obs.entityDeleted(EntityType.CUSTOMER, del);
                }
                for (let newly of changes.customer.newlyAddedEntities) {
                    await obs.entityAdded(EntityType.CUSTOMER, newly)
                }
                for (let mod of changes.customer.modifiedEntities) {
                    await obs.entityModified(EntityType.CUSTOMER, mod.new);
                }
            }
        }
        if (changes.patients) {
            for (let obs of this.dataObservers) {
                for (let del of changes.patients.newlyDeletedEntities) {
                    await obs.entityDeleted(EntityType.PATIENT, del);
                }
                for (let newly of changes.patients.newlyAddedEntities) {
                    await obs.entityAdded(EntityType.PATIENT, newly)
                }
                for (let mod of changes.patients.modifiedEntities) {
                    await obs.entityModified(EntityType.PATIENT, mod.new);
                }
            }
        }
        if (changes.business) {
            for (let obs of this.dataObservers) {
                for (let del of changes.business.newlyDeletedEntities) {
                    await obs.entityDeleted(EntityType.BUSINESS, del);
                }
                for (let newly of changes.business.newlyAddedEntities) {
                    await obs.entityAdded(EntityType.BUSINESS, newly)
                }
                for (let mod of changes.business.modifiedEntities) {
                    await obs.entityModified(EntityType.BUSINESS, mod.new);
                }
            }
        }
        if (changes.drug) {
            for (let obs of this.dataObservers) {
                for (let del of changes.drug.newlyDeletedEntities) {
                    await obs.entityDeleted(EntityType.DRUG, del);
                }
                for (let newly of changes.drug.newlyAddedEntities) {
                    await obs.entityAdded(EntityType.DRUG, newly)
                }
                for (let mod of changes.drug.modifiedEntities) {
                    await obs.entityModified(EntityType.DRUG, mod.new);
                }
            }
        }
    }

    private async buildCombinedEntitiesList(): Promise<EntityCombinationResults> {
        let results: EntityCombinationResults = {
            business: undefined,
            customer: undefined,
            drug: undefined,
            patients: undefined
        };

        this.logger().info("Building entities view using pegasus and intranet data!.");

        try {
            if (this.entityProviders.customer.updateStrategy == EDatabaseChangeDetection.POLL) {
                results.customer = (await this.buildCombinedEntities("customers", this.entityProviders.customer, undefined));
            }
            if (this.entityProviders.patient.updateStrategy == EDatabaseChangeDetection.POLL) {
                results.patients = (await this.buildCombinedEntities("patients", this.entityProviders.patient, undefined));
            }
            if (this.entityProviders.business.updateStrategy == EDatabaseChangeDetection.POLL) {
                results.business = (await this.buildCombinedEntities("businesses", this.entityProviders.business, undefined));
            }
            if (this.entityProviders.drugs.updateStrategy == EDatabaseChangeDetection.POLL) {
                results.drug = (await this.buildCombinedEntities("drugs", this.entityProviders.drugs, undefined));
            }
            if (this.entityProviders.drugsExternal.updateStrategy == EDatabaseChangeDetection.POLL) {
                await this.buildCombinedEntities("drugsExternal", this.entityProviders.drugsExternal, undefined);
            }
            if (this.entityProviders.contactsExternal.updateStrategy == EDatabaseChangeDetection.POLL) {
                await this.buildCombinedEntities("contactsExternal", this.entityProviders.contactsExternal, undefined);
            }
        } catch (err) {
            this.logger().error(
                "Error updating internal representation of databases! " +
                "Future database writes may fail! This should not happen!",
                { error: err }
            );
            throw err;
        }

        return results;
    }

    private async buildCombinedEntities<
        TPrimary extends ReadOnlyEntityDatabase<any, Chunk>, 
        TSecondary extends readonly WritableHydrationDatabase<any, any>[], 
        TEntity extends Combine<EntityOf<TPrimary>, EntityOf<TSecondary[number]>>>(context: string, provider: EntityProvider<TPrimary, TSecondary, TEntity>, commonIdFilter: string|undefined): 
        Promise<EntityCombinationResult<TPrimary, TSecondary, TEntity>> {

        await this.acquireAllChunkSources(
            context,
            [
                provider.sources.primary,
                ...provider.sources.secondary
            ],
            commonIdFilter
        );

        const combinedChunks = await this.combineDataSources(
            provider.sources.primary,
            provider.sources.secondary
        );

        // now we need to compare our newly built entities list with the old one to find entities that changed.
        // Only then we are able to notify our observers about entities that have changed 
        let changedEntities: Set<{old: TEntity, new: TEntity}> = new Set();
        for (let entityOld of provider.entities) {
            let entityNew = combinedChunks.combinedEntities.find(e => e.commonId == entityOld.commonId);
            if (entityNew && !isDeepStrictEqual(entityOld, entityNew)) {
                // new entity found belonging to old entity and details have changed. Notify our observers, update changed date!
                
                for (let hydrationDatabase of provider.sources.secondary) {
                    hydrationDatabase.addOrModify(entityNew); // we force write the new entity back into the hydration databases.
                                                              // this forces them to overwrite their changed timestamp and also 
                                                              // overwrites the changed timestamp inside entityNew.
                }

                changedEntities.add({old: entityOld, new: entityNew});
                this.logger().info("Detected modified entity chunk!", { commonId: entityNew.commonId })
            }
        }

        // if we just want to update one entity we set commonIdFilter != undefined.
        // If it is undefined we updated all entities, so we store all new entities.
        if (commonIdFilter === undefined) {
            provider.entities = combinedChunks.combinedEntities as TEntity;
            provider.deleted = combinedChunks.deletedEntities;
            return {
                entity: undefined,
                newlyDeletedEntities: combinedChunks.newlyDeletedEntities,
                newlyAddedEntities: combinedChunks.newlyAddedEntities,
                modifiedEntities: changedEntities
            }
        } else {
            // first let's check if the change actually was applied.
            // We may get an error condition if the user still existed the last time we checked, but now trying to write changes to the databases
            // we re-read our primary database and the user may have been deleted. In that case we also must return that information that the user is now deleted.
            
            // in this case everything is fine and the user still exists.
            if (combinedChunks.combinedEntities.length > 0) {
                // here we just want to update one entity.
                // Therefore we search for the old one and replace it.
                let providerOldEntityIdx = provider.entities.findIndex(entity => entity.commonId == commonIdFilter);
                if (providerOldEntityIdx != -1) {
                    Object.assign(provider.entities[providerOldEntityIdx], combinedChunks.combinedEntities[0] as TEntity)
                    return {
                        entity: provider.entities[providerOldEntityIdx],
                        newlyDeletedEntities: combinedChunks.newlyDeletedEntities,
                        newlyAddedEntities: combinedChunks.newlyAddedEntities,
                        modifiedEntities: changedEntities
                    }
                }
            } else {
                // if our database update didn't return any rows we know the user has been deleted on the primary database since the last time we checked.
                provider.entities = provider.entities.filter(entity => (entity as CombinedEntity).commonId != commonIdFilter);
                let deletedEntity = combinedChunks.deletedEntities.find(entity => entity.commonId == commonIdFilter);
                if (!deletedEntity) {
                    this.logger().error("Internal state error! Entity seems to have been deleted from primary database but is not reported as such in deleted entities!", {commonIdFilter: commonIdFilter});
                } else {
                    provider.deleted.push(deletedEntity);
                }
            }
            return {
                entity: undefined,
                newlyDeletedEntities: combinedChunks.newlyDeletedEntities,
                newlyAddedEntities: combinedChunks.newlyAddedEntities,
                modifiedEntities: changedEntities // we expect this to be empty...
            }
        }
    }

    private async combineDataSources<TPrimary extends ReadOnlyEntityDatabase<any, Chunk>, 
                                    TChunk extends DeletableChunk, 
                                    TSecondary extends readonly WritableHydrationDatabase<any, TChunk>[],
                                    TEntity extends Combine<EntityOf<TPrimary>, EntityOf<TSecondary[number]>[]>>(primary: TPrimary, secondary: TSecondary):
        Promise<DataSourceCombinationResult<TPrimary, TChunk, TSecondary, TEntity>> {
        let entities: TEntity[] = [];
        let deleted: DeletableChunk[] = [];
        let newlyDeletedEntities: Set<DeletableChunk> = new Set();
        let newlyAddedEntities: Set<TEntity> = new Set();

        // We got all data, now combine it into our internal entity with all information hydrated.
        // We still prioritize moveta, so we try to match each moveta customer chunk with an intranet customer chunk, if available.

        secondary.forEach(database => database.copyAcquisitionResultToMutableBuffer());

        for (let baseChunk of primary.getLastAcquisitionResult() as EntityOf<TPrimary>[]) {
            // iterate over all chunk provider results and combine all of them

            let entity = {};
            let newlyAdded = false;

            for (let hydrationDatabase of secondary) {
                if (hydrationDatabase instanceof DummyEntityDatabase) {
                    continue;
                }

                let providerEntity = hydrationDatabase.findAndPopChunk(baseChunk.commonId);
                if (!providerEntity) {
                    // We don't yet have an entry of the customer in our internal intranet database, add a new empty customer chunk entry to our database.
                    let defaultProviderEntityChunk = hydrationDatabase.constructDefaultChunk(baseChunk.commonId);
                    try {
                        newlyAdded = true;
                        await hydrationDatabase.addOrModify(defaultProviderEntityChunk);
                        this.logger().info("Inserted new empty intranet entity chunk into database!", { commonId: baseChunk.commonId })
                    } catch (err) {
                        this.logger().error("Error inserting new empty intranet entity chunk into database! We will retry on next sync cycle or if someone tries to modify intranet customer chunk information on the web interface!", { error: err, commonId: baseChunk.commonId })
                    }
                    providerEntity = defaultProviderEntityChunk;
                }
                Object.assign(entity, providerEntity);
            }

            let combinedEntity = { ...baseChunk, ...entity } as TEntity;
            if (newlyAdded) {
                newlyAddedEntities.add(combinedEntity);
            }

            entities.push(combinedEntity);
        }

        // Customers to delete on our intranet representation!
        // Moveta is still priority #1, therefore we delete all customer chunks on our end that don't have a corresponding moveta binding!
        // We already filtered out all customers that have a corresponding moveta entry, therefore we just delete all intranet customer chunks still left in our initial list.
        for (let hydrationDatabase of secondary) {
            let remainingDanglingChunks = hydrationDatabase.getRemainingMutableChunks();
            for (let danglingChunk of remainingDanglingChunks) {
                if (danglingChunk.deleted == DELETABLE_CHUNK_NOT_DELETED) {
                    try {
                        await hydrationDatabase.deleteChunk(danglingChunk);
                        newlyDeletedEntities.add(danglingChunk);
                        this.logger().info("Deleted unused intranet chunk from database!", { commonId: danglingChunk.commonId })
                    } catch (err) {
                        this.logger().error("Error deleting intranet chunk from database!", { error: err, commonId: danglingChunk.commonId })
                    }
                }
                deleted.push(danglingChunk);
            }
        }

        return {
            combinedEntities: entities,
            deletedEntities: deleted,
            newlyDeletedEntities: newlyDeletedEntities,
            newlyAddedEntities: newlyAddedEntities
        };
    }

    private async acquireAllChunkSources(context: string, databases: ReadOnlyEntityDatabase<string, any>[], commonIdFilter: string|undefined): Promise<void> {
        return new Promise(async (res, rej) => {
            this.logger().info("Acquiring all entity data from databases.", { databaseCount: databases.length, context: context });

            Promise.allSettled(databases.map(d => d.acquire(commonIdFilter))).then(results => {
                let logStr = "Read databases of context " + context + ": \n";
                let allSuccessfull = true;

                for (let database of databases) {
                    let dataChunks = results[databases.indexOf(database)];
                    if (dataChunks.status == "fulfilled") {
                        logStr += " - " + database.context + ": " + database.getLastAcquisitionResult().length + " " + context + " chunks";
                    } else {
                        logStr += " - " + database.context + ": error: " + dataChunks.reason.trim("\n") + "\n";
                        this.logger().error("Error receiving " + context + " chunks from provider!", { provider: database.context, reason: dataChunks.reason.trim("\n") });
                        allSuccessfull = false;
                    }
                }

                this.logger().info(logStr);
                this.logger().info("Received all " + context + "!");
                allSuccessfull ? res() : rej();
            });
        });
    }

    private async addOrStoreEntity<
        TPrimary extends ReadOnlyEntityDatabase<any, any>, 
        TSecondary extends readonly WritableHydrationDatabase<any, any>[], 
        TEntity extends Combine<EntityOf<TPrimary>, EntityOf<TSecondary[number]>>,
        TProvider extends EntityProvider<TPrimary, TSecondary, TEntity>>(
            entity: TEntity, databaseProvider: TProvider): Promise<EntityStoreResult<TPrimary, TSecondary, TEntity>> {

        // Write the changes to all databases.
        databaseProvider.sources.secondary.forEach(sec => {
            sec.addOrModify(entity);
        })

        // The change may not have updated all given fields in the databases (=> ReadOnlyDatabase...). Therefore we don't blindly replace our local object values,
        // instead we update that one entity by freshly constructing it from it's database providers.
        // This function also updates our internal object reference so all handles are still valid to that entity.
        return await this.buildCombinedEntities("single-update", databaseProvider, entity.commonId);
    }

    public async getCustomerEntries(): Promise<Customer[]> {
        await this.entitiesLoadedPromise;
        await this.updateEntityMutex.acquire();
        let entities = this.entityProviders.customer.entities;
        this.updateEntityMutex.release();
        return entities;
    }
    public async getDeletedCustomerEntries(): Promise<DeletableChunk[]> {
        await this.entitiesLoadedPromise;
        await this.updateEntityMutex.acquire();
        let entities = this.entityProviders.customer.deleted;
        this.updateEntityMutex.release();
        return entities;
    }

    public async getBusinessEntries(): Promise<Business[]> {
        await this.entitiesLoadedPromise;
        await this.updateEntityMutex.acquire();
        let entities = this.entityProviders.business.entities;
        this.updateEntityMutex.release();
        return entities;
    }
    public async getDeletedBusinessEntries(): Promise<DeletableChunk[]> {
        await this.entitiesLoadedPromise;
        await this.updateEntityMutex.acquire();
        let entities = this.entityProviders.business.deleted;
        this.updateEntityMutex.release();
        return entities;
    }

    public async getPatientEntries(): Promise<Patient[]> {
        await this.entitiesLoadedPromise;
        await this.updateEntityMutex.acquire();
        let entities = this.entityProviders.patient.entities;
        this.updateEntityMutex.release();
        return entities;
    }
    public async getDeletedPatientEntries(): Promise<DeletableChunk[]> {
        await this.entitiesLoadedPromise;
        await this.updateEntityMutex.acquire();
        let entities = this.entityProviders.patient.deleted;
        this.updateEntityMutex.release();
        return entities;
    }


    public async getDrugEntities(): Promise<Drug[]> {
        await this.entitiesLoadedPromise;
        await this.updateEntityMutex.acquire();
        let entities = this.entityProviders.drugs.entities;
        this.updateEntityMutex.release();
        return entities;
    }
    public async getDeletedDrugEntries(): Promise<DeletableChunk[]> {
        await this.entitiesLoadedPromise;
        await this.updateEntityMutex.acquire();
        let entities = this.entityProviders.drugs.deleted;
        this.updateEntityMutex.release();
        return entities;
    }

    public async getExternalDrugEntities(): Promise<Drug[]> {
        await this.entitiesLoadedPromise;
        await this.updateEntityMutex.acquire();
        let entities = this.entityProviders.drugsExternal.entities;
        this.updateEntityMutex.release();
        return entities;
    }

    public async getExternalCarddavContacts(): Promise<Vcard[]> {
        await this.entitiesLoadedPromise;
        await this.updateEntityMutex.acquire();
        let entities = this.entityProviders.contactsExternal.entities;
        this.updateEntityMutex.release();
        return entities;
    }

    public async addOrUpdateCustomerEntry(entity: Customer): Promise<Customer | undefined> {
        await this.entitiesLoadedPromise;
        return this.updateEntityMutex.runExclusive(async () => {
            let cb = await this.addOrStoreEntity(entity, this.entityProviders.customer);
            this.dataObservers.forEach(obs => {
                cb.newlyAddedEntities.forEach(newE => obs.entityAdded(EntityType.CUSTOMER, newE));
                cb.newlyDeletedEntities.forEach(newE => obs.entityDeleted(EntityType.CUSTOMER, newE));
                obs.entityModified(EntityType.CUSTOMER, entity);
            });
            return cb.entity;
        });
    }
    public async addOrUpdatePatientEntry(entity: Patient): Promise<Patient | undefined> {
        await this.entitiesLoadedPromise;
        return this.updateEntityMutex.runExclusive(async () => {
            let cb = await this.addOrStoreEntity(entity, this.entityProviders.patient)
            this.dataObservers.forEach(obs => {
                cb.newlyAddedEntities.forEach(newE => obs.entityAdded(EntityType.PATIENT, newE));
                cb.newlyDeletedEntities.forEach(newE => obs.entityDeleted(EntityType.PATIENT, newE));
                obs.entityModified(EntityType.PATIENT, entity);
            });
            return cb.entity;
        });
    }
    public async addOrUpdateBusinessEntry(entity: Business): Promise<Business | undefined> {
        await this.entitiesLoadedPromise;
        return this.updateEntityMutex.runExclusive(async () => {
            let cb = await this.addOrStoreEntity(entity, this.entityProviders.business)
            this.dataObservers.forEach(obs => {
                cb.newlyAddedEntities.forEach(newE => obs.entityAdded(EntityType.BUSINESS, newE));
                cb.newlyDeletedEntities.forEach(newE => obs.entityDeleted(EntityType.BUSINESS, newE));
                obs.entityModified(EntityType.BUSINESS, entity);
            });
            return cb.entity;
        });
    }
    public async addOrUpdateDrugEntry(entity: Drug): Promise<Drug | undefined> {
        await this.entitiesLoadedPromise;
        return this.updateEntityMutex.runExclusive(async () => {
            let cb = await this.addOrStoreEntity(entity, this.entityProviders.drugs)
            this.dataObservers.forEach(obs => {
                cb.newlyAddedEntities.forEach(newE => obs.entityAdded(EntityType.DRUG, newE));
                cb.newlyDeletedEntities.forEach(newE => obs.entityDeleted(EntityType.DRUG, newE));
                obs.entityModified(EntityType.DRUG, entity);
            });
            return cb.entity;
        });
    }

    public registerDataObserver(observer: IEntityUpdate) {
        this.dataObservers.push(observer);
    }
}