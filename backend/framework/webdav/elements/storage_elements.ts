import { CARDDAV_NAMESPACE, DAV_NAMESPACE, WebdavHref, WebdavPropertyValue, WebdavReport, WebdavReportType, WebdavSupportedReport, XmlNamespace } from "./xml/webdav_xmlelements";
import crypto = require('crypto');

export enum WebdavSResourceType {
    COLLECTION,
    RESOURCE,
    PRINCIPAL,
    ADDRESS_BOOK
}


/**
 * This class defines a dead property of a WEBDAV resource stored in our local storage.
 */
export class WebdavSProperty {
    constructor(
        public propertyName: string,
        public propertyValue: Uint8Array
    ) {

    }
}

export class WebdavSResource {

    constructor(
        public resourceUri: WebdavHref,
        public type: WebdavSResourceType[],
        public properties: WebdavSProperty[] = [],
        public content: Uint8Array | undefined
    ) {

    }

    generateProperties(): WebdavPropertyValue[] {
        return [];
    }

    getEtag(): string {
        if (this.content) {
            return crypto.createHash("sha256").update(this.content).digest("hex")
        } else {
            return "";
        }
    }

    belongsTo(resourceUri: WebdavHref) {
        return this.resourceUri.belongsTo(resourceUri);
    }
}

export class WebdavSPrincipal extends WebdavSResource {
    constructor(
        public resourceUri: WebdavHref,
        public properties: WebdavSProperty[] = [],
        public content: Uint8Array | undefined,
        public principalUsername: string,
        public principalpassword: string,
    ) {
        super(resourceUri, [WebdavSResourceType.PRINCIPAL], properties, content);
    }

    generateProperties(): WebdavPropertyValue[] {
        return [
            new WebdavPropertyValue(new XmlNamespace(DAV_NAMESPACE), "displayname", new TextEncoder().encode(this.principalUsername))
        ];
    }
}

export class WebdavSContact extends WebdavSResource {
    constructor(
        public resourceUri: WebdavHref,
        public type: WebdavSResourceType[],
        public properties: WebdavSProperty[] = [],
        public firstName: string,
        public surName: string,
        public phoneNumer: string,
        public street: string,
        public plz: string,
        public place: string,
        public changed: number
    ) {
        super(resourceUri, [WebdavSResourceType.PRINCIPAL], properties, new TextEncoder().encode("BEGIN:VCARD\r\n\
VERSION:3.0\r\n\
N:" + surName + ";" + firstName + ";;;\r\n\
FN:" + firstName + " " + surName + "\r\n\
TEL;TYPE=WORK,VOICE:" + phoneNumer + "\r\n\
ADR;TYPE=HOME:;;" + street + ";" + place + ";DE;" + plz + ";Germany\r\n\
UID:" + resourceUri.href + "\r\n\
END:VCARD\r\n"));
    }

    generateProperties(): WebdavPropertyValue[] {
        let displayname = this.firstName + " " + this.surName;
        if (displayname == " ") {
            displayname = "unknown"
        }

        return [
            new WebdavPropertyValue(new XmlNamespace(DAV_NAMESPACE), "displayname", new TextEncoder().encode(displayname)),
            new WebdavPropertyValue(new XmlNamespace(DAV_NAMESPACE), "getcontenttype", new TextEncoder().encode("text/vcard; version=3.0")),
            new WebdavPropertyValue(new XmlNamespace(DAV_NAMESPACE), "getcontentlength", new TextEncoder().encode(this.content!.length + "")),
            new WebdavPropertyValue(new XmlNamespace(DAV_NAMESPACE), "getetag", new TextEncoder().encode("\"" + this.getEtag() + "\"")),

            new WebdavPropertyValue(new XmlNamespace(CARDDAV_NAMESPACE), "address-data", this.content, true)
        ];
    }
}

export class WebdavSAddressBook extends WebdavSResource {

    public ctag: string = "7"; // TODO Implement
    public syncToken: number = 0;

    constructor(
        public resourceUri: WebdavHref,
        public properties: WebdavSProperty[] = [],
        public content: Uint8Array | undefined
    ) {
        super(resourceUri, [
            WebdavSResourceType.COLLECTION,
            WebdavSResourceType.ADDRESS_BOOK
        ], properties, content)
    }

    generateProperties(): WebdavPropertyValue[] {
        return [
            new WebdavPropertyValue(new XmlNamespace(DAV_NAMESPACE), "supported-report-set", [
                new WebdavSupportedReport(
                    new WebdavReport(WebdavReportType.ADDRESSBOOK_QUERY)
                ),
                new WebdavSupportedReport(
                    new WebdavReport(WebdavReportType.SYNC_COLLECTION)
                ),
                new WebdavSupportedReport(
                    new WebdavReport(WebdavReportType.ADDRESSBOOK_MULTIGET)
                )
            ]
            ),
            new WebdavPropertyValue(new XmlNamespace(DAV_NAMESPACE), "getctag", new TextEncoder().encode(
                this.ctag
            )),
            new WebdavPropertyValue(new XmlNamespace(DAV_NAMESPACE), "sync-token", this.getSyncTokenUri()),            
        ];
    }

    updateSyncToken(newToken: number) {
        this.syncToken = newToken;
    }

    getSyncTokenUri(): WebdavHref {
        return new WebdavHref("/sync/" + this.syncToken);
    }

    static syncTokenFromUri(url: URL): number {
        return parseInt(url.pathname.split("/sync/")[1]);
    }
}