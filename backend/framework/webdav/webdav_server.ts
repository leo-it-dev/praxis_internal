const xmlparser = require('express-xml-bodyparser');
import express = require('express');
import https = require('node:https');
import * as config from 'config';
import { Logger } from 'winston';
import { getServeDomain } from '../..';
import { EWebdavUserPrivilege, WebdavSResourceType } from '../../../api_common/generic_types/vcard';
import * as ssl from '../../ssl/ssl';
import { DAVSyncToken, WebdavSAddressBook, WebdavSContact, WebdavSPrincipal, WebdavSResource } from './elements/storage_elements';
import { WebdavAddressbookMultiget, WebdavSyncCollection } from './elements/xml/webdav_carddav_xmlelements';
import { WebdavResourceType } from './elements/xml/webdav_properties';
import { CALENDAR_NAMESPACE, CALENDAR_NAMESPACE_HREF, CARDDAV_NAMESPACE, CARDDAV_NAMESPACE_HREF, DAV_NAMESPACE, DAV_NAMESPACE_HREF, WebdavCurrentUserPrivilege, WebdavError, WebdavErrorResource, WebdavHref, WebdavMultiStatus, WebdavNeedPrivileges, WebdavPrecondValidSyncToken, WebdavProperty, WebdavPropertyValue, WebdavPropfind, WebdavPropfindDepth, WebdavPropRequestType, WebdavPropStat, WebdavResponse, WebdavResponseDescription, WebdavStatus, XmlNamespace, XmlNamespaceStore } from './elements/xml/webdav_xmlelements';
import { WebdavStorageController } from './webdav_storage_controller';
import { WebdavTreeElement } from './webdav_storage_interface';
import { VCard3 } from '../../../api_common/webdav/vcard3';

const WEBDAV_SERVER_PORT = config.get("carddav-mirror.PORT");
export const FORCE_UPDATE_COUNTER = config.get("carddav-mirror.FORCE_UPDATE_COUNTER") as number;

export function getWebdavServeDomain() {
    return getServeDomain() + ":" + WEBDAV_SERVER_PORT;
}

enum ProcessingStatus {
    SUCCESS = "SUCCESS", 
    SUCCESS_NO_CONTENT = "SUCCESS_NO_CONTENT", 
    CREATED = "CREATED", 
    NOT_FOUND = "NOT_FOUND", 
    FORBIDDEN = "FORBIDDEN", 
    PRECONDITION_FAILED = "PRECONDITION_FAILED", 
    BAD_REQUEST = "BAD_REQUEST", 
    MULTI_STATUS = "MULTI_STATUS", 
    UNAUTHORIZED = "UNAUTHORIZED"
}

enum ContentType {
    XML, VCARD
}

type ProcessingResult = {
    status: ProcessingStatus,
    body: string,
    contentType: ContentType,
    addInfo: string | undefined,
    addHeaders: {[keyof: string]: string};
};

function pr(status: ProcessingStatus, body: string = "", contentType: ContentType = ContentType.XML, addInfo: string | undefined = undefined, addHeaders: {[keyof: string]: string} = {}): ProcessingResult {
    return {
        body: body,
        status: status,
        contentType: contentType,
        addInfo: addInfo,
        addHeaders: addHeaders
    }
}

export class WebDAVServer {

    private app?: express.Express;
    private storage: WebdavStorageController;

    constructor(storageController: WebdavStorageController, private logger: Logger) {
        this.storage = storageController;

        this.app = express();
        this.app.set('etag', false);

        // KEEP AT TOP
        this.app.use(this.parseXmlBody.bind(this));
        this.app.use(this.redirectWellKnown.bind(this));
        this.app.use(this.authenticateWebDAVRequest.bind(this));
        // METHOD HANDLING STARTS HERE
        this.app.use(this.handleWebDAVRequest.bind(this));
        https.createServer(ssl.SSL_OPTIONS, this.app).listen(WEBDAV_SERVER_PORT);
        logger.info("WebDAV server started up!", { port: WEBDAV_SERVER_PORT });
    }

    parseXmlBody(req: express.Request, res: express.Response, next: () => void) {
        if (req.headers['content-type']?.includes("/xml")) {
            xmlparser({
                normalize: false,
                normalizeTags: false
            }).bind(this)(req, res, next);
        } else if (req.headers['content-type']?.includes("/vcard")) {
            express.text({ type: "*/*", limit: '100mb' }).bind(this)(req, res, next);
        } else {
            next();
        }
    }

    toNormalizedHeaderMap(req: express.Request) {
        let headers = new Map<string, string>(
            Object.entries(req.headers).map(header => [header[0].toLowerCase(), header[1] as string])
        );
        return headers;
    }

    userResourceFromAuthorizedReq(headers: Map<string, string>) {
        let username = atob(headers.get("authorization")!.split(" ")[1]).split(":")[0];
        let userResource = this.storage.resolvePrincipalByUsername(username);
        return userResource;
    }

    handleOptionsRequest(req: express.Request, res: express.Response, headers: Map<string, string>, userResource: WebdavSPrincipal): ProcessingResult {
        let requiredPermissions: EWebdavUserPrivilege[] = [EWebdavUserPrivilege.READ];

        let resourcePath = this.resourcePathFromReqPath(req.path);
        let element = this.storage.getResource(new WebdavHref(resourcePath, undefined));
        if (!element) {
            return pr(ProcessingStatus.NOT_FOUND);
        }

        let effectiveACL = this.storage.evaluateEffectiveACLOnResource(element, userResource);
        if (requiredPermissions.find(reqired => !effectiveACL.includes(reqired)) != undefined) {
            return pr(ProcessingStatus.FORBIDDEN);
        }

        if (element && element.resource instanceof WebdavSAddressBook) {
            res.setHeader("DAV", "1, 2, 3, addressbook");
            res.setHeader("Allow", ["OPTIONS, GET, HEAD, POST, PUT, DELETE, TRACE, COPY, MOVE",
                "MKCOL, PROPFIND, PROPPATCH, LOCK, UNLOCK, REPORT, ACL"]);
        } else {
            res.setHeader("DAV", "1, 2, 3, addressbook");
            res.setHeader("Allow", ["OPTIONS, GET, HEAD, POST, PUT, DELETE, TRACE, COPY, MOVE",
                "MKCOL, PROPFIND, PROPPATCH, LOCK, UNLOCK, REPORT, ACL"]);
        }
        return pr(ProcessingStatus.SUCCESS);
    }

    handleGetRequest(req: express.Request, res: express.Response, headers: Map<string, string>, userResource: WebdavSPrincipal): ProcessingResult {
        let resourcePath = this.resourcePathFromReqPath(req.path);
        let tree = this.storage.getResource(new WebdavHref(resourcePath, WebdavSResourceType.RESOURCE));

        if (!tree || !tree.resource.content) {
            return pr(ProcessingStatus.NOT_FOUND);
        } else {
            let effectiveACL = this.storage.evaluateEffectiveACLOnResource(tree, userResource);
            if (!effectiveACL.includes(EWebdavUserPrivilege.READ)) {
                return pr(ProcessingStatus.FORBIDDEN);
            }

            let body = tree.resource.contentToString();
            res.setHeader("ETag", '"' + tree.resource.getEtag() + '"');
            return pr(ProcessingStatus.SUCCESS, body, ContentType.VCARD);
        }
    }

    async handleDeleteRequest(req: express.Request, res: express.Response, headers: Map<string, string>, userResource: WebdavSPrincipal): Promise<ProcessingResult> {
        let canonicalPath = this.resourcePathFromReqPath(req.path);
        let resourcePath = new WebdavHref(canonicalPath, undefined);
        let tree = this.storage.getResource(resourcePath);

        if (!tree || !tree.parent) {
            return pr(ProcessingStatus.NOT_FOUND);
        }

        let permissions = this.storage.evaluateEffectiveACLOnResource(tree.parent, userResource);
        if (!permissions.includes(EWebdavUserPrivilege.UNBIND)) {
            let nsStoreErr = new XmlNamespaceStore();
            nsStoreErr.registerNamespace(DAV_NAMESPACE, DAV_NAMESPACE_HREF);
            let needPriv = new WebdavNeedPrivileges([
                new WebdavErrorResource(tree.resource.resourceUri, new WebdavCurrentUserPrivilege([ EWebdavUserPrivilege.UNBIND ]))
            ]);
            let error = new WebdavError(needPriv);
            return pr(ProcessingStatus.FORBIDDEN, error.serialize(nsStoreErr), ContentType.XML);
        }

        let deleted = new Date().getTime();
        if (tree.resource.type.includes(WebdavSResourceType.COLLECTION)) {
            let childs = new Map<string, WebdavTreeElement>();
            this.storage.traverse(tree, tree.resource.resourceUri, childs, WebdavPropfindDepth.DINFINITY, 0);
            for (let child of childs.values()) {
                this.storage.dropResource(child, deleted);
            }
        } else {
            await this.storage.dropResource(tree, deleted);
        }

        return pr(ProcessingStatus.SUCCESS_NO_CONTENT);
    }

    async handlePutRequest(req: express.Request, res: express.Response, headers: Map<string, string>, userResource: WebdavSPrincipal): Promise<ProcessingResult> {
        let canonicalPath = this.resourcePathFromReqPath(req.path);
        let resourcePath = new WebdavHref(canonicalPath, WebdavSResourceType.RESOURCE);
        let tree = this.storage.getResource(resourcePath);
        let etags = headers.get('if-none-match');

        if (tree && etags) {
            if (etags == "*") {
                return pr(ProcessingStatus.PRECONDITION_FAILED);
            }

            let compareEtags = etags.split(",").map(e => e.split("\"")[1]);
            let currentEtag = tree.resource.getEtag();

            if (compareEtags.includes(currentEtag)) {
                return pr(ProcessingStatus.PRECONDITION_FAILED);
            }
        }

        // create or replace resource
        let vcardText = req.body;
        let vcard = VCard3.fromString(vcardText);
        if (!vcard) {
            return pr(ProcessingStatus.BAD_REQUEST);
        }

        // Check whether the phone holds an old revision that we don't want to store.
        // Then we force the phone to re-fetch said contact instead of blindly overwriting ours.
        if (tree) {
            let oldAttr = (tree.resource as WebdavSContact).vcard.attributes;
            let newAttr = vcard.attributes;
            if (oldAttr.filter(a => a.name.toLowerCase() != "rev").toString() == newAttr.filter(a => a.name.toLowerCase() != "rev").toString()) {
                let etagOld = tree.resource.getEtag();
                return pr(ProcessingStatus.SUCCESS_NO_CONTENT, undefined, undefined, undefined, {'ETag': '"' + etagOld + '"'});
            } else {
                let oldRev = oldAttr.find(a => a.name.toLowerCase() == "rev")?.value[0];
                let newRev = newAttr.find(a => a.name.toLowerCase() == "rev")?.value[0];
                if (oldRev && newRev && new Date(oldRev).getTime() > new Date(newRev).getTime()) {
                    return pr(ProcessingStatus.SUCCESS_NO_CONTENT, undefined, undefined, undefined); // no etag, client must resync
                }
            }
        }

        let parentTree = this.storage.getResource(resourcePath.parent());

        if (!parentTree) {
            return pr(ProcessingStatus.BAD_REQUEST);
        }

        let uid = req.path.split("/").pop()!;
        let changeTime = new Date().getTime();

        if (tree) {
            let permissions = this.storage.evaluateEffectiveACLOnResource(tree, userResource);
            if (!permissions.includes(EWebdavUserPrivilege.WRITE_CONTENT)) {
                let nsStoreErr = new XmlNamespaceStore();
                nsStoreErr.registerNamespace(DAV_NAMESPACE, DAV_NAMESPACE_HREF);
                let needPriv = new WebdavNeedPrivileges([
                    new WebdavErrorResource(tree.resource.resourceUri, new WebdavCurrentUserPrivilege([ EWebdavUserPrivilege.WRITE_CONTENT ]))
                ]);
                let error = new WebdavError(needPriv);
                return pr(ProcessingStatus.FORBIDDEN, error.serialize(nsStoreErr), ContentType.XML);
            }
            await this.storage.dropResource(tree, changeTime);
        }

        let permissions = this.storage.evaluateEffectiveACLOnResource(parentTree, userResource);
        if (!permissions.includes(EWebdavUserPrivilege.BIND)) {
            let nsStoreErr = new XmlNamespaceStore();
            nsStoreErr.registerNamespace(DAV_NAMESPACE, DAV_NAMESPACE_HREF);
            let needPriv = new WebdavNeedPrivileges([
                new WebdavErrorResource(parentTree.resource.resourceUri, new WebdavCurrentUserPrivilege([ EWebdavUserPrivilege.BIND ]))
            ]);
            let error = new WebdavError(needPriv);
            return pr(ProcessingStatus.FORBIDDEN, error.serialize(nsStoreErr), ContentType.XML);
        }

        let treeElement = await this.storage.registerResource(parentTree, new WebdavSContact(
            uid,
            resourcePath,
            [WebdavSResourceType.RESOURCE],
            vcard,
            undefined,
            changeTime
        ));
        let etagNew = treeElement.resource.getEtag();
        return pr(tree ? ProcessingStatus.SUCCESS_NO_CONTENT : ProcessingStatus.CREATED, undefined, undefined, undefined); // , {'ETag': '"' + etagNew + '"'}
    }

    redirectWellKnown(req: express.Request, res: express.Response, next: () => void) {
        if (req.path == "/.well-known/carddav") {
            res
                .status(301)
                .setHeader("Location", "/")
                .setHeader("WWW-Authenticate", "Basic realm=\"CardDAV\"")
                .send();
        } else {
            next();
        }
    }

    authenticateWebDAVRequest(req: express.Request, res: express.Response, next: () => void) {
        if (!req.headers.authorization) {
            return this.sendResponse(res, {status: ProcessingStatus.UNAUTHORIZED, body: "", contentType: ContentType.XML, addInfo: undefined, addHeaders: {
                "WWW-Authenticate": "Basic realm=\"CardDAV\""
            }});
        }
        if (!req.headers.authorization.startsWith("Basic ")) {
            return this.sendResponse(res, {status: ProcessingStatus.UNAUTHORIZED, body: "", contentType: ContentType.XML, addInfo: undefined, addHeaders: {
                "WWW-Authenticate": "Basic realm=\"CardDAV\""
            }});
        }
        let basicAuth = atob(req.headers.authorization.split("Basic ")[1]);
        let username = basicAuth.split(":")[0];
        let password = basicAuth.split(":")[1];

        if ((username != config.get("carddav-mirror.USERNAME_SOURCE") && username != config.get("carddav-mirror.USERNAME_CHANGE_PROPOSAL")) || password != config.get("carddav-mirror.PASSWORD")) {
            return this.sendResponse(res, {status: ProcessingStatus.UNAUTHORIZED, body: "", contentType: ContentType.XML, addInfo: undefined, addHeaders: {}});
        }

        next();
    }

    async handleWebDAVRequest(req: express.Request, res: express.Response, next: () => void) {
        let headers = this.toNormalizedHeaderMap(req);
        let userResource = this.userResourceFromAuthorizedReq(headers);

        if (!userResource) { // no resource is associated with the logged in user
            this.sendResponse(res, { status: ProcessingStatus.NOT_FOUND, body: "", contentType: ContentType.XML, addInfo: undefined, addHeaders: {} })
            return;
        }

        // console.log("REQ ---------", (req as any).rawBody);
        let result: ProcessingResult | Promise<ProcessingResult> = { status: ProcessingStatus.BAD_REQUEST, body: "", contentType: ContentType.XML, addInfo: undefined, addHeaders: {} };
        let resultResolved: ProcessingResult;
        switch (req.method.toUpperCase()) {
            case "PROPFIND":
                result = this.handlePropfindRequest(req, res, headers, userResource);
                break;
            case "REPORT":
                result = this.handleReportRequest(req, res, headers, userResource);
                break;
            case "DELETE":
                result = this.handleDeleteRequest(req, res, headers, userResource);
                break;
            case "GET":
                result = this.handleGetRequest(req, res, headers, userResource);
                break;
            case "OPTIONS":
                result = this.handleOptionsRequest(req, res, headers, userResource);
                break;
            case "PUT":
                result = this.handlePutRequest(req, res, headers, userResource);
                break;
            default:
                result = pr(ProcessingStatus.BAD_REQUEST)
                break;
        }

        if (result instanceof Promise) {
            resultResolved = await result;
        } else {
            resultResolved = result;
        }

        // console.log("RES-------------", resultResolved.body.substring(0, 10000));

        this.logger.info("WebDAV server handled request!", {path: req.path, method: req.method, resultStatus: resultResolved.status, resultBodyLength: resultResolved.body.length, addInfo: resultResolved.addInfo});
        // console.log(resultResolved.body);

        this.sendResponse(res, resultResolved);
        next();
    }

    sendResponse(res: express.Response, resultResolved: ProcessingResult) {
        if (resultResolved.body.length > 0) {
            res.setHeader("Content-Length", resultResolved.body.length);
            if(resultResolved.contentType == ContentType.XML) {
                res.setHeader("Content-Type", "application/xml; charset=\"utf-8\"")
                let xmlHeader = '<?xml version="1.0" encoding="utf-8" ?>\r\n';
                resultResolved.body = xmlHeader + resultResolved.body;
            } else if (resultResolved.contentType == ContentType.VCARD) {
                res.setHeader("Content-Type", "text/vcard; charset=\"utf-8\"")
            }
        }

        res.setHeaders(new Map(Object.entries(resultResolved.addHeaders)));

        switch (resultResolved.status) {
            case ProcessingStatus.BAD_REQUEST:
                res.statusMessage = "Bad Request";
                res.status(400).send(resultResolved.body);
                break;
            case ProcessingStatus.FORBIDDEN:
                res.statusMessage = "Forbidden";
                res.status(403).send(resultResolved.body);
                break;
            case ProcessingStatus.NOT_FOUND:
                res.statusMessage = "Not Found";
                res.status(404).send(resultResolved.body);
                break;
            case ProcessingStatus.PRECONDITION_FAILED:
                res.statusMessage = "Precondition Failed";
                res.status(412).send(resultResolved.body);
                break;
            case ProcessingStatus.SUCCESS:
                res.statusMessage = "Success";
                res.status(200).send(resultResolved.body);
                break;
            case ProcessingStatus.SUCCESS_NO_CONTENT:
                res.statusMessage = "No Content";
                res.status(204).send(resultResolved.body);
                break;
            case ProcessingStatus.CREATED:
                res.statusMessage = "Created";
                res.status(201).send(resultResolved.body);
                break;
            case ProcessingStatus.MULTI_STATUS:
                res.statusMessage = "Multistatus";
                res.status(207).send(resultResolved.body);
                break;
            case ProcessingStatus.UNAUTHORIZED:
                res.statusMessage = "Unauthorized";
                res.status(401).send(resultResolved.body);
                break;
        }
    }

    generateLivePropertiesUserSpecific(userResource: WebdavSResource, parentNS: XmlNamespace): WebdavPropertyValue[] {
        let props: WebdavPropertyValue[] = [];
        if (userResource instanceof WebdavSPrincipal) {
            props.push(new WebdavPropertyValue(parentNS, "current-user-principal", userResource.resourceUri))
        }
        return props;
    }

    generateLiveProperties(userResource: WebdavSResource, parentNS: XmlNamespace, resource: WebdavTreeElement): WebdavPropertyValue[] {
        let props: WebdavPropertyValue[] = [
            new WebdavPropertyValue(parentNS, "resourcetype", new WebdavResourceType(resource.resource.type)),
        ];

        if (userResource instanceof WebdavSPrincipal) {
            let activeACL = this.storage.evaluateEffectiveACLOnResource(resource, userResource);
            props.push(new WebdavPropertyValue(new XmlNamespace(DAV_NAMESPACE), "current-user-privilege-set", new WebdavCurrentUserPrivilege(activeACL)))
        }

        if (resource instanceof WebdavSPrincipal) {
            props.push(new WebdavPropertyValue(parentNS, "principal-URL", resource.resourceUri))
        }
        return props;
    }

    propertyRequested(propname: string, propType: WebdavPropRequestType, properties: WebdavProperty): boolean {
        if (propType == WebdavPropRequestType.ALLPROP) {
            return true;
        }
        if (propType == WebdavPropRequestType.PROPNAME) {
            return true;
        }
        if (propType == WebdavPropRequestType.PROP) {
            return properties!.propVals.find(prop => prop.propertyName == propname) != undefined;
        }
        return false;
    }

    propertiesNotFound(propType: WebdavPropRequestType, properties: WebdavProperty, propertiesFound: WebdavPropertyValue[]): string[] {
        if (propType == WebdavPropRequestType.ALLPROP) {
            return [];
        }
        if (propType == WebdavPropRequestType.PROPNAME) {
            return [];
        }
        if (propType == WebdavPropRequestType.PROP) {
            return properties!.propVals.filter(propRequested => !propertiesFound.find(propFound => propFound.propertyName == propRequested.propertyName))
                .map(prop => prop.propertyName);
        }
        return [];
    }

    resourcePathFromReqPath(path: string): string {
        if (!this.storage.resourceExists(path) && !path.endsWith("/")) {
            path += "/";
        }
        return path;
    }

    handleAddressbookMultiget(req: express.Request, res: express.Response, headers: Map<string, string>, userResource: WebdavSPrincipal): ProcessingResult {
        let nsStore = new XmlNamespaceStore();
        let report = new WebdavAddressbookMultiget().deserialize(req.body, new XmlNamespace(""), nsStore);

        let nsStoreSerial = new XmlNamespaceStore();
        nsStoreSerial.registerNamespace(DAV_NAMESPACE, DAV_NAMESPACE_HREF);
        nsStoreSerial.registerNamespace(CARDDAV_NAMESPACE, CARDDAV_NAMESPACE_HREF);
        nsStoreSerial.registerNamespace(CALENDAR_NAMESPACE, CALENDAR_NAMESPACE_HREF);
        let rootNamespace = new XmlNamespace(DAV_NAMESPACE);
        let resourcePathCanonical = new WebdavHref(this.resourcePathFromReqPath(req.path), WebdavSResourceType.ADDRESS_BOOK);
        let resource = this.storage.getResource(resourcePathCanonical);

        if (!resource || !(resource.resource instanceof WebdavSAddressBook)) {
            return pr(ProcessingStatus.BAD_REQUEST);
        }

        let permissions = this.storage.evaluateEffectiveACLOnResource(resource, userResource);
        if (!permissions.includes(EWebdavUserPrivilege.READ)) {
            let nsStoreErr = new XmlNamespaceStore();
            nsStoreErr.registerNamespace(DAV_NAMESPACE, DAV_NAMESPACE_HREF);
            let needPriv = new WebdavNeedPrivileges([
                new WebdavErrorResource(resourcePathCanonical, new WebdavCurrentUserPrivilege([ EWebdavUserPrivilege.READ ]))
            ]);
            let error = new WebdavError(needPriv);
            return pr(ProcessingStatus.FORBIDDEN, error.serialize(nsStoreErr), ContentType.XML);
        }

        let omit404 = headers.has("prefer") && headers.get("prefer") == "return=minimal";

        let responses: WebdavResponse[] = [];

        let userProps = this.generateLivePropertiesUserSpecific(userResource, rootNamespace);
        for (const href of report.href) {
            if (href.belongsTo(resource.resource.resourceUri)) {
                let child = this.storage.getResource(href);

                if (child) {
                    let permissions = this.storage.evaluateEffectiveACLOnResource(child, userResource);
                    if (permissions.includes(EWebdavUserPrivilege.READ)) {
    
                        let liveProps = [...userProps, ...this.generateLiveProperties(userResource, rootNamespace, child)];
                        let specificProps = child.resource.generateProperties();
                        let deadProperties: WebdavPropertyValue[] = [];
    
                        let allProperties = [...liveProps, ...specificProps, ...deadProperties];
                        allProperties = allProperties.filter(
                            prop => this.propertyRequested(prop.propertyName, report.type, report.prop!)
                        );
    
                        let propfindPropsNotFound = this.propertiesNotFound(report.type, report.prop!, allProperties);
    
                        let propStats: WebdavPropStat[] = [];
    
                        let successfullPropStat = new WebdavPropStat(
                            new WebdavProperty(allProperties),
                            new WebdavStatus("HTTP/1.1 200 OK"),
                            undefined
                        );
                        propStats.push(successfullPropStat);
    
                        if (propfindPropsNotFound.length > 0 && !omit404) {
                            let notFoundPropStat = new WebdavPropStat(
                                new WebdavProperty(propfindPropsNotFound.map(prop => new WebdavPropertyValue(rootNamespace, prop, undefined))),
                                new WebdavStatus("HTTP/1.1 404 Not Found"),
                                new WebdavResponseDescription("The requested properties were not found on the server.")
                            );
                            propStats.push(notFoundPropStat);
                        }
    
                        let response = new WebdavResponse(
                            [child.resource.resourceUri],
                            undefined, // error
                            undefined, // response description
                            undefined, // location
                            undefined, // webdav status
                            propStats
                        );
                        responses.push(response);
                    } else {
                        let response = new WebdavResponse(
                            [child.resource.resourceUri],
                            undefined, // error
                            undefined, // response description
                            undefined, // location
                            new WebdavStatus("HTTP/1.1 403 Forbidden"), // webdav status
                            []
                        );
                        responses.push(response);
                    }
                } else {
                    let response = new WebdavResponse(
                        [href],
                        undefined, // error
                        undefined, // response description
                        undefined, // location
                        new WebdavStatus("HTTP/1.1 404 Not Found"), // webdav status
                        []
                    );
                    responses.push(response);
                }
            }
        }
        // handle live properties
        let multistatusResponse = new WebdavMultiStatus(
            responses,
            undefined // response description
        )

        return pr(ProcessingStatus.MULTI_STATUS, multistatusResponse.serialize(nsStoreSerial), ContentType.XML );
    }

    handleSyncCollection(req: express.Request, res: express.Response, headers: Map<string, string>, userResource: WebdavSPrincipal): ProcessingResult {
        let nsStore = new XmlNamespaceStore();
        let report = new WebdavSyncCollection().deserialize(req.body, new XmlNamespace(""), nsStore);

        let nsStoreSerial = new XmlNamespaceStore();
        nsStoreSerial.registerNamespace(DAV_NAMESPACE, DAV_NAMESPACE_HREF);
        nsStoreSerial.registerNamespace(CARDDAV_NAMESPACE, CARDDAV_NAMESPACE_HREF);
        nsStoreSerial.registerNamespace(CALENDAR_NAMESPACE, CALENDAR_NAMESPACE_HREF);
        let rootNamespace = new XmlNamespace(DAV_NAMESPACE);
        let resourcePathCanonical = new WebdavHref(this.resourcePathFromReqPath(req.path), WebdavSResourceType.ADDRESS_BOOK);
        let resource = this.storage.getResource(resourcePathCanonical);

        if (!resource || !(resource.resource instanceof WebdavSAddressBook)) {
            return pr(ProcessingStatus.BAD_REQUEST);
        }

        let permissions = this.storage.evaluateEffectiveACLOnResource(resource, userResource);
        if (!permissions.includes(EWebdavUserPrivilege.READ)) {
            let nsStoreErr = new XmlNamespaceStore();
            nsStoreErr.registerNamespace(DAV_NAMESPACE, DAV_NAMESPACE_HREF);
            let needPriv = new WebdavNeedPrivileges([
                new WebdavErrorResource(resourcePathCanonical, new WebdavCurrentUserPrivilege([ EWebdavUserPrivilege.READ ]))
            ]);
            let error = new WebdavError(needPriv);
            return pr(ProcessingStatus.FORBIDDEN, error.serialize(nsStoreErr), ContentType.XML);
        }

        let syncToken: DAVSyncToken | undefined;
        let invalidToken = false;
        try {
            syncToken = WebdavSAddressBook.syncTokenFromUri(new URL(report.syncToken));
            if (syncToken === undefined) {
                invalidToken = true;
            }
        } catch (e) {
            invalidToken = true;
        }
        if (invalidToken) {
            let nsStoreErr = new XmlNamespaceStore();
            nsStoreErr.registerNamespace(DAV_NAMESPACE, DAV_NAMESPACE_HREF);
            let precond = new WebdavPrecondValidSyncToken();
            let error = new WebdavError(precond);
            return pr(ProcessingStatus.FORBIDDEN, error.serialize(nsStoreErr), ContentType.XML);
        }

        let responses: WebdavResponse[] = [];
        let currentSyncToken = resource.resource.getSyncTokenUri();

        let changesSinceToken = this.storage.getSynchronisationChangesAfter(resource.resource, syncToken!);

        let userProps = this.generateLivePropertiesUserSpecific(userResource, rootNamespace);

        for (let resourceAddedOrModifed of changesSinceToken.addedOrModified) {
            let permissions = this.storage.evaluateEffectiveACLOnResource(resourceAddedOrModifed, userResource);
            /*
            //TODO:
            -------- !!! IMPORTANT !!!! We don't comply with RFC3744 here.
            We WOULD have to withold ACL denied child resources from the response list as implemented here, BUT ALSO mark resource which became unaccessible
            to users using a 404, and resources that became accessible to users with a new 200.
            We don't track user ACL changes right now, therefore we just withhold resources the user can't access and call it a day.
            The whole ACL implementation is still very weak, therefore we might improve this in the future.
            */

            if (permissions.includes(EWebdavUserPrivilege.READ)) {
                let liveProps = [...userProps, ...this.generateLiveProperties(userResource, rootNamespace, resourceAddedOrModifed)];
                let specificProps = resourceAddedOrModifed.resource.generateProperties();
                let deadProperties: WebdavPropertyValue[] = [];

                let allProperties = [...liveProps, ...specificProps, ...deadProperties];
                allProperties = allProperties.filter(
                    prop => this.propertyRequested(prop.propertyName, WebdavPropRequestType.PROP, report.prop!)
                );
                let propfindPropsNotFound = this.propertiesNotFound(WebdavPropRequestType.PROP, report.prop!, allProperties);
                let propStats: WebdavPropStat[] = [];

                let successfullPropStat = new WebdavPropStat(
                    new WebdavProperty(allProperties),
                    new WebdavStatus("HTTP/1.1 200 OK"),
                    undefined
                );
                propStats.push(successfullPropStat);

                if (propfindPropsNotFound.length > 0) {
                    let notFoundPropStat = new WebdavPropStat(
                        new WebdavProperty(propfindPropsNotFound.map(prop => new WebdavPropertyValue(rootNamespace, prop, undefined))),
                        new WebdavStatus("HTTP/1.1 404 Not Found"),
                        new WebdavResponseDescription("The requested properties were not found on the server.")
                    );
                    propStats.push(notFoundPropStat);
                }
                let response = new WebdavResponse(
                    [resourceAddedOrModifed.resource.resourceUri],
                    undefined, // error
                    undefined, // response description
                    undefined, // location
                    undefined, // webdav status
                    propStats
                );
                responses.push(response);
            }
        }

        // we do NOT want to omit 404's for deleted elements even if prefer: return=minimal is set.
        // the client needs to know about deleted elements.
        for (let deleted of changesSinceToken.deleted) {
            // <D:response>
            // <D:href>http://webdav.example.com/home/cyrusdaboo/test.doc</D:href>
            // <D:status>HTTP/1.1 404 Not Found</D:status>
            // </D:response>

            let response = new WebdavResponse(
                [new WebdavHref(deleted, undefined)],
                undefined, // error
                undefined, // response description
                undefined, // location
                new WebdavStatus("HTTP/1.1 404 Not Found"), // webdav status
                []
            );
            responses.push(response);
        }

        // handle live properties
        let multistatusResponse = new WebdavMultiStatus(
            responses,
            undefined, // response description
            String(currentSyncToken.href)
        )

        return pr(ProcessingStatus.MULTI_STATUS, multistatusResponse.serialize(nsStoreSerial), ContentType.XML);
    }

    handleReportRequest(req: express.Request, res: express.Response, headers: Map<string, string>, userResource: WebdavSPrincipal): ProcessingResult {
        let childs = Object.entries(req.body);
        for (let [childName, _] of childs) {
            if (childName.endsWith("addressbook-multiget")) {
                return {...this.handleAddressbookMultiget(req, res, headers, userResource), addInfo: "addressbook-multiget"};
            } else if (childName.endsWith("sync-collection")) {
                return {...this.handleSyncCollection(req, res, headers, userResource), addInfo: "sync-collection"};
            }
        }
        return pr(ProcessingStatus.BAD_REQUEST);
    }

    handlePropfindRequest(req: express.Request, res: express.Response, headers: Map<string, string>, userResource: WebdavSPrincipal): ProcessingResult {
        let nsStore = new XmlNamespaceStore();
        let propfind = new WebdavPropfind().deserialize(req.body, new XmlNamespace(""), nsStore);
        if (nsStore.getNamespaceHref(propfind.ns.nsName) != DAV_NAMESPACE_HREF) {
            return pr(ProcessingStatus.BAD_REQUEST);
        }

        let propfindDepth = WebdavPropfindDepth.DINFINITY;
        let depth = headers.get("depth");
        if (depth == "0") propfindDepth = WebdavPropfindDepth.D0;
        if (depth == "1") propfindDepth = WebdavPropfindDepth.D1;

        let nsStoreSerial = new XmlNamespaceStore();
        nsStoreSerial.registerNamespace(DAV_NAMESPACE, DAV_NAMESPACE_HREF);
        nsStoreSerial.registerNamespace(CARDDAV_NAMESPACE, CARDDAV_NAMESPACE_HREF);
        nsStoreSerial.registerNamespace(CALENDAR_NAMESPACE, CALENDAR_NAMESPACE_HREF);
        let rootNamespace = new XmlNamespace(DAV_NAMESPACE);

        let resourcePathCanonical = new WebdavHref(this.resourcePathFromReqPath(req.path), undefined);
        let element = this.storage.getResource(resourcePathCanonical);

        if (!element) {
            return pr(ProcessingStatus.NOT_FOUND);
        }

        let permissions = this.storage.evaluateEffectiveACLOnResource(element, userResource);
        if (!permissions.includes(EWebdavUserPrivilege.READ)) {
            let nsStoreErr = new XmlNamespaceStore();
            nsStoreErr.registerNamespace(DAV_NAMESPACE, DAV_NAMESPACE_HREF);
            let needPriv = new WebdavNeedPrivileges([
                new WebdavErrorResource(resourcePathCanonical, new WebdavCurrentUserPrivilege([ EWebdavUserPrivilege.READ ]))
            ]);
            let error = new WebdavError(needPriv);
            return pr(ProcessingStatus.FORBIDDEN, error.serialize(nsStoreErr), ContentType.XML);
        }

        let resourceChilds = new Map<string, WebdavTreeElement>();
        this.storage.traverse(element, element.resource.resourceUri, resourceChilds, propfindDepth, 0);

        let omit404 = headers.has("prefer") && headers.get("prefer") == "return=minimal";

        let responses: WebdavResponse[] = [];

        let userProps = this.generateLivePropertiesUserSpecific(userResource, rootNamespace);

        for (let child of resourceChilds.values()) {
            let permissions = this.storage.evaluateEffectiveACLOnResource(child, userResource);
            if (permissions.includes(EWebdavUserPrivilege.READ)) {
                let liveProps = [...userProps, ...this.generateLiveProperties(userResource, rootNamespace, child)];
                let specificProps = child.resource.generateProperties();
                let deadProperties: WebdavPropertyValue[] = [];

                let allProperties = [...liveProps, ...specificProps, ...deadProperties];
                allProperties = allProperties.filter(
                    prop => this.propertyRequested(prop.propertyName, propfind.type, propfind.prop!)
                );

                let propfindPropsNotFound = this.propertiesNotFound(propfind.type, propfind.prop!, allProperties);

                let propStats: WebdavPropStat[] = [];

                let successfullPropStat = new WebdavPropStat(
                    new WebdavProperty(allProperties),
                    new WebdavStatus("HTTP/1.1 200 OK"),
                    undefined
                );
                propStats.push(successfullPropStat);

                if (propfindPropsNotFound.length > 0 && !omit404) {
                    let notFoundPropStat = new WebdavPropStat(
                        new WebdavProperty(propfindPropsNotFound.map(prop => new WebdavPropertyValue(rootNamespace, prop, undefined))),
                        new WebdavStatus("HTTP/1.1 404 Not Found"),
                        new WebdavResponseDescription("The requested properties were not found on the server.")
                    );
                    propStats.push(notFoundPropStat);
                }

                let response = new WebdavResponse(
                    [child.resource.resourceUri],
                    undefined, // error
                    undefined, // response description
                    undefined, // location
                    undefined, // webdav status
                    propStats
                );
                responses.push(response);
            } else {
                let response = new WebdavResponse(
                    [child.resource.resourceUri],
                    undefined, // error
                    undefined, // response description
                    undefined, // location
                    new WebdavStatus("HTTP/1.1 403 Forbidden"), // webdav status
                    []
                );
                responses.push(response);
            }
        }

        // handle live properties
        let multistatusResponse = new WebdavMultiStatus(
            responses,
            undefined // response description
        )

        return pr(ProcessingStatus.MULTI_STATUS, multistatusResponse.serialize(nsStoreSerial), ContentType.XML);
    }

    public getStorageController() {
        return this.storage;
    }
}