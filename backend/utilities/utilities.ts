import { getLogger } from "../logger";

export const b64UrlRegexChar = "[A-Za-z0-9_-]";

let logger = getLogger('utilities');

const VCARD_TEXT_ESCAPE: Record<string,string> = {
    "\\" : "\\\\",
    "," : "\\,",
    ";" : "\\;",
    "\n" : "\\n"
};

const VCARD_TEXT_UNESCAPE: Record<string,string> = {
    "\\\\" : "\\",
    "\\," : ",",
    "\\;" : ";",
    "\\n" : "\n"
};

export function getSystemTimeZone() {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function base64urlDecode(base64url: string) {
    // Replace URL-safe characters with Base64 characters
    let base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');

    // Add padding characters if needed
    while (base64.length % 4 !== 0) {
        base64 += '=';
    }

    // Decode the Base64 string
    return Buffer.from(base64, 'base64').toString('utf8');
}

export function parseSimpleDate(dateStr: string): Date {
    let parts = dateStr.split(".");
    if (parts.length !== 3) {
        logger.error("Error parsing simple date! Not exactly three parts to date!", { date: dateStr });
        return new Date(0);
    }
    return new Date(parseInt(parts[2]), parseInt(parts[1]) - 1, parseInt(parts[0]));
}

export function compare(a: number, b: number): number {
    if (a > b) {
        return 1;
    }
    if (b > a) {
        return -1;
    }
    return 0;
}

export function sum(elements: number[]): number {
    return elements.reduce((last, current) => last + current, 0)
}
export function sumVA(...elements: number[]): number {
    return sum(elements);
}

export async function sleep(milliseconds: number, callback: ((resOut: () => void) => void) | undefined = undefined) {
    let resOut = () => { };
    let prom = new Promise<void>((res, rej) => { resOut = res; })
    setTimeout(async () => {
        if (callback !== undefined) {
            await callback(resOut);
        } else {
            resOut();
        }
    }, milliseconds);
    await prom;
}

export function ensureIsList<T>(obj: T | T[]): T[] {
    return Array.isArray(obj) ? obj : [obj];
}


export function escapeVcardText(text: string) {
    return text.replace(/(\\\\)|(,)|(;)|(\n)/g, m => VCARD_TEXT_ESCAPE[m] || m);
}

export function unescapeVcardText(text: string) {
    return text.replace(/(\\\\\\\\)|(\\,)|(\\;)|(\\n)/g, m => VCARD_TEXT_UNESCAPE[m] || m);
}