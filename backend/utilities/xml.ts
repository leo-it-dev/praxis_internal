const XML_ESCAPINGS: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    '\'': '&apos;'
}
const XML_UNESCAPINGS: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&apos;': '\''
}


export function escapeXml(text: string) {
    return text.replace(/[&<>"']/g, m => XML_ESCAPINGS[m] || m);
}

export function unescapeXml(text: string) {
    return text.replace(/(&amp;)|(&lt;)|(&gt;)|(&quot;)|(&apos;)/g, m => XML_UNESCAPINGS[m] || m);
}