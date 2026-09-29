import { Chunk, CombinedEntity, DELETABLE_CHUNK_NOT_DELETED, DeletableChunk } from "./chunk";

export type MovetaBusinessChunk = Chunk & {
    commonId: string,
    customerMovetaId: string;
    businessType: string;
    vvvo: string;
}

export type IntranetBusinessChunk = DeletableChunk & {
    changed: number,
    dummy: string
}

export type Business = CombinedEntity & MovetaBusinessChunk & IntranetBusinessChunk;

export const EMPTY_BUSINESS: Business = {
    commonId: "",
    changed: 0,
    deleted: DELETABLE_CHUNK_NOT_DELETED,
    businessType: "",
    customerMovetaId: "",
    dummy: "",
    vvvo: ""
}