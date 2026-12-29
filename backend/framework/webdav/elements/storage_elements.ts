import { EWebdavUserPrivilege, WebdavSResourceType } from "../../../../api_common/generic_types/vcard";
import { VCard3 } from "../../../../api_common/webdav/vcard3";
import { CALENDAR_NAMESPACE, CARDDAV_NAMESPACE, DAV_NAMESPACE, WebdavHref, WebdavPropertyValue, WebdavReport, WebdavReportType, WebdavSupportedReport, XmlNamespace } from "./xml/webdav_xmlelements";
import * as webdav from "../webdav_server";
import crypto = require('crypto');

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
        public content: Uint8Array | undefined,
        public acl: Map<WebdavHref, EWebdavUserPrivilege[]> | undefined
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
        public content: Uint8Array | undefined,
        public principalUsername: string,
        public principalPassword: string,
        public acl: Map<WebdavHref, EWebdavUserPrivilege[]> | undefined,
        public addressbookHome: WebdavHref
    ) {
        super(resourceUri, [WebdavSResourceType.PRINCIPAL], content, acl);
    }

    generateProperties(): WebdavPropertyValue[] {
        return [
            new WebdavPropertyValue(new XmlNamespace(DAV_NAMESPACE), "displayname", new TextEncoder().encode(this.principalUsername)),
            new WebdavPropertyValue(new XmlNamespace(CARDDAV_NAMESPACE), "addressbook-home-set", this.addressbookHome)
        ];
    }
}

export class WebdavSContact extends WebdavSResource {
    constructor(
        public uid: string,
        public resourceUri: WebdavHref,
        public type: WebdavSResourceType[],
        public vcard: VCard3,
        public acl: Map<WebdavHref, EWebdavUserPrivilege[]> | undefined,
        public changed: number
    ) {
        super(resourceUri, [WebdavSResourceType.PRINCIPAL], new TextEncoder().encode(vcard.toString()), acl);
    }

    generateProperties(): WebdavPropertyValue[] {
        let displayname = this.vcard.firstName + " " + this.vcard.surName;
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

export class DAVSyncToken {
    constructor(public change: number, public forceUpdateCounter: number) {}
    toString() {
        return this.forceUpdateCounter + "-" + this.change;
    }
    static fromString(syncToken: string) {
        if (syncToken.includes("-")) {
            let change = parseInt(syncToken.split("-")[1]);
            let fuc = parseInt(syncToken.split("-")[0]);

            if (Number.isNaN(change) ||Number.isNaN(fuc)) {
                return undefined;
            }
            return new DAVSyncToken(change, fuc);
        } else {
            let change = parseInt(syncToken);

            if (Number.isNaN(change)) {
                return undefined;
            }
            return new DAVSyncToken(change, 0);
        }
    }
}

export class WebdavSAddressBook extends WebdavSResource {

    private syncToken: number = 0;

    constructor(
        public resourceUri: WebdavHref,
        public content: Uint8Array | undefined,
        public acl: Map<WebdavHref, EWebdavUserPrivilege[]> | undefined,
        public displayName: string
    ) {
        super(resourceUri, [
            WebdavSResourceType.COLLECTION,
            WebdavSResourceType.ADDRESS_BOOK
        ], content, acl)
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

    getSyncToken(): number {
        return this.syncToken;
    }

    updateSyncToken(newToken: number) {
        this.syncToken = newToken;
    }

    getSyncTokenUri(): WebdavHref {
        return new WebdavHref("/sync/" + this.displayName + "/" + (new DAVSyncToken(this.syncToken, webdav.FORCE_UPDATE_COUNTER)).toString(), WebdavSResourceType.RESOURCE);
    }

    static syncTokenFromUri(url: URL): DAVSyncToken | undefined {
        return DAVSyncToken.fromString(url.pathname.split("/sync/")[1].split("/")[1]);
    }
}