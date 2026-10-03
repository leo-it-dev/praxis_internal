import { VCard3, VCard3AdrType, VCard3Tel } from "../vcard";
import { CALENDAR_NAMESPACE, CARDDAV_NAMESPACE, DAV_NAMESPACE, EWebdavUserPrivilege, WebdavHref, WebdavPropertyValue, WebdavReport, WebdavReportType, WebdavSupportedReport, XmlNamespace } from "./xml/webdav_xmlelements";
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
        public content: Uint8Array | undefined,
        public acl: Map<WebdavSPrincipal, EWebdavUserPrivilege[]> | undefined
    ) {

    }

    contentToString() {
        return new TextDecoder().decode(this.content);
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

    directChildOf(resourceUri: WebdavHref) {
        return this.resourceUri.directChildOf(resourceUri);
    }
}

export class WebdavSPrincipal extends WebdavSResource {
    constructor(
        public resourceUri: WebdavHref,
        public properties: WebdavSProperty[] = [],
        public content: Uint8Array | undefined,
        public principalUsername: string,
        public principalpassword: string,
        public acl: Map<WebdavSPrincipal, EWebdavUserPrivilege[]> | undefined
    ) {
        super(resourceUri, [WebdavSResourceType.PRINCIPAL], properties, content, acl);
    }

    generateProperties(): WebdavPropertyValue[] {
        return [
            new WebdavPropertyValue(new XmlNamespace(DAV_NAMESPACE), "displayname", new TextEncoder().encode(this.principalUsername))
        ];
    }
}

export class WebdavSContact extends WebdavSResource {
    constructor(
        public uid: string,
        public resourceUri: WebdavHref,
        public type: WebdavSResourceType[],
        public properties: WebdavSProperty[] = [],
        public firstName: string,
        public surName: string,
        public telephones: VCard3Tel[],
        public street: string,
        public plz: string,
        public place: string,
        public changed: number,
        public image: string | undefined,
        public note: string | undefined,
        public acl: Map<WebdavSPrincipal, EWebdavUserPrivilege[]> | undefined
    ) {
        let vcard = new VCard3(firstName, surName, telephones, [
            {
                place: place,
                plz: plz,
                street: street,
                type: [ VCard3AdrType.home ]
            }
        ], uid, image, note);

        super(resourceUri, [WebdavSResourceType.PRINCIPAL], properties, new TextEncoder().encode(vcard.toString()), acl);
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

    public syncToken: number = 0;

    constructor(
        public resourceUri: WebdavHref,
        public properties: WebdavSProperty[] = [],
        public content: Uint8Array | undefined,
        public acl: Map<WebdavSPrincipal, EWebdavUserPrivilege[]> | undefined,
        public displayName: string
    ) {
        super(resourceUri, [
            WebdavSResourceType.COLLECTION,
            WebdavSResourceType.ADDRESS_BOOK
        ], properties, content, acl)
    }

    generateProperties(): WebdavPropertyValue[] {
        let encoder = new TextEncoder();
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
            new WebdavPropertyValue(new XmlNamespace(CALENDAR_NAMESPACE), "getctag", encoder.encode(this.getSyncTokenUri().href)),
            new WebdavPropertyValue(new XmlNamespace(DAV_NAMESPACE), "sync-token", encoder.encode(this.getSyncTokenUri().href)),
            new WebdavPropertyValue(new XmlNamespace(DAV_NAMESPACE), "displayname", encoder.encode(this.displayName)),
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