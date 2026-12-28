import * as config from 'config';
import { MovetaBusinessChunk } from "../../../api_common/generic_types/business";
import { MovetaCustomerChunk } from "../../../api_common/generic_types/customer";
import { DrugUnits, MovetaDrugChunk } from "../../../api_common/generic_types/drug";
import { MovetaPatientChunk } from "../../../api_common/generic_types/patient";
import { row, runMovetaSQLQueryCmdLineConvertToUTF8InstallDbIfNeccessary } from "./pegasus_connection";

const MARKER_NON_PAYING_CUSTOMER = config.get("entities.customers.PEGASUS_MEMO_TEXT_MARK_NONPAYING") as string;

const movetaDrugUnitMapping = {
    "kg": DrugUnits.kilogram,
    "ml": DrugUnits.milliliter,
    "Inj.": DrugUnits.injector,
    "Fl.": undefined,
    "Pack.": undefined,
    "Stck": DrugUnits.piece,
    "Stck.": DrugUnits.piece,
    "Tabl.": DrugUnits.baton,
    "g": DrugUnits.gram,
    "Tube": undefined,
};

function parseDrugUnitIfPossible(movetaUnit: string) {
    return movetaUnit in movetaDrugUnitMapping ? movetaDrugUnitMapping[movetaUnit as keyof typeof movetaDrugUnitMapping] : undefined;
}

function processDrugRows(rows: row[]): MovetaDrugChunk[] {
    let drugs: Array<MovetaDrugChunk> = [];
    for (let row of rows) {
        drugs.push({
            commonId: row.AKEN,
            znr: row.AZULASSUNG,
            name: row.ABEZ,
            shortsearch: row.ASUCH,
            forms: [
                {
                    package: row.AMEN + ' ' + row.APCK,
                    pid: parseInt(row.APACKUNGSID),
                    unitSuggestion: parseDrugUnitIfPossible(row.APCK)
                }
            ],
        })
    };

    drugs = drugs.sort((drugA, drugB) => drugA.name.localeCompare(drugB.name));
    return drugs;
}

function processBusinessRows(rows: row[]): MovetaBusinessChunk[] {
    let businesses: Array<MovetaBusinessChunk> = [];
    for (let row of rows) {
        businesses.push({
            commonId: row.BEKEN + row.BEVVVO,
            customerMovetaId: row.BEKKEN,
            businessType: row.BEBEZ,
            vvvo: row.BEVVVO
        });
    };

    businesses = businesses.sort((businessA, businessB) => businessA.commonId.localeCompare(businessB.commonId));
    return businesses;
}

function processPatientRows(rows: row[]): MovetaPatientChunk[] {
    let patients: Array<MovetaPatientChunk> = [];
    for (let row of rows) {
        patients.push({
            commonId: row.PAKEN + row.PATKEN,
            customerId: row.PAKEN,
            search: row.PATKEN,
            name: row.PATNA,
            dead: row.PATOT == 1,
            text: row.PATEXT,
            patientNumber: row.PANR,
            chipNumber: row.PACHIP,
            lifeNumber: row.PALEBENSNR,
            patientType: row.PATIERART
        });
    };

    patients = patients.sort((patientA, patientB) => patientA.commonId.localeCompare(patientB.commonId));
    return patients;
}

function processCustomerRows(rows: row[]): MovetaCustomerChunk[] {
    let customers: Array<MovetaCustomerChunk> = [];
    for (let row of rows) {
        let nonpaying = (row.KMEMO || "").toLowerCase().includes(MARKER_NON_PAYING_CUSTOMER.toLowerCase())
            || (row.KTEXT || "").toLowerCase().includes(MARKER_NON_PAYING_CUSTOMER.toLowerCase());

        customers.push({
            firstName: row.KNAM1,
            givenName: row.KNAM2,
            search: row.KSUCH,
            street: row.KSTR,
            plz: parseInt(row.KPLZ) || null,
            place: row.KORT,
            phone: row.KTEL,
            phone2: row.KTEL2,
            handy: row.KTELHANDY,
            memo: row.KMEMO,
            text: row.KTEXT,
            fax: row.KTELFAX,
            email: row.KEMAIL,
            birthday: isNaN(new Date(row.KGEBDAT).getTime()) ? null : new Date(row.KGEBDAT),
            uid: row.KNR,
            customerGroup: row.KKGR,
            commonId: row.KKEN1,
            nonpaying: nonpaying
        })
    };

    customers = customers.sort((custA, custB) => custA.firstName.localeCompare(custB.firstName));
    return customers;
}

export async function readBusinessesFromMovetaDB(commonId: string|undefined): Promise<Array<MovetaBusinessChunk>> {
    return new Promise((res, rej) => {
        let query = commonId == undefined ? "select BEKKEN,BEKEN,BEBEZ,BEVVVO,BEHIDDEN from SYSADM.BETRIEBE WHERE BEHIDDEN=0 OR BEHIDDEN IS NULL"
                                         :  "select BEKKEN,BEKEN,BEBEZ,BEVVVO,BEHIDDEN from SYSADM.BETRIEBE WHERE (BEHIDDEN=0 OR BEHIDDEN IS NULL) AND BEKEN='" + commonId + "'"
        runMovetaSQLQueryCmdLineConvertToUTF8InstallDbIfNeccessary(query).then(rows => {
            let businesses = processBusinessRows(rows);
            res(businesses);
        }).catch(err => {
            rej(err);
        });
    });
}

export async function readPatientsFromMovetaDB(commonId: string|undefined): Promise<Array<MovetaPatientChunk>> {
    return new Promise((res, rej) => {
        let query = commonId == undefined ? "select PAKEN,PATKEN,PATNA,PATOT,PAERFDAT,PAAENDAT,PATEXT,PANR,PACHIP,PALEBENSNR,PATIERART from SYSADM.PATIENTEN WHERE PAHIDDEN=0 or PAHIDDEN IS NULL"
                                         :  "select PAKEN,PATKEN,PATNA,PATOT,PAERFDAT,PAAENDAT,PATEXT,PANR,PACHIP,PALEBENSNR,PATIERART from SYSADM.PATIENTEN WHERE (PAHIDDEN=0 OR PAHIDDEN IS NULL) AND PAKEN='" + commonId + "'"
        runMovetaSQLQueryCmdLineConvertToUTF8InstallDbIfNeccessary(query).then(rows => {
            let patients = processPatientRows(rows);
            res(patients);
        }).catch(err => {
            rej(err);
        });
    });
}

export async function readReportableDrugListFromMovetaDB(commonId: string|undefined): Promise<Array<MovetaDrugChunk>> {
    return new Promise((res, rej) => {
        let query = commonId == undefined ? "select AKEN,ASUCH,ABEZ,AMEN,APCK,AZULASSUNG,APACKUNGSID from SYSADM.ARZNEIEN WHERE AZULASSUNG IS NOT NULL AND AHIDDEN=0"
                                        :   "select AKEN,ASUCH,ABEZ,AMEN,APCK,AZULASSUNG,APACKUNGSID from SYSADM.ARZNEIEN WHERE (AZULASSUNG IS NOT NULL AND AHIDDEN=0) AND AKEN='" + commonId + "'";
        runMovetaSQLQueryCmdLineConvertToUTF8InstallDbIfNeccessary(query).then(rows => {
            let drugs = processDrugRows(rows);
            res(drugs);
        }).catch(err => {
            rej(err);
        });
    });
}

export async function readCustomersFromMovetaDB(commonId: string|undefined, includeHidden = false): Promise<Array<MovetaCustomerChunk>> {
    return new Promise((res, rej) => {
        let query = commonId == undefined ? "select KKEN1,KNR,KNAM1,KNAM2,KSUCH,KSTR,KPLZ,KORT,KTEL,KTEL2,KTELHANDY,KTEXT,KMEMO,KTELFAX,KEMAIL,KGEBDAT,KKGR FROM SYSADM.KUNDEN" + ((!includeHidden) ? " WHERE KHIDDEN=0 OR KHIDDEN IS NULL" : "")
                                        :  "select KKEN1,KNR,KNAM1,KNAM2,KSUCH,KSTR,KPLZ,KORT,KTEL,KTEL2,KTELHANDY,KTEXT,KMEMO,KTELFAX,KEMAIL,KGEBDAT,KKGR FROM SYSADM.KUNDEN WHERE KKEN1='" + commonId + "'" + ((!includeHidden) ? " AND (KHIDDEN=0 OR KHIDDEN IS NULL)" : "") 

        runMovetaSQLQueryCmdLineConvertToUTF8InstallDbIfNeccessary(query).then(rows => {
            let customers = processCustomerRows(rows);
            res(customers);
        }).catch(err => {
            rej(err);
        });
    });
}