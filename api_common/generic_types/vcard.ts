import { Chunk, CombinedEntity, DELETABLE_CHUNK_NOT_DELETED, DeletableChunk } from "./chunk"

export type IntranetVcardChunk = DeletableChunk & {
    changed: number,
    vcard: string;
}

export type Vcard = CombinedEntity & IntranetVcardChunk;
export const EMPTY_VCARD: Vcard = {
    commonId: "",
    changed: 0,
    deleted: DELETABLE_CHUNK_NOT_DELETED,
    vcard: ""
}