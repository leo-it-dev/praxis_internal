import https = require('node:https');
import express = require('express');
import * as config from 'config';
import * as fs from 'fs';
import * as koffi from 'koffi';
import * as path from 'path';
import * as kerberos from './framework/kerberos-handler';
import * as ssl from './ssl/ssl';

/**
 * Endpoint modules
 */
import { EntityType } from '../api_common/generic_types/chunk';
import { Customer } from '../api_common/generic_types/customer';
import { EWebdavUserPrivilege, WebdavSResourceType } from '../api_common/generic_types/vcard';
import { ApiModule } from './api_module';
import { DeploymentType } from './deployment';
import { AdfsOidc } from './framework/adfs_oidc_instance';
import * as ors from './framework/openrouteservice';
import { RepeatedTaskScheduler } from './framework/scheduled_events';
import { WebdavSAddressBook, WebdavSContact, WebdavSPrincipal, WebdavSResource } from './framework/webdav/elements/storage_elements';
import { WebdavHref } from './framework/webdav/elements/xml/webdav_xmlelements';
import { VCard3, VCard3AdrType, VCard3Tel, VCard3TelType } from './framework/webdav/vcard';
import { WebDAVServer } from './framework/webdav/webdav_server';
import { WebdavMemoryStorage } from './framework/webdav/webdav_memory_storage';
import { getLogger } from './logger';
import { ApiModuleAuth } from './modules/auth/api_auth';
import { ApiModuleCustomerLdapMirror } from './modules/customer_ldap_mirror/api_customer_ldap_mirror';
import { ApiModuleEntities } from './modules/entities/api_entities';
import { ApiModuleLdapQuery } from './modules/ldapquery/api_ldapquery';
import { ApiModuleMeta } from './modules/meta/api_meta';
import { ApiModuleNews } from './modules/news/api_news';
import { ApiModuleQs } from './modules/qs/api_qs';
import { ApiModuleTravelExpenses } from './modules/travel-expenses/api_travel-expenses';
import { WebdavStorageController } from './framework/webdav/webdav_storage_controller';
import { WebdavEntityStorage } from './framework/webdav/webdav_entity_storage';
import { ApiModuleCarddav } from './modules/carddav/api_carddav';


// ensure c-binding libraries correctly use UTF8 encoding.
const libc = koffi.load('libc.so.6');
const setlocale = libc.func('char *setlocale(int category, const char *locale)');
const LC_ALL = 6;
console.log('C: locale: ', setlocale(LC_ALL, 'de_DE.UTF8'));
console.log('C: locale: ', setlocale(LC_ALL, null));

export const BODY_SIZE_LIMIT = '10mb';


let apiModulesInstances: ApiModule[] = [];

let deploymentType: DeploymentType = DeploymentType.DEVELOPMENT;

let moduleLogger = getLogger('index');

let repeatedTaskScheduler = new RepeatedTaskScheduler();

function initializeDevelopmentBuildEnvironment(projectRoot: string) {
    moduleLogger.info("--- Preparing development environment ---");
    let runtimeRoot = path.join(projectRoot, 'js', 'backend');

    let copyPaths = [
        {
            src: path.join(projectRoot, 'ssl', 'certs'),
            dest: path.join(runtimeRoot, 'ssl', 'certs')
        },
        {
            src: path.join(projectRoot, 'framework', 'databases'),
            dest: path.join(runtimeRoot, 'framework', 'databases')
        },
        {
            src: path.join(projectRoot, 'framework', 'auth'),
            dest: path.join(runtimeRoot, 'framework', 'auth')
        }
    ]

    for (let copyPath of copyPaths) {
        if (!fs.existsSync(copyPath.dest)) {
            moduleLogger.info("    - Copying path ", { src: copyPath.src, dst: copyPath.dest });
            fs.cpSync(copyPath.src, copyPath.dest, { recursive: true });
        } else {
            moduleLogger.info("    - Skipping path. - already exists - ", { src: copyPath.src, dst: copyPath.dest });
        }
    }
    moduleLogger.info("--- Preparing development environment finished ---");
}

async function runSecureRedirectServer() {
    let redirectionLogger = getLogger('https-redirection-server');

    redirectionLogger.info("Starting up secure redirection server on port 80...");
    const app = express();
    // redirect every single incoming request to https
    app.use(function (req, res) {
        redirectionLogger.debug("Redirected request to " + req.url + " from HTTP to HTTPS!");
        res.redirect(getServeDomain() + req.originalUrl);
    });
    app.listen(80);
    redirectionLogger.info("Secure redirect server is running on port 80!");
}

async function startup() {
    // Change directory to project root (ts-files)
    const projectRoot = require('path').resolve('./');
    process.chdir(projectRoot);
    __dirname = projectRoot;

    // The file structure slightly differs between deployment and development run.
    // We can use this information to determine whether or not we are run in development or deploy environment.
    const filePathFrontendDev = '../frontend/intranet/dist/intranet/browser';
    const filePathFrontendDepl = '../frontend/intranet/browser';

    if (fs.existsSync(filePathFrontendDev)) {
        deploymentType = DeploymentType.DEVELOPMENT;
        moduleLogger.info("File structure indicates deployment mode", { mode: "DEVELOPMENT" });
        initializeDevelopmentBuildEnvironment(projectRoot);
    } else if (fs.existsSync(filePathFrontendDepl)) {
        deploymentType = DeploymentType.PRODUCTION;
        moduleLogger.info("File structure indicates deployment mode", { mode: "PRODUCTION" });
    } else {
        moduleLogger.error("File structure seems odd. Can't find frontend, won't start!");
        return;
    }

    moduleLogger.debug("Env: ", { env: process.env });
    moduleLogger.info("Loading configuration file: ", { configFileName: process.env.NODE_ENV });

    const filePathFrontend = deploymentType == DeploymentType.PRODUCTION ? filePathFrontendDepl : filePathFrontendDev;
    const app = express();

    moduleLogger.info("started server");
    const apiModules = [
        ApiModuleEntities,
        ApiModuleMeta,
        ApiModuleAuth,
        ApiModuleQs,
        ApiModuleLdapQuery,
        ApiModuleNews,
        ApiModuleTravelExpenses,
        ApiModuleCustomerLdapMirror,
        ApiModuleCarddav
    ];

    ssl.initSSL();
    repeatedTaskScheduler.schedulerInit();
    ors.init();
    kerberos.initializeKerberos();

    // Initialize framework classes needed by modules below ------
    await AdfsOidc.initialize();

    // Now initialize all intranet modules -------
    let moduleLoaderLogger = moduleLogger.child({ service: 'module-loader' });
    moduleLoaderLogger.info("Starting module loader ---");

    for (let apiModuleClass of apiModules) {
        let apiModule = new apiModuleClass(app);
        moduleLoaderLogger.info("Loading Api Backend Module on basepath: ", { module: apiModuleClass.name, basepath: apiModule.basepath() });
        await apiModule.initializeModuleInternal();
        await apiModule.initialize();
        apiModule.registerEndpoints();
        apiModulesInstances.push(apiModule);
    }
    moduleLoaderLogger.info("Finished module loader ---");

    app.use(express.json({ limit: BODY_SIZE_LIMIT }));

    app.use(express.static(path.join(__dirname, filePathFrontend)));

    app.use((req, res, next) => {
        if (req.url.includes("ngsw.json") || req.url.includes("worker-basic.min.js")) {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
            res.setHeader("Pragma", "no-cache");
            res.setHeader("Expires", "0");
        }
        next();
    });

    // /{*splat}
    // for default requests (to /) serve index.html
    app.get(/^(?!\/module).*/, (req: express.Request, res: express.Response) => {
        res.sendFile(path.join(__dirname, path.join(filePathFrontend, 'index.html')));
    });

    startTestWebDAV();

    runSecureRedirectServer();
    https.createServer(ssl.SSL_OPTIONS, app).listen(443);
}

async function startTestWebDAV() {
    let carddavApi = getApiModule(ApiModuleCarddav)!;

    function carddavPathFromCommonId(commonId: string) {
        return "/ab/carddav/" + commonId + ".vcf";
    }

    let phonePrincipalResource = new WebdavSPrincipal(
        new WebdavHref("/principals/crddv-mrror-phones/", WebdavSResourceType.PRINCIPAL),
        undefined,
        config.get("carddav-mirror.USERNAME"),
        config.get("carddav-mirror.PASSWORD"),
        undefined
    );

    let rootResource = new WebdavSResource(
        new WebdavHref("/", WebdavSResourceType.COLLECTION),
        [WebdavSResourceType.COLLECTION],
        undefined,
        new Map([
            [phonePrincipalResource.resourceUri, [EWebdavUserPrivilege.READ, EWebdavUserPrivilege.WRITE]]
        ])
    );

    let writableAddressBookResource = new WebdavSAddressBook(
        new WebdavHref("/ab/carddavwr/", WebdavSResourceType.ADDRESS_BOOK),
        undefined,
        new Map([
            [phonePrincipalResource.resourceUri, [EWebdavUserPrivilege.READ, EWebdavUserPrivilege.WRITE, EWebdavUserPrivilege.BIND, EWebdavUserPrivilege.UNBIND, EWebdavUserPrivilege.WRITE_CONTENT]]
        ]),
        "Sonstiges"
    );



    let storageController = new WebdavStorageController();
    let memoryStore = new WebdavMemoryStorage(rootResource);
    let entityStore = new WebdavEntityStorage(writableAddressBookResource, carddavApi);
    storageController.registerStorageBackend(new WebdavHref("/", WebdavSResourceType.COLLECTION), memoryStore);
    storageController.registerStorageBackend(new WebdavHref("/ab/carddavwr/", WebdavSResourceType.ADDRESS_BOOK), entityStore);

    let principals = await storageController.registerResource(memoryStore.rootElement, new WebdavSResource(
        new WebdavHref("/principals/", WebdavSResourceType.COLLECTION),
        [WebdavSResourceType.COLLECTION],
        undefined,
        undefined
    ));
    let phonePrincipal = await storageController.registerResource(principals, phonePrincipalResource);
    let addressBookRoot = await storageController.registerResource(memoryStore.rootElement, new WebdavSResource(
        new WebdavHref("/ab/", WebdavSResourceType.COLLECTION),
        [WebdavSResourceType.COLLECTION],
        undefined,
        new Map([
            [phonePrincipal.resource.resourceUri, [EWebdavUserPrivilege.READ, EWebdavUserPrivilege.WRITE]]
        ])
    ));
    let carddavResource = await storageController.registerResource(addressBookRoot, new WebdavSAddressBook(
        new WebdavHref("/ab/carddav/", WebdavSResourceType.ADDRESS_BOOK),
        undefined,
        new Map([
            [phonePrincipal.resource.resourceUri, [EWebdavUserPrivilege.READ]]
        ]),
        "Pegasus-Mirror"
    ));
    let carddavResourceWritable = await storageController.registerResource(addressBookRoot, writableAddressBookResource);

    entityStore.initItems();
    
    function carddavContactFromEntity(entity: Customer) {
        let firstName = "";
        let givenName = "";
        if (entity.givenName.trim() == "" && entity.firstName.includes(" "))
        {
            firstName = entity.firstName.split(" ")[0];
            givenName = entity.firstName.substring(entity.firstName.indexOf(" ") + 1, entity.firstName.length);
        } else {
            firstName = entity.firstName;
            givenName = entity.givenName;
        }

        let telephones: VCard3Tel[] = [];
        if (entity.phone) {
            telephones.push({ number: entity.phone, type: [VCard3TelType.work, VCard3TelType.voice] })
        }
        if (entity.phone2) {
            telephones.push({ number: entity.phone2, type: [VCard3TelType.work, VCard3TelType.voice] })
        }
        if (entity.handy) {
            telephones.push({ number: entity.handy, type: [VCard3TelType.cell, VCard3TelType.voice] })
        }
        if (entity.fax) {
            telephones.push({ number: entity.fax, type: [VCard3TelType.fax] })
        }

        let vcard = VCard3.construct(firstName, givenName, firstName + " " + givenName, telephones, [
            {
                place: entity.place,
                plz: entity.plz+"",
                street: entity.street,
                type: [ VCard3AdrType.home ]
            }
        ], entity.commonId, entity.image, entity.memo, undefined, entity.nonpaying ? "⚠️💸" : "");

        return new WebdavSContact(
            entity.commonId, 
            new WebdavHref(carddavPathFromCommonId(entity.commonId), WebdavSResourceType.RESOURCE), 
            [WebdavSResourceType.RESOURCE], 
            vcard, 
            undefined,
            entity.changed
        );
    }

    let moduleEntities = getApiModule<ApiModuleEntities>(ApiModuleEntities);
    let resources = (await moduleEntities!.getCustomerEntries())?.map(entity => carddavContactFromEntity(entity));
    let deletedResources = (await moduleEntities!.getDeletedCustomerEntries());

    for (let resource of resources) {
        await storageController.registerResource(carddavResource, resource);
    }
    for (let deleted of deletedResources) {
        await storageController.registerDeletedCustomer(new WebdavHref(carddavPathFromCommonId(deleted.commonId), WebdavSResourceType.RESOURCE).path, deleted.deleted);
    }

    moduleEntities?.registerDataObserver({
        async entityAdded(entityType, entity) {
            if (entityType == EntityType.CUSTOMER) {
                await storageController.registerResource(carddavResource, carddavContactFromEntity(entity as Customer));
            }
        },
        async entityDeleted(entityType, entity) {
            if (entityType == EntityType.CUSTOMER) {
                let path = new WebdavHref(carddavPathFromCommonId(entity.commonId), WebdavSResourceType.RESOURCE);
                let resource = storageController.getResource(path);
                if (resource) {
                    await storageController.dropResource(resource, entity.deleted);
                }
            }
        },
        async entityModified(entityType, entity) {
            if (entityType == EntityType.CUSTOMER) {
                let path = new WebdavHref(carddavPathFromCommonId(entity.commonId), WebdavSResourceType.RESOURCE);
                let resource = storageController.getResource(path);
                if (resource) {
                    await storageController.dropResource(resource, new Date().getTime());
                    await storageController.registerResource(carddavResource, carddavContactFromEntity(entity as Customer));
                }
            }
        },
    });

    new WebDAVServer(storageController);
}

startup();

export function getApiModule<T = ApiModule>(apiModuleClass: { new(...args: any[]): T }): T | undefined {
    for (let apiModule of apiModulesInstances) {
        if (apiModule instanceof apiModuleClass) {
            return apiModule;
        }
    }
    return undefined;
}

export function getDeploymentType(): DeploymentType {
    return deploymentType;
}

export function getRepeatedScheduler(): RepeatedTaskScheduler {
    return repeatedTaskScheduler;
}

export function getServeDomain(): string {
    return 'https://' + config.get('generic.SERVE_DOMAIN');
}