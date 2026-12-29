import { EWebdavUserPrivilege, WebdavSResourceType } from "../../../../../api_common/generic_types/vcard";
import { escapeXml, unescapeXml } from "../../../../utilities/xml";
import { getWebdavServeDomain } from "../../webdav_server";

export const DAV_NAMESPACE_HREF = "DAV:";
export const DAV_NAMESPACE = "D:";

export const CALENDAR_NAMESPACE = "E:";
export const CALENDAR_NAMESPACE_HREF = "http://calendarserver.org/ns/";

export const CARDDAV_NAMESPACE_HREF = "urn:ietf:params:xml:ns:carddav";
export const CARDDAV_NAMESPACE = "C:";


export interface IWebdavSerializable {
    serialize(nsStore?: XmlNamespaceStore): string;
}
export interface IWebdavDeserializable<T> {
    deserialize(body: any, parentNamespace: XmlNamespace, nsStore: XmlNamespaceStore): T;
}

function buildTag(tagname: string, currentNamespace: XmlNamespace, nsStore?: XmlNamespaceStore): [string, string] {
    let openingTag = "<" + currentNamespace.nsName + tagname;
    if (nsStore) {
        for(let [name, href] of nsStore.getAllNamespaces()) {
            openingTag += " xmlns:" + name.split(":")[0] + "=\"" + href + "\""
        }
    }
    openingTag += ">";
    let endTag = "</" + currentNamespace.nsName + tagname + ">";
    return [openingTag, endTag];
}

function buildEmptyTag(tagname: string, currentNamespace: XmlNamespace, nsStore?: XmlNamespaceStore): string {
    let tag = "<" + currentNamespace.nsName + tagname;
    if (nsStore) {
        for(let [name, href] of nsStore.getAllNamespaces()) {
            tag += " xmlns:" + name.split(":")[0] + "=\"" + href + "\""
        }
    }
    return tag + "/>";
}


export enum WebdavPropRequestType {
    PROP = "PROP",
    PROPNAME = "PROPNAME",
    ALLPROP = "ALLPROP"
}

export enum WebdavPropfindDepth {
    D0 = "0",
    D1 = "1",
    DINFINITY = "infinity"
}

export class XmlNamespaceStore {
    private xmlNamespaces: Map<string, string> = new Map<string, string>();
    public registerNamespace(name: string, href: string) {
        this.xmlNamespaces.set(name, href);
    }
    public getNamespaceHref(name: string) {
        return this.xmlNamespaces.get(name) || "";
    }
    public getAllNamespaces() {
        return this.xmlNamespaces.entries();
    }
}

/**
 * @note No direct definition in RFC4918 as this is defined by XML
 */
export class XmlNamespace implements IWebdavDeserializable<XmlNamespace> {
    constructor(
        public nsName: string = "",
    ) {

    }

    deserialize(body: any, parentNamespace: XmlNamespace, nsRegister: XmlNamespaceStore): XmlNamespace {
        this.nsName = parentNamespace.nsName;
        if (body instanceof Object && "$" in body) {
            let attributeChild = body["$"];
            let ns = Object.entries(attributeChild).find(e => e[0].startsWith("xmlns"));
            if (ns) {
                if (ns[0].includes("xmlns:")) {
                    // named namespace
                    this.nsName = ns[0].split("xmlns:")[1] + ":";
                    nsRegister.registerNamespace(this.nsName, ns[1] as string);
                } else {
                    // default namespace
                    this.nsName = "";
                    nsRegister.registerNamespace(this.nsName, ns[1] as string);
                }
            }
        }
        return this;
    }
}

/**
  * Name:   status
  *
  * Purpose:   Holds a single HTTP status-line.
  *
  * Value:   status-line (defined in Section 6.1 of [RFC2616])
  *
  * @note <!ELEMENT status (#PCDATA) >
 */
export class WebdavStatus implements IWebdavSerializable {
    constructor(
        public httpStatusLine: string
    ) {

    }
    serialize(): string {
        let [openTag, closeTag] = buildTag("status", new XmlNamespace(DAV_NAMESPACE));
        return openTag + escapeXml(this.httpStatusLine) + closeTag + "\r\n";
    }
}

/**
 *  Name:   href
 *
 *  Purpose:   MUST contain a URI or a relative reference.
 *
 *  Description:   There may be limits on the value of 'href' depending
 *     on the context of its use.  Refer to the specification text where
 *     'href' is used to see what limitations apply in each case.
 *
 *  Value:   Simple-ref
 *
 *
 * @note  <!ELEMENT href (#PCDATA)>
 */
export class WebdavHref implements IWebdavSerializable, IWebdavDeserializable<WebdavHref> {
    public href: string = "";

    pathToUrl(path: string, type: WebdavSResourceType|undefined): string {
        if ((type == WebdavSResourceType.COLLECTION || type == WebdavSResourceType.ADDRESS_BOOK ||type == WebdavSResourceType.PRINCIPAL) && !path.endsWith("/")) {
            path += "/";
        }
        if (type == WebdavSResourceType.RESOURCE && path.endsWith("/")) {
            path = path.substring(0, path.length - 1);
        }
        if (path) {
            if (path.startsWith("http://") || path.startsWith("https://")) {
                return path;
            } else if (path.startsWith("/")) {
                return getWebdavServeDomain() + path;
            }
        }
        return "";
    }

    urlToPath(url: string) {
        return new URL(url).pathname;
    }

    constructor(
        href: string = "",
        private type: WebdavSResourceType | undefined = undefined
    ) {
        this.href = this.pathToUrl(href, type);
    }

    get path(): string {
        return this.urlToPath(this.href);
    }

    serialize(): string {
        let [openTag, closeTag] = buildTag("href", new XmlNamespace(DAV_NAMESPACE));
        return openTag + escapeXml(this.href) + closeTag + "\r\n";
    }

    deserialize(body: any, parentNamespace: XmlNamespace, nsStore: XmlNamespaceStore): WebdavHref {
        if (typeof(body) == 'string') { // no namespace, xml parser gave us the string directly
            this.href = this.pathToUrl(decodeURI(unescapeXml(body)), this.type);
        } else { // namespaced
            new XmlNamespace().deserialize(body, parentNamespace, nsStore);
            this.href = this.pathToUrl(decodeURI(unescapeXml(body._)), this.type);
        }
        return this;
    }

    belongsTo(resourceUri: WebdavHref) {
        let thisPath = this.href;
        let basePath = resourceUri.href;
        if (thisPath.endsWith("/")) {
            thisPath = thisPath.substring(0, thisPath.length - 1)
        }
        if (basePath.endsWith("/")) {
            basePath = basePath.substring(0, basePath.length - 1)
        }
        let thisPathParts = thisPath.split("/");
        let baseUriParts = basePath.split("/");

        if (thisPathParts.length < baseUriParts.length) {
            return false;
        }
        for(let i = 0; i < baseUriParts.length; i++) {
            if (thisPathParts[i] != baseUriParts[i]) {
                return false;
            }
        }
        return true;
    }

    directChildOf(resourceUri: WebdavHref) {
        let thisPath = this.href;
        let basePath = resourceUri.href;
        if (thisPath.endsWith("/")) {
            thisPath = thisPath.substring(0, thisPath.length - 1)
        }
        if (basePath.endsWith("/")) {
            basePath = basePath.substring(0, basePath.length - 1)
        }
        let thisPathParts = thisPath.split("/");
        let baseUriParts = basePath.split("/");

        if (thisPathParts.length != baseUriParts.length + 1) {
            return false;
        }
        for(let i = 0; i < baseUriParts.length; i++) {
            if (thisPathParts[i] != baseUriParts[i]) {
                return false;
            }
        }
        return true;
    }

    parent() {
        let href = this.href.endsWith("/") ? this.href.substring(0, this.href.length-1) : this.href;
        let pathSplit = new URL(href).pathname.split("/");
        let path = pathSplit.slice(0, pathSplit.length - 1).join("/");
        return new WebdavHref(path, WebdavSResourceType.COLLECTION);
    }
}

/**
 *  Name:   error
 *
 *  Purpose:   Error responses, particularly 403 Forbidden and 409
 *     Conflict, sometimes need more information to indicate what went
 *     wrong.  In these cases, servers MAY return an XML response body
 *     with a document element of 'error', containing child elements
 *     identifying particular condition codes.
 *
 *  Description:   Contains at least one XML element, and MUST NOT
 *     contain text or mixed content.  Any element that is a child of the
 *     'error' element is considered to be a precondition or
 *     postcondition code.  Unrecognized elements MUST be ignored.
 *
 * @note <!ELEMENT error ANY >
 */
export class WebdavError implements IWebdavSerializable {
    constructor(
        public error: IWebdavSerializable
    ) {

    }
    serialize(nsStore?: XmlNamespaceStore): string {
        let [openTag, closeTag] = buildTag("error", new XmlNamespace(DAV_NAMESPACE), nsStore);
        return openTag + "\r\n" + this.error.serialize() + closeTag + "\r\n";
    }
}


export class WebdavPropertyValue implements IWebdavSerializable, IWebdavDeserializable<WebdavPropertyValue> {
    constructor(
        public ns: XmlNamespace = new XmlNamespace(""),
        public propertyName: string = "",
        public propertyValue: Uint8Array | IWebdavSerializable | Array<IWebdavSerializable> | undefined = undefined,
        public escapeCdata: boolean = false
    ) {

    }
    serialize(): string {
        if (this.propertyValue) {
            let serial = "";
            if (this.propertyValue instanceof Uint8Array) {
                if (this.escapeCdata) {
                    serial += "<![CDATA[" + new TextDecoder().decode(this.propertyValue) + "]]>\r\n";
                } else {
                    serial += escapeXml(new TextDecoder().decode(this.propertyValue)) + "\r\n";
                }
            } else if (this.propertyValue instanceof Array) {
                this.propertyValue.forEach(prop => serial += prop.serialize());
            } else {
                serial += this.propertyValue.serialize();
            }

            if (serial == "") {
                let tag = buildEmptyTag(this.propertyName, this.ns);
                serial = tag + "\r\n";
            } else {
                let [openTag, closeTag] = buildTag(this.propertyName, this.ns);
                serial = openTag + "\r\n" + serial + closeTag + "\r\n";
            }

            return serial;
        } else {
            return "<" + this.ns.nsName + this.propertyName + "/>\r\n";
        }
    }

    deserialize(body: any, parentNamespace: XmlNamespace, nsStore: XmlNamespaceStore): WebdavPropertyValue {
        let propChild = Object.values(body[1])[0] as any;
        new XmlNamespace().deserialize(propChild, parentNamespace, nsStore);
        let namespaceName = (body[0] as string).includes(":") ? ((body[0] as string).split(":")[0] + ":") : "";
        this.ns = new XmlNamespace(namespaceName);
        this.propertyName = namespaceName == "" ? body[0] : body[0].split(namespaceName)[1];
        this.propertyValue = undefined;
        return this;
    }
}

/**
 * Name:   prop
 *
 * Purpose:   Contains properties related to a resource.
 *
 * Description:   A generic container for properties defined on
 *    resources.  All elements inside a 'prop' XML element MUST define
 *    properties related to the resource, although possible property
 *    names are in no way limited to those property names defined in
 *    this document or other standards.  This element MUST NOT contain
 *    text or mixed content.
 *
 * @note <!ELEMENT prop ANY >
 */
export class WebdavProperty implements IWebdavSerializable, IWebdavDeserializable<WebdavProperty>  {
    public ns: XmlNamespace = new XmlNamespace(DAV_NAMESPACE)

    constructor(
        public propVals: WebdavPropertyValue[] = []
    ) {

    }
    serialize(): string {
        let [openTag, closeTag] = buildTag("prop", this.ns);
        let serial = openTag + "\r\n";
        for (let prop of this.propVals) {
            serial += prop.serialize();
        }
        serial += closeTag + "\r\n";
        return serial;
    }

    deserialize(body: any, parentNamespace: XmlNamespace, nsStore: XmlNamespaceStore): WebdavProperty {
        let propChild = Object.values(body)[0] as any;
        this.ns = new XmlNamespace().deserialize(propChild, parentNamespace, nsStore);
        for (let object of Object.entries(propChild)) {
            if (object[0] == "$") continue;
            let propValue = new WebdavPropertyValue().deserialize(object, this.ns, nsStore);
            this.propVals.push(propValue);
        }
        return this;
    }
}

/**
 * 
 * Name:   include
 *
 *  Purpose:   Any child element represents the name of a property to be
 *     included in the PROPFIND response.  All elements inside an
 *     'include' XML element MUST define properties related to the
 *     resource, although possible property names are in no way limited
 *     to those property names defined in this document or other
 *     standards.  This element MUST NOT contain text or mixed content.
 *
 * @note <!ELEMENT include ANY >
 */
export class WebdavInclude implements IWebdavDeserializable<WebdavInclude> {
    constructor(
        public propertyNames: string[] = []
    ) {

    }
    deserialize(body: any, parentNamespace: XmlNamespace, nsStore: XmlNamespaceStore): WebdavInclude {
        let includeChild = Object.values(body)[0] as any;
        for (let object of Object.entries(includeChild)) {
            let propertyName = object[0].split(parentNamespace.nsName)[1];
            this.propertyNames.push(propertyName);
        }
        return this;
    }
}

/**
 *  Name:   propfind
 *
 *  Purpose:   Specifies the properties to be returned from a PROPFIND
 *     method.  Four special elements are specified for use with
 *     'propfind': 'prop', 'allprop', 'include', and 'propname'.  If
 *     'prop' is used inside 'propfind', it MUST NOT contain property
 *     values.
 *
 * @note <!ELEMENT propfind ( propname | (allprop, include?) | prop ) >
 */
export class WebdavPropfind implements IWebdavDeserializable<WebdavPropfind> {
    public ns: XmlNamespace = new XmlNamespace(DAV_NAMESPACE)
    constructor(
        public type: WebdavPropRequestType = WebdavPropRequestType.ALLPROP,
        public prop: WebdavProperty | undefined = undefined,
        public include: WebdavInclude | undefined = undefined,
    ) {

    }

    deserialize(body: any, parentNamespace: XmlNamespace, nsStore: XmlNamespaceStore): WebdavPropfind {
        let propfindChild = Object.values(body)[0] as any;

        let xmlNamespace = new XmlNamespace().deserialize(propfindChild, parentNamespace, nsStore);
        if (xmlNamespace.nsName + "prop" in propfindChild) {
            this.type = WebdavPropRequestType.PROP;
            this.prop = new WebdavProperty().deserialize(propfindChild[xmlNamespace.nsName + "prop"], xmlNamespace, nsStore);
        }
        if (xmlNamespace.nsName + "allprop" in propfindChild) {
            let xml = propfindChild[xmlNamespace.nsName + "allprop"];
            this.type = WebdavPropRequestType.ALLPROP;
            if (xmlNamespace.nsName + "include" in xml) {
                this.include = new WebdavInclude().deserialize(xml[xmlNamespace.nsName + "include"], xmlNamespace, nsStore);
            }
        }
        if (xmlNamespace.nsName + "propname" in propfindChild) {
            this.type = WebdavPropRequestType.PROPNAME;
            // no body
        }

        this.ns = xmlNamespace;
        return this;
    }
}

/**
 * Name:   responsedescription
 *
 *  Purpose:   Contains information about a status response within a
 *     Multi-Status.
 *
 *  Description:   Provides information suitable to be presented to a
 *     user.
 * 
 * @note  <!ELEMENT responsedescription (#PCDATA) >
 */
export class WebdavResponseDescription implements IWebdavSerializable  {
    constructor(
        public responseDescription: string
    ) {

    }
    serialize(): string {
        let [openTag, closeTag] = buildTag("responsedescription", new XmlNamespace(DAV_NAMESPACE));
        return openTag + "\r\n" + escapeXml(this.responseDescription) + "\r\n" + closeTag + "\r\n";
    }
}

/**
 * Name:   location
 *
 *  Purpose:   HTTP defines the "Location" header (see [RFC2616], Section
 *     14.30) for use with some status codes (such as 201 and the 300
 *     series codes).  When these codes are used inside a 'multistatus'
 *     element, the 'location' element can be used to provide the
 *     accompanying Location header value.
 *
 *  Description:   Contains a single href element with the same value
 *     that would be used in a Location header.
 *
 * @note <!ELEMENT location (href)>
 *
 */
export class WebdavLocation implements IWebdavSerializable  {
    constructor(
        public href: WebdavHref
    ) {

    }
    serialize(): string {
        let [openTag, closeTag] = buildTag("location", new XmlNamespace(DAV_NAMESPACE));
        return openTag + "\r\n" + this.href.serialize() + "\r\n" + closeTag + "\r\n";
    }
}

/**
 * 
 *  Name:   response
 *
 *  Purpose:   Holds a single response describing the effect of a method
 *     on resource and/or its properties.
 *
 *  Description:   The 'href' element contains an HTTP URL pointing to a
 *     WebDAV resource when used in the 'response' container.  A
 *     particular 'href' value MUST NOT appear more than once as the
 *     child of a 'response' XML element under a 'multistatus' XML
 *     element.  This requirement is necessary in order to keep
 *     processing costs for a response to linear time.  Essentially, this
 *     prevents having to search in order to group together all the
 *     responses by 'href'.  There are, however, no requirements
 *     regarding ordering based on 'href' values.  The optional
 *     precondition/postcondition element and 'responsedescription' text
 *     can provide additional information about this resource relative to
 *     the request or result.
 *
 * @note <!ELEMENT response (href, ((href*, status)|(propstat+)),
 *          error?, responsedescription? , location?) >
 */
export class WebdavResponse implements IWebdavSerializable  {
    constructor(
        public href: WebdavHref[],
        public error: WebdavError | undefined,
        public responsedescription: WebdavResponseDescription | undefined,
        public location: WebdavLocation | undefined,
        public status: WebdavStatus | undefined, 
        public propstat: WebdavPropStat[]
    ) {

    }
    serialize(): string {
        let [openTag, closeTag] = buildTag("response", new XmlNamespace(DAV_NAMESPACE));
        let serial = openTag + "\r\n";
        serial += this.href[0].serialize();

        if (this.propstat.length > 0) {
            for (let propstat of this.propstat) {
                serial += propstat.serialize();
            }
        } else {
            for (let i = 1; i < this.href.length; i++) {
                serial += this.href[i].serialize();
            }
            serial += this.status!.serialize();
        }
        if (this.error) {
            serial += this.error.serialize();
        }
        if (this.responsedescription) {
            serial += this.responsedescription.serialize();
        }
        if (this.location) {
            serial += this.location.serialize();
        }

        serial += closeTag + "\r\n";
        return serial;
    }
}

/**
 * Name:   propstat
 *
 *  Purpose:   Groups together a prop and status element that is
 *     associated with a particular 'href' element.
 *
 *  Description:   The propstat XML element MUST contain one prop XML
 *     element and one status XML element.  The contents of the prop XML
 *     element MUST only list the names of properties to which the result
 *     in the status element applies.  The optional precondition/
 *     postcondition element and 'responsedescription' text also apply to
 *     the properties named in 'prop'.
 *
 * @note <!ELEMENT propstat (prop, status, error?, responsedescription?) >
 */
export class WebdavPropStat implements IWebdavSerializable  {
    constructor(
        public prop: WebdavProperty,
        public status: WebdavStatus,
        public responseDescription: WebdavResponseDescription | undefined
    ) {

    }
    serialize(): string {
        let [openTag, closeTag] = buildTag("propstat", new XmlNamespace(DAV_NAMESPACE));
        let serial = openTag + "\r\n";

        serial += this.prop.serialize();

        serial += this.status.serialize();
        if (this.responseDescription) {
            serial += this.responseDescription.serialize();
        }
        serial += closeTag + "\r\n";
        return serial;
    }
}

/**
 * Name:   multistatus
 *
 *  Purpose:   Contains multiple response messages.
 *
 *  Description:   The 'responsedescription' element at the top level is
 *     used to provide a general message describing the overarching
 *     nature of the response.  If this value is available, an
 *     application may use it instead of presenting the individual
 *     response descriptions contained within the responses.
 *
 * @note <!ELEMENT multistatus (response*, responsedescription?)  >
 */
export class WebdavMultiStatus implements IWebdavSerializable {
    constructor(
        public response: WebdavResponse[],
        public responseDescription: WebdavResponseDescription | undefined,
        public syncToken: string | undefined = undefined
    ) {

    }
    serialize(nsStore: XmlNamespaceStore): string {
        let [openTag, closeTag] = buildTag("multistatus", new XmlNamespace(DAV_NAMESPACE), nsStore);
        let serial = openTag + "\r\n";
        if (this.responseDescription) {
            serial += this.responseDescription.serialize();
        }
        for (let response of this.response) {
            serial += response.serialize();
        }

        if (this.syncToken) {
            let [openTag, closeTag] = buildTag("sync-token", new XmlNamespace(DAV_NAMESPACE));
            serial += openTag + escapeXml(this.syncToken) + closeTag + "\r\n";
        }

        serial += closeTag + "\r\n";
        return serial;
    }
}

export enum WebdavReportType {
    ADDRESSBOOK_QUERY,
    SYNC_COLLECTION,
    ADDRESSBOOK_MULTIGET
}

/**
  *  <!ELEMENT supported-report report>
  */
export class WebdavSupportedReport implements IWebdavSerializable {
    constructor(
        public supportedReport: WebdavReport
    ) {

    } 
    
    serialize(nsStore?: XmlNamespaceStore): string {
        let [openTag, closeTag] = buildTag("supported-report", new XmlNamespace(DAV_NAMESPACE), nsStore);
        let serial = openTag + "\r\n";
        serial += this.supportedReport.serialize(nsStore);
        serial += closeTag + "\r\n";
        return serial;
    }
}

/**
 * <!ELEMENT report ANY>
 * ANY value: a report element type
 */
export class WebdavReport implements IWebdavSerializable {
    constructor(
        public queryType: WebdavReportType
    ) {

    }

    serialize(nsStore?: XmlNamespaceStore): string {
        let [openTag, closeTag] = buildTag("report", new XmlNamespace(DAV_NAMESPACE), nsStore);
        let serial = openTag + "\r\n";
        if (this.queryType == WebdavReportType.ADDRESSBOOK_QUERY) {
            serial += "<" + CARDDAV_NAMESPACE + "addressbook-query/>"
        }
        if (this.queryType == WebdavReportType.SYNC_COLLECTION) {
            serial += "<" + DAV_NAMESPACE + "sync-collection/>"
        }
        if (this.queryType == WebdavReportType.ADDRESSBOOK_MULTIGET) {
            serial += "<" + CARDDAV_NAMESPACE + "addressbook-multiget/>"
        }
        serial += closeTag + "\r\n";
        return serial;
    }
}




/**
 * PRECONDITION valid-sync-token
 */
export class WebdavPrecondValidSyncToken implements IWebdavSerializable {
    constructor(
    ) {

    }

    serialize(nsStore?: XmlNamespaceStore): string {
        let [openTag, closeTag] = buildTag("valid-sync-token", new XmlNamespace(DAV_NAMESPACE), nsStore);
        return openTag + closeTag + "\r\n";
    }
}

/**
 * <!-- DAV:current-user-privilege-set Property (Section 5.4) -->
 * <!ELEMENT current-user-privilege-set (privilege*)>
 * <!ELEMENT privilege ANY>
 */
export class WebdavCurrentUserPrivilege implements IWebdavSerializable {
    constructor(
        public privilages: EWebdavUserPrivilege[]
    ) {

    }
    
    serialize(nsStore?: XmlNamespaceStore): string {
        let ns = new XmlNamespace(DAV_NAMESPACE);
        let [openTagPriv, closeTagPriv] = buildTag("privilege", ns, nsStore);
        let serial = "";

        for (let priv of this.privilages) {
            let tagPrivSpec = buildEmptyTag(priv, ns, nsStore)
            serial += openTagPriv + tagPrivSpec + closeTagPriv + "\r\n";
        }

        return serial;
    }
}

/**
 * <!ELEMENT resource ( href, privilege )
 */
export class WebdavErrorResource implements IWebdavSerializable {
    
    constructor(
        public href: WebdavHref,
        public privilege: WebdavCurrentUserPrivilege
    ) {

    }
    
    serialize(nsStore?: XmlNamespaceStore): string {
        let ns = new XmlNamespace(DAV_NAMESPACE);
        let [openTagPriv, closeTagPriv] = buildTag("resource", ns, nsStore);
        return openTagPriv + "\r\n" + this.href.serialize() + this.privilege.serialize() + closeTagPriv + "\r\n";
    }
}

/**
 * <!ELEMENT need-privileges (resource)* >
 * 
 * <D:need-privileges>
 *   <D:resource>
 *       <D:href>/contacts/</D:href>
 *       <D:privilege>
 *           <D:read/>
 *       </D:privilege>
 *   </D:resource>
 * </D:need-privileges>
 */
export class WebdavNeedPrivileges implements IWebdavSerializable {
    constructor(
        public privilegeErrors: WebdavErrorResource[]
    ) {}

    serialize(nsStore?: XmlNamespaceStore): string {
        let ns = new XmlNamespace(DAV_NAMESPACE);
        let [openTagPriv, closeTagPriv] = buildTag("need-privileges", ns, nsStore);
        let serial = openTagPriv + "\r\n";

        for (let priv of this.privilegeErrors) {
            serial += priv.serialize();
        }

        serial += closeTagPriv + "\r\n";
        return serial;
    }
}