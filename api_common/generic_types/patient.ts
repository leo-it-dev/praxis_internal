import { Chunk, CombinedEntity, DELETABLE_CHUNK_NOT_DELETED, DeletableChunk } from "./chunk"

export type MovetaPatientChunk = Chunk & {
    // PAKEN + PATKEN -> commonId
    customerId: string, // PAKEN
    search: string, // PATKEN
    name: string, // PATNA
    dead: boolean, // PATOT
    text: string, // PATEXT
    patientNumber: number, // PANR
    chipNumber: string, // PACHIP
    lifeNumber: string, // PALEBENSNR
    patientType: string, // PATIERART
}

export type IntranetPatientChunk = DeletableChunk & {
    changed: number,
    dummy: string
}

export type Patient = CombinedEntity & MovetaPatientChunk & IntranetPatientChunk;
export const EMPTY_PATIENT: Patient = {
    commonId: "",
    changed: 0,
    deleted: DELETABLE_CHUNK_NOT_DELETED,
    customerId: "",
    search: "", // PATKEN
    name: "", // PATNA
    dead: false, // PATOT
    text: "", // PATEXT
    patientNumber: 0, // PANR
    chipNumber: "", // PACHIP
    lifeNumber: "", // PALEBENSNR
    patientType: "", // PATIERART
    dummy: ""
}