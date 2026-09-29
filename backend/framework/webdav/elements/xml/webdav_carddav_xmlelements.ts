import { CARDDAV_NAMESPACE, IWebdavDeserializable, WebdavHref, WebdavProperty, WebdavPropRequestType, XmlNamespace, XmlNamespaceStore } from "./webdav_xmlelements";

/**
 *  Name:  addressbook-multiget
 *
 *  Namespace:  urn:ietf:params:xml:ns:carddav
 *
 *  Purpose:  CardDAV report used to retrieve specific address objects
 *     via their URIs.
 *
 *  Description:  See Section 8.7.
 *
 *  Definition:
 *
 *      <!ELEMENT addressbook-multiget ((DAV:allprop |
 *                                       DAV:propname |
 *                                       DAV:prop)?,
 *                                       DAV:href+)>
 */
export class WebdavAddressbookMultiget implements IWebdavDeserializable<WebdavAddressbookMultiget> {
    public ns: XmlNamespace = new XmlNamespace(CARDDAV_NAMESPACE)
    constructor(
        public type: WebdavPropRequestType = WebdavPropRequestType.ALLPROP,
        public prop: WebdavProperty | undefined = undefined,
        public href: WebdavHref[] = [] // at least one
    ) {

    }

    deserialize(body: any, parentNamespace: XmlNamespace, nsStore: XmlNamespaceStore): WebdavAddressbookMultiget {
        let propfindChild = Object.values(body)[0] as any;
        let xmlNamespace = new XmlNamespace().deserialize(propfindChild, parentNamespace, nsStore);

        for(let [childTag, child] of Object.entries(propfindChild)) {
            if (childTag.endsWith(":prop")) {
                this.type = WebdavPropRequestType.PROP;
                this.prop = new WebdavProperty().deserialize(child, xmlNamespace, nsStore);
            }
            if (childTag.endsWith(":allprop")) {
                this.type = WebdavPropRequestType.ALLPROP;
            }
            if (childTag.endsWith(":propname")) {
                this.type = WebdavPropRequestType.PROPNAME;
            }
            if (childTag.endsWith(":href")) {
                if (child instanceof Array) {
                    this.href = child.map(c => new WebdavHref().deserialize(c, xmlNamespace, nsStore));
                } else {
                    this.href.push(new WebdavHref().deserialize(child, xmlNamespace, nsStore));
                }
            }
        }

        this.ns = xmlNamespace;
        return this;
    }
}

export enum SyncCollectionLevel {
    L1, LINFINITE
}

/**
 *    Name:  sync-collection
 * 
 *    Namespace:  DAV:
 * 
 *    Purpose:  WebDAV report used to synchronize data between client and
 *       server.
 * 
 *    Description:  See Section 3.
 * 
 *    <!ELEMENT sync-collection (sync-token, sync-level, limit?, prop)>
 * 
 *    <!-- DAV:limit defined in RFC 5323, Section 5.17 -->
 *    <!-- DAV:prop defined in RFC 4918, Section 14.18 -->
 * 
 */
export class WebdavSyncCollection implements IWebdavDeserializable<WebdavSyncCollection> {
    public ns: XmlNamespace = new XmlNamespace(CARDDAV_NAMESPACE)
    constructor(
        public syncToken: string = "",
        public syncCollectionLevel = SyncCollectionLevel.L1,
        public limit: number | undefined = 1,
        public prop: WebdavProperty | undefined = undefined
    ) {

    }
    
    deserialize(body: any, parentNamespace: XmlNamespace, nsStore: XmlNamespaceStore): WebdavSyncCollection {
        let colChild = Object.values(body)[0] as any;
        let xmlNamespace = new XmlNamespace().deserialize(colChild, parentNamespace, nsStore);

        for(let [childTag, child] of Object.entries(colChild)) {
            if (childTag.endsWith(":sync-token")) {
                let syncUri = (child as any)[0] as string;
                if (syncUri.includes("/sync")) {
                    this.syncToken = new URL(new WebdavHref(syncUri).href).pathname.split("/sync/")[1];
                } else {
                    this.syncToken = "";
                }
            }
            if (childTag.endsWith(":sync-level")) {
                if ((child as any)[0] == "1") {
                    this.syncCollectionLevel = SyncCollectionLevel.L1;
                }
                else if ((child as any)[0] == "infinite") {
                    this.syncCollectionLevel = SyncCollectionLevel.LINFINITE;
                }
            }
            if (childTag.endsWith(":limit")) {
                this.limit = parseInt(child as string);
            }

            if (childTag.endsWith(":prop")) {
                this.prop = new WebdavProperty().deserialize(child, xmlNamespace, nsStore);
            }
        }

        this.ns = xmlNamespace;
        return this;
    }    
}
