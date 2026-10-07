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

class VCardAttribute {

    public static fromLine(line: string) {
        let name = line.split(":")[0].split(";")[0];
        let attrGroup = name.includes(".") ? name.split(".")[0] : "";
        name = name.includes(".") ? name.split(".")[1] : name;

        let value = line.split(":")[1].split(";");
        const reProp = /;([a-zA-Z0-9_-]+)=([^;:]+)/g;
        let properties: Record<string, string[]> = {};
        for (let [_, key, val] of line.matchAll(reProp)) {
            if (key in properties) {
                properties[key].push(val);
            } else {
                properties[key] = [val];
            }
        }
        let attr = new VCardAttribute(attrGroup, name, value, properties);
        return attr;
    }

    constructor(private _attributeGroup: string, private _name: string, private _value: string[], private _properties: Record<string, string[]>) {}

    toString() {
        let line = (this._attributeGroup != "" ? this._attributeGroup + "." : "") + this._name;
        for (let [propName, propVal] of Object.entries(this._properties)) {
            for (let val of propVal) {
                line += ";" + propName + "=" + val;
            }
        }
        line += ":" + this._value.join(";");
        return line;
    }

    get name() {
        return this._name;
    }
    get value() {
        return this._value;
    }
    get properties() {
        return this._properties;
    }
    get attributeGroup() {
        return this._attributeGroup;
    }
}

export class VCard3 {

    private attributes: VCardAttribute[] = [];

    constructor(attributes: VCardAttribute[])
    {
        this.attributes = attributes;
    }

    public static construct(
        firstName: string,
        surName: string,
        fullName: string,
        tel: VCard3Tel[],
        addr: VCard3Adr[],
        uid: string,
        photoB64: string | undefined,
        note: string | undefined,
        prodid: string | undefined,
        org: string | undefined
    ) {
        let attributes = [];
        attributes.push(new VCardAttribute("", "BEGIN", ["VCARD"], {}));
        attributes.push(new VCardAttribute("", "VERSION", ["3.0"], {}));
        attributes.push(new VCardAttribute("", "N", [surName, firstName, "", "", ""], {}));
        attributes.push(new VCardAttribute("", "FN", [fullName], {}));
        attributes.push(...tel.map(t => new VCardAttribute("", "TEL", [t.number], {"TYPE": t.type})));
        attributes.push(...addr.map(a => new VCardAttribute("", "ADR", ["", "", a.street, a.place, "DE", a.plz, "Germany"], {"TYPE": a.type})));
        attributes.push(new VCardAttribute("", "UID", [uid], {}));
        if (photoB64) {
            let imageFormat = photoB64.split("data:image/")[1].split(";base64,")[0].toUpperCase();
            let imageBase64 = photoB64.split(";base64,")[1];
            attributes.push(new VCardAttribute("", "PHOTO", [imageBase64], {"TYPE": [imageFormat], "ENCODING": ["b"]}))
        }
        if (prodid) {
            attributes.push(new VCardAttribute("", "PRODID", [escapeVcardText(prodid)], {}));
        }
        if (org) {
            attributes.push(new VCardAttribute("", "ORG", [org], {}));
        }
        if (note) {
            attributes.push(new VCardAttribute("", "NOTE", [escapeVcardText(note)], {}));
        }
        attributes.push(new VCardAttribute("", "END", ["VCARD"], {}));
        return new VCard3(attributes);
    }

    private allAttributes() {
        return this.attributes;
    }

    public toString(): string {
        let vcard = "";
        for (let attr of this.allAttributes()) {
            vcard += attr.toString() + "\r\n";
        }
        vcard += "";
        return vcard;
    }

    public static fromString(vcard: string): VCard3 | undefined {
        if (!vcard.startsWith("BEGIN:VCARD") || !vcard.endsWith("END:VCARD\r\n")) {
            return undefined;
        }

        let attributes: VCardAttribute[] = [];
        let lines = vcard.split("\r\n");

        for (let i = 0; i < lines.length; i++) {
            let line = lines[i];
            while (i < lines.length - 1 && lines[i+1].startsWith(" ")) {
                let nextLine = lines[++i].match(/ +(.*)/)![1]
                line += nextLine;
            }
            if (line != "" && line.includes(":")) {
                let attribute = VCardAttribute.fromLine(line);
                attributes.push(attribute);
            }
        }

        return new VCard3(attributes);
    }

    get firstName() { return this.attributes.find(a => a.name == "N")?.value[1] ?? ""; }
    get surName() { return this.attributes.find(a => a.name == "N")?.value[0] ?? ""; }
    get fullName() { return this.attributes.find(a => a.name == "FN")?.value[0] ?? ""; }
    get uid() { return this.attributes.find(a => a.name == "UID")?.value[0] ?? ""; }
    get note() { return unescapeVcardText(this.attributes.find(a => a.name == "NOTE")?.value[0] ?? ""); }
    get prodid() { return unescapeVcardText(this.attributes.find(a => a.name == "PRODID")?.value[0] ?? ""); }
    get org() { return this.attributes.find(a => a.name == "ORG")?.value[0] ?? ""; }
    get photoB64() {
        let attr = this.attributes.find(a => a.name == "PHOTO");
        if (attr) {
           return "data:image/" + attr.properties['TYPE'] + ";base64," + attr.value[0];
        }
        return "";
    }

    get tel() {
        let tels: VCard3Tel[] = [];
        let attributes = this.attributes.filter(a => a.name == "TEL");
        for (let attr of attributes) {
            tels.push({
                number: attr.value[0],
                type: attr.properties["TYPE"].map(t => t.split(",").map(t => VCard3TelType[(t as keyof typeof VCard3TelType)])).flat()
            });
        }
        return tels;
    }
    get addr() {
        let tels: VCard3Adr[] = [];
        let attributes = this.attributes.filter(a => a.name == "ADR");
        for (let attr of attributes) {
            tels.push({
                street: attr.value[2],
                place: attr.value[3],
                plz: attr.value[5],
                type: attr.properties["TYPE"].map(t => t.split(",").map(t => VCard3AdrType[(t as keyof typeof VCard3AdrType)])).flat()
            });
        }
        return tels;
    }
}