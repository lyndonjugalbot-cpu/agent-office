/** Pure URL guards for Electron navigation and external OAuth links. */
export function isLocalAppUrl(targetUrl: string, appOrigin: string): boolean {
  try {
    return new URL(targetUrl).origin === new URL(appOrigin).origin;
  } catch {
    return false;
  }
}

export function isExternalHttpUrl(targetUrl: string): boolean {
  try {
    const protocol = new URL(targetUrl).protocol;
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}
