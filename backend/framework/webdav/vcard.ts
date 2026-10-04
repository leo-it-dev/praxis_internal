import { escapeVcardText, unescapeVcardText } from "../../utilities/utilities";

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
    place: string,
    plz: string
}

export class VCard3 {

    constructor(
        public firstName: string,
        public surName: string,
        public tel: VCard3Tel[],
        public addr: VCard3Adr[],
        public uid: string,
        public photoB64: string | undefined,
        public note: string | undefined,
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

    public static fromString(vcard: string): VCard3 | undefined {
        if (!vcard.startsWith("BEGIN:VCARD") || !vcard.endsWith("END:VCARD\r\n")) {
            return undefined;
        }

        let firstName = "", surName = "";
        let tel: VCard3Tel[] = [];
        let addr: VCard3Adr[] = [];
        let uid: string = "";
        let photoB64: string | undefined = undefined;
        let note: string = "";

        for (let line of vcard.split("\r\n")) {
            if (line.startsWith("VERSION:") && line.split("VERSION:")[1] != "3.0") {
                return undefined;
            }
            if (line.startsWith("N:")) {
                let match = line.match(/N:([^;]*);([^;]*);.*/)
                if (!match) return undefined;
                firstName = match[2];
                surName = match[1];
            }
            if (line.startsWith("TEL;")) {
                let match = line.match(/TEL;TYPE=([a-zA-Z]+):(.*)/)
                if (!match) return undefined;
                tel.push({
                    number: match[2],
                    type: (match[1].split(",") as (keyof typeof VCard3TelType)[]).map(e => VCard3TelType[e])
                });
            }
            if (line.startsWith("ADR;")) {
                let match = line.match(/ADR;TYPE=([a-zA-Z]+):;[^;]*;([^;]*);([^;]*);[^;]*;([^;]*);[^;]*/)
                if (!match) return undefined;
                addr.push({
                    type: (match[1].split(",") as (keyof typeof VCard3AdrType)[]).map(e => VCard3AdrType[e]),
                    street: match[2],
                    place: match[3],
                    plz: match[4],
                });
            }
            if (line.startsWith("UID:")) {
                uid = line.split("UID:")[1];
            }
            if (line.startsWith("PHOTO:")) {
                let match = line.match(/PHOTO;TYPE=([a-zA-Z]+);ENCODING=b:(.*)/)
                if (!match) return undefined;
                photoB64 = "data:image/" + match[1] + ";base64," + match[2];
            }
            if (line.startsWith("NOTE:")) {
                let match = line.match(/NOTE;(.*)/)
                if (!match) return undefined;
                note = unescapeVcardText(line.split("NOTE:")[1]);
            }
        }

        let vcardOut = new VCard3(firstName, surName, tel, addr, uid, photoB64, note);
        return vcardOut;
    }
}