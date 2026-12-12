export type Chunk = {
    commonId: string
}

export const DELETABLE_CHUNK_NOT_DELETED = 0;
export type DeletableChunk = Chunk & {
	deleted: number
}

export type CombinedEntity = {
    commonId: string;
}

export enum EntityType {
	CUSTOMER,
	PATIENT,
	BUSINESS,
	DRUG,
	VCARD
}