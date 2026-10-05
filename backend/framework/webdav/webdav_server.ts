const xmlparser = require('express-xml-bodyparser');
import express = require('express');
import https = require('node:https');
import * as config from 'config';
import { getServeDomain } from '../..';
import { WebdavSResourceType } from '../../../api_common/generic_types/vcard';
import { getLogger } from '../../logger';
import * as ssl from '../../ssl/ssl';
import { WebdavSAddressBook, WebdavSContact, WebdavSPrincipal, WebdavSResource } from './elements/storage_elements';
import { WebdavAddressbookMultiget, WebdavSyncCollection } from './elements/xml/webdav_carddav_xmlelements';
import { WebdavResourceType } from './elements/xml/webdav_properties';
import { CALENDAR_NAMESPACE, CALENDAR_NAMESPACE_HREF, CARDDAV_NAMESPACE, CARDDAV_NAMESPACE_HREF, DAV_NAMESPACE, DAV_NAMESPACE_HREF, WebdavCurrentUserPrivilege, WebdavError, WebdavHref, WebdavMultiStatus, WebdavPrecondValidSyncToken, WebdavProperty, WebdavPropertyValue, WebdavPropfind, WebdavPropfindDepth, WebdavPropRequestType, WebdavPropStat, WebdavResponse, WebdavResponseDescription, WebdavStatus, XmlNamespace, XmlNamespaceStore } from './elements/xml/webdav_xmlelements';
import { VCard3 } from './vcard';
import { WebdavStorageController } from './webdav_storage_controller';
import { WebdavTreeElement } from './webdav_storage_interface';

let logger = getLogger('webdav-memory-server');
const WEBDAV_SERVER_PORT = config.get("carddav-mirror.PORT");

export function getWebdavServeDomain() {
    return getServeDomain() + ":" + WEBDAV_SERVER_PORT;
}

export class WebDAVServer {

    private app?: express.Express;
    private storage: WebdavStorageController;

    constructor(storageController: WebdavStorageController) {
        this.storage = storageController;

        this.app = express();
        this.app.set('etag', false);

        // KEEP AT TOP
        this.app.use(this.parseXmlBody.bind(this));
        this.app.use(this.authenticateWebDAVRequest.bind(this));
        // METHOD HANDLING STARTS HERE
        this.app.use(this.handleOptionsRequest.bind(this));
        this.app.use(this.handleGetRequest.bind(this));
        this.app.use(this.handlePutRequest.bind(this));
        this.app.use(this.handleDeleteRequest.bind(this));
        this.app.use(this.redirectWellKnown.bind(this));
        this.app.use(this.handleWebDAVRequest.bind(this));
        https.createServer(ssl.SSL_OPTIONS, this.app).listen(WEBDAV_SERVER_PORT);
        logger.info("WebDAV server started up!", {port: WEBDAV_SERVER_PORT});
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

    handleOptionsRequest(req: express.Request, res: express.Response, next: () => void) {
        if (req.method == "OPTIONS") {
            let resourcePath = this.resourcePathFromReqPath(req.path);
            let resourceChilds = new Map<string, WebdavTreeElement>();
            let element = this.storage.getResource(new WebdavHref(resourcePath));
            if(element && element.resource instanceof WebdavSAddressBook) {
                res.setHeader("DAV", "1, 2, 3, addressbook");
                res.setHeader("Allow", ["OPTIONS, GET, HEAD, POST, PUT, DELETE, TRACE, COPY, MOVE",
                                        "MKCOL, PROPFIND, PROPPATCH, LOCK, UNLOCK, REPORT, ACL"]);
                console.log("REQ Options", (req as any).rawBody, req.path, element);
            } else {
                res.setHeader("DAV", "1, 2, 3, addressbook");
                res.setHeader("Allow", ["OPTIONS, GET, HEAD, POST, PUT, DELETE, TRACE, COPY, MOVE",
                                        "MKCOL, PROPFIND, PROPPATCH, LOCK, UNLOCK, REPORT, ACL"]);
                console.log("REQ Options", (req as any).rawBody, req.path);
            }
            res.status(200).send();
        } else {
            next();
        }
    }

    handleGetRequest(req: express.Request, res: express.Response, next: () => void) {
        if (req.method == "GET") {
            let resourcePath = this.resourcePathFromReqPath(req.path);
            let tree = this.storage.getResource(new WebdavHref(resourcePath));
            if (!tree || !tree.resource.content) {
                res.statusMessage = "Not Found";
                res.status(404).send();
                return;
            } else {
                let body = tree.resource.contentToString();
                res.setHeader("ETag", '"' + tree.resource.getEtag() + '"');
                res.setHeader("Content-Type", "text/vcard; charset=\"utf-8\"")
                res.setHeader("Content-Length", body.length)
                res.status(200).send(
                    body
                );
            }
        } else {
            next();
        }
    }

    async handleDeleteRequest(req: express.Request, res: express.Response, next: () => void) {
        if (req.method == "DELETE") {
            let headers = new Map<string, string>(
                Object.entries(req.headers).map(header => [header[0].toLowerCase(), header[1] as string])
            );
            let username = atob(headers.get("authorization")!.split(" ")[1]).split(":")[0];
            let userResource = this.storage.resolvePrincipalByUsername(username);

            if (!userResource) { // no resource is associated with the logged in user
                res.status(404).send();
                return;
            }

            console.log("")
            console.log("")
            console.log("")
            console.log("")
            console.log("----  Headers: ", req.body, req.headers, req.path);

            let canonicalPath = this.resourcePathFromReqPath(req.path);
            let resourcePath = new WebdavHref(canonicalPath);
            let tree = this.storage.getResource(resourcePath);

            if (!tree) {
                res.statusMessage = "Not Found";
                res.status(404).send();
                return;
            }

            let deleted = new Date().getTime();
            if (tree.resource.type.includes(WebdavSResourceType.COLLECTION)) {
                let childs = new Map<string, WebdavTreeElement>();
                this.storage.traverse(tree, childs, WebdavPropfindDepth.DINFINITY, 0);
                for (let child of childs.values()) {
                    this.storage.dropResource(child, deleted);
                }
            } else {
                await this.storage.dropResource(tree, deleted);
            }

            res.statusMessage = "No Content";
            res.status(204).send();

            console.log("REQ-------------", (req as any).rawBody, req.path);
            console.log("RES------------- success");
        } else {
            next();
        }
    }

    async handlePutRequest(req: express.Request, res: express.Response, next: () => void) {
        if (req.method == "PUT") {
            let headers = new Map<string, string>(
                Object.entries(req.headers).map(header => [header[0].toLowerCase(), header[1] as string])
            );
            let username = atob(headers.get("authorization")!.split(" ")[1]).split(":")[0];
            let userResource = this.storage.resolvePrincipalByUsername(username);

            if (!userResource) { // no resource is associated with the logged in user
                res.status(404).send();
                return;
            }

            console.log("")
            console.log("")
            console.log("")
            console.log("")
            console.log("----  Headers: ", req.body, req.headers, req.path);


            let canonicalPath = this.resourcePathFromReqPath(req.path);
            let resourcePath = new WebdavHref(canonicalPath);
            let tree = this.storage.getResource(resourcePath);
            let etags = headers.get('if-none-match');

            if (tree && etags) {
                if (etags == "*") {
                    res.statusMessage = "Precondition Failed";
                    res.status(412).send();
                    return;
                }

                let compareEtags = etags.split(",").map(e => e.split("\"")[1]);
                let currentEtag = tree.resource.getEtag();

                if (compareEtags.includes(currentEtag)) {
                    res.statusMessage = "Precondition Failed";
                    res.status(412).send();
                    return;
                }
            }

            // create or replace resource
            let vcardText = req.body;
            let vcard = VCard3.fromString(vcardText);
            if (!vcard) {
                res.statusMessage = "Bad Request";
                res.status(400).send();
                return;
            }

            let parentTree = this.storage.getResource(resourcePath.parent());

            if (!parentTree) {
                res.statusMessage = "Bad Request";
                res.status(400).send();
                return;
            }

            let uid = req.path.split("/").pop()!;
            let changeTime = new Date().getTime();

            if (tree) {
                await this.storage.dropResource(tree, changeTime);
            }

            await this.storage.registerResource(parentTree, new WebdavSContact(
                uid,
                resourcePath,
                [WebdavSResourceType.RESOURCE],
                vcard,
                undefined,
                changeTime
            ));

            console.log("REQ-------------", (req as any).rawBody, req.path);
            console.log("RES------------- success");

            if (tree) {
                res.statusMessage = "No Content";
                res.status(204).send();
            } else {
                res.statusMessage = "Created";
                res.status(201).send();
            }
        } else {
            next();
        }
    }

    redirectWellKnown(req: express.Request, res: express.Response, next: () => void) {
        if (req.path == "/.well-known/carddav") {
            console.log("REQ-------------", (req as any).rawBody, req.path);
            res
                .status(301)
                .setHeader("Location", "/carddav")
                .send();
        } else {
            next();
        }
    }

    authenticateWebDAVRequest(req: express.Request, res: express.Response, next: () => void) {
        if (!req.headers.authorization) {
            res.status(400).send();
            return;
        }
        if (!req.headers.authorization.startsWith("Basic ")) {
            res.status(401).send();
            return;
        }
        let basicAuth = atob(req.headers.authorization.split("Basic ")[1]);
        let username = basicAuth.split(":")[0];
        let password = basicAuth.split(":")[1];

        if (username != config.get("carddav-mirror.USERNAME") || password != config.get("carddav-mirror.PASSWORD")) {
            res.status(401).send();
            return;
        }

        next();
    }

    handleWebDAVRequest(req: express.Request, res: express.Response, next: () => void) {
        let headers = new Map<string, string>(
            Object.entries(req.headers).map(header => [header[0].toLowerCase(), header[1] as string])
        );
        let username = atob(headers.get("authorization")!.split(" ")[1]).split(":")[0];
        let userResource = this.storage.resolvePrincipalByUsername(username);

        if (!userResource) { // no resource is associated with the logged in user
            res.status(404).send();
            return;
        }
        
        console.log("")
        console.log("")
        console.log("")
        console.log("")
        console.log("----  Headers: ", req.body, req.headers, req.path);

        switch(req.method.toUpperCase()) {
            case "PROPFIND":
                this.handlePropfindRequest(req, res, headers, userResource);
                logger.debug("Processing WebDAV request!", {source: req.ip, method: req.method});
                break;
            case "REPORT":
                this.handleReportRequest(req, res, headers, userResource);
                logger.debug("Processing WebDAV request!", {source: req.ip, method: req.method});
                break;
            default:
                logger.debug("Unknown WebDAV request!", {source: req.ip, method: req.method});
                res.status(400).send();
                break;
        }

        next();
    }

    generateLivePropertiesUserSpecific(userResource: WebdavSResource, parentNS: XmlNamespace): WebdavPropertyValue[] {
        let props: WebdavPropertyValue[] = [];
        if (userResource instanceof WebdavSPrincipal) {
            props.push(new WebdavPropertyValue(parentNS, "current-user-principal", userResource.resourceUri))
        }
        props.push(new WebdavPropertyValue(new XmlNamespace(CARDDAV_NAMESPACE), "addressbook-home-set", new WebdavHref("/ab/")))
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

    handleAddressbookMultiget(req: express.Request, res: express.Response, headers: Map<string, string>, userResource: WebdavSResource) {
        let nsStore = new XmlNamespaceStore();
        let report = new WebdavAddressbookMultiget().deserialize(req.body, new XmlNamespace(""), nsStore);

        let nsStoreSerial = new XmlNamespaceStore();
        nsStoreSerial.registerNamespace(DAV_NAMESPACE, DAV_NAMESPACE_HREF);
        nsStoreSerial.registerNamespace(CARDDAV_NAMESPACE, CARDDAV_NAMESPACE_HREF);
        nsStoreSerial.registerNamespace(CALENDAR_NAMESPACE, CALENDAR_NAMESPACE_HREF);
        let rootNamespace = new XmlNamespace(DAV_NAMESPACE);
        let resourcePathCanonical = this.resourcePathFromReqPath(req.path);
        let resource = this.storage.getResource(new WebdavHref(resourcePathCanonical));

        if (!resource || !(resource.resource instanceof WebdavSAddressBook)) {
            res.status(400).send();
            return;
        }

        let omit404 = headers.has("prefer") && headers.get("prefer") == "return=minimal";

        let responses: WebdavResponse[] = [];

        let userProps = this.generateLivePropertiesUserSpecific(userResource, rootNamespace);
        for (const href of report.href) {
            if (href.belongsTo(resource.resource.resourceUri)) {
                let child = this.storage.getResource(href);
                if (!child) {
                    continue;
                }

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
            }
        }
        // handle live properties
        let multistatusResponse = new WebdavMultiStatus(
            responses,
            undefined // response description
        )

        let xmlHeader = '<?xml version="1.0" encoding="utf-8" ?>\r\n';
        let bodySerialized = multistatusResponse.serialize(nsStoreSerial);
        let body = xmlHeader + bodySerialized;

        console.log("REQ-------------", (req as any).rawBody, req.path);
        console.log("RES-------------", body);

        res.statusMessage = "Multi-Status";
        res.setHeader("Content-Type", "application/xml; charset=\"utf-8\"")
        res.setHeader("Content-Length", body.length)
        res.status(207).send(
            body
        );
    }

    handleSyncCollection(req: express.Request, res: express.Response, headers: Map<string, string>, userResource: WebdavSResource) {
        let nsStore = new XmlNamespaceStore();
        let report = new WebdavSyncCollection().deserialize(req.body, new XmlNamespace(""), nsStore);
        let start = new Date().getTime();

        let nsStoreSerial = new XmlNamespaceStore();
        nsStoreSerial.registerNamespace(DAV_NAMESPACE, DAV_NAMESPACE_HREF);
        nsStoreSerial.registerNamespace(CARDDAV_NAMESPACE, CARDDAV_NAMESPACE_HREF);
        nsStoreSerial.registerNamespace(CALENDAR_NAMESPACE, CALENDAR_NAMESPACE_HREF);
        let rootNamespace = new XmlNamespace(DAV_NAMESPACE);
        let resourcePathCanonical = this.resourcePathFromReqPath(req.path);
        let resource = this.storage.getResource(new WebdavHref(resourcePathCanonical));

        if (!resource || !(resource.resource instanceof WebdavSAddressBook)) {
            res.status(400).send();
            return;
        }

        let syncToken = -1;
        let invalidToken = false;
        try {
            syncToken = WebdavSAddressBook.syncTokenFromUri(new URL(report.syncToken));
            if (Number.isNaN(syncToken)) {
                invalidToken = true;
            }
        } catch(e) {
            invalidToken = true;
        }
        if (invalidToken) {
            let nsStoreErr = new XmlNamespaceStore();
            nsStoreErr.registerNamespace(DAV_NAMESPACE, DAV_NAMESPACE_HREF);
            let precond = new WebdavPrecondValidSyncToken();
            let error = new WebdavError(precond);

            let xmlHeader = '<?xml version="1.0" encoding="utf-8" ?>\r\n';
            let bodySerialized = error.serialize(nsStoreErr);
            let body = xmlHeader + bodySerialized;

            res.statusMessage = "Forbidden";
            res.setHeader("Content-Type", "application/xml; charset=\"utf-8\"")
            res.setHeader("Content-Length", body.length)
            res.status(403).send(
                body
            );

            return;
        }
        
        let responses: WebdavResponse[] = [];
        let currentSyncToken = resource.resource.getSyncTokenUri();

        let changesSinceToken = this.storage.getSynchronisationChangesAfter(resource.resource, syncToken);

        let userProps = this.generateLivePropertiesUserSpecific(userResource, rootNamespace);

        for (let resourceAddedOrModifed of changesSinceToken.addedOrModified) {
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

        // we do NOT want to omit 404's for deleted elements even if prefer: return=minimal is set.
        // the client needs to know about deleted elements.
        for (let deleted of changesSinceToken.deleted) {
            // <D:response>
            // <D:href>http://webdav.example.com/home/cyrusdaboo/test.doc</D:href>
            // <D:status>HTTP/1.1 404 Not Found</D:status>
            // </D:response>

            let response = new WebdavResponse(
                [new WebdavHref(deleted)],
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

        let xmlHeader = '<?xml version="1.0" encoding="utf-8" ?>\r\n';
        let bodySerialized = multistatusResponse.serialize(nsStoreSerial);
        let body = xmlHeader + bodySerialized;

        console.log("REQ-------------", (req as any).rawBody, req.path);
        console.log("RES-------------", body.substring(0, 10000));

        res.statusMessage = "Multi-Status";
        res.setHeader("Content-Type", "application/xml; charset=\"utf-8\"")
        res.setHeader("Content-Length", body.length)
        res.status(207).send(
            body
        );
    }

    handleReportRequest(req: express.Request, res: express.Response, headers: Map<string, string>, userResource: WebdavSResource) {
        // TODO: Support additional report types
        let childs = Object.entries(req.body);
        for (let [childName, child] of childs) {
            if (childName.endsWith(":addressbook-multiget")) {
                this.handleAddressbookMultiget(req, res, headers, userResource);
            } else if (childName.endsWith(":sync-collection")) {
                this.handleSyncCollection(req, res, headers, userResource);
            }
        }
    }

    handlePropfindRequest(req: express.Request, res: express.Response, headers: Map<string, string>, userResource: WebdavSResource) {
        let nsStore = new XmlNamespaceStore();
        let propfind = new WebdavPropfind().deserialize(req.body, new XmlNamespace(""), nsStore);
        if (nsStore.getNamespaceHref(propfind.ns.nsName) != DAV_NAMESPACE_HREF) {
            res.status(400).send();
            return;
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
        let resourcePathCanonical = this.resourcePathFromReqPath(req.path);
        let element = this.storage.getResource(new WebdavHref(resourcePathCanonical));

        if (!element) {
            res.status(404).send();
            return;
        }

        let resourceChilds = new Map<string, WebdavTreeElement>();
        this.storage.traverse(element, resourceChilds, propfindDepth, 0);

        let omit404 = headers.has("prefer") && headers.get("prefer") == "return=minimal";

        let responses: WebdavResponse[] = [];

        let userProps = this.generateLivePropertiesUserSpecific(userResource, rootNamespace);

        for (let child of resourceChilds.values()) {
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
        }

        // handle live properties
        let multistatusResponse = new WebdavMultiStatus(
            responses,
            undefined // response description
        )

        let xmlHeader = '<?xml version="1.0" encoding="utf-8" ?>\r\n';
        let bodySerialized = multistatusResponse.serialize(nsStoreSerial);
        let body = xmlHeader + bodySerialized;

        console.log("REQ-------------", (req as any).rawBody, req.path);
        console.log("RES-------------", body.substring(0, 10000));

        res.statusMessage = "Multi-Status";
        res.setHeader("Content-Type", "application/xml; charset=\"utf-8\"")
        res.setHeader("Content-Length", body.length)
        res.status(207).send(
            body
        );
    }
}