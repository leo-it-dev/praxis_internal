import { CARDDAV_NAMESPACE, IWebdavDeserializable, IWebdavSerializable, WebdavHref, WebdavProperty, WebdavPropRequestType, XmlNamespace, XmlNamespaceStore } from "./webdav_xmlelements";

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
                this.href.push(new WebdavHref().deserialize(child, xmlNamespace, nsStore));
            }
        }

        this.ns = xmlNamespace;
        return this;
    }
}