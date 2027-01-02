export const VERSION: string;
export function release(platform: string, arch: string): { url: string; sha256: string; file: string };
export function check(bytes: Uint8Array, sha256: string): void;
