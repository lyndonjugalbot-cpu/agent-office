import { join } from 'node:path';

/** GitHub's tool as the installed app ships it. A development build has none and uses the computer's own. */
export function bundledGh(o: { isPackaged: boolean; resourcesPath: string; platform: NodeJS.Platform }): string | undefined {
  return o.isPackaged ? join(o.resourcesPath, 'gh', o.platform === 'win32' ? 'gh.exe' : 'gh') : undefined;
}
