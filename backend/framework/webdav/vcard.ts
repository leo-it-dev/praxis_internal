import { escapeVcardText } from "../../utilities/utilities";

export enum VCard3TelType {
    home = 'home',
    msg = 'msg',
    work = 'work',
    pref = 'pref',
    voice = 'voice',
    fax = 'fax',
    cell = 'cell',
    video = 'video',
    pager = 'pager',
    bbs = 'bbs',
    modem = 'modem',
    car = 'car',
    isdn = 'isdn',
    pcs = 'pcs'
}

export enum VCard3AdrType {
   dom = 'dom',
   intl = 'intl',
   postal = 'postal',
   parcel = 'parcel',
   home = 'home',
   work = 'work',
   pref = 'pref'
}

export type VCard3Tel = {
    type: VCard3TelType[],
    number: string
}

export type VCard3Adr = {
    type: VCard3AdrType[],
    street: string,
    place: String,
    plz: string
}

export class VCard3 {

    constructor(
        private firstName: string,
        private surName: string,
        private tel: VCard3Tel[],
        private addr: VCard3Adr[],
        private uid: string,
        private photoB64: string | undefined,
        private note: string | undefined,
    ) {}

    public toString(): string {
        let vcard = "BEGIN:VCARD\r\n\
VERSION:3.0\r\n\
N:" + this.surName + ";" + this.firstName + ";;;\r\n\
FN:" + this.firstName + " " + this.surName + "\r\n";

        for (let tel of this.tel) {
            let typeConcat = tel.type.join(',');
            vcard += "TEL;TYPE=" + typeConcat + ":" + tel.number + "\r\n";
        }

        for (let adr of this.addr) {
            let typeConcat = adr.type.join(',');
            vcard += "ADR;TYPE=" + typeConcat + ":;;" + adr.street + ";" + adr.place + ";DE;" + adr.plz + ";Germany" + "\r\n";
        }

        vcard += "UID:" + this.uid + "\r\n";

        if (this.photoB64) {
            let imageFormat = this.photoB64.split("data:image/")[1].split(";base64,")[0].toUpperCase();
            let imageBase64 = this.photoB64.split(";base64,")[1];
            vcard += "PHOTO;TYPE=" + imageFormat + ";ENCODING=b:" + imageBase64 + "\r\n";
        }

        if (this.note) {
            vcard += "NOTE:" + escapeVcardText(this.note) + "\r\n"
        }
        vcard += "END:VCARD\r\n";;

        return vcard;
    }
}