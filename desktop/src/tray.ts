import { Menu, Tray, nativeImage } from 'electron';
import { join } from 'node:path';

export interface OfficeTray {
  /** Shows or clears the dot that says something waits for the owner. */
  setAttention(on: boolean): void;
  /** A balloon beside the icon. Windows only: elsewhere it does nothing. */
  notice(text: string): void;
}

/** The menu bar (macOS) or tray (Windows) icon. It is the way back in, and out, while the window is closed. */
export function createTray(o: { iconDir: string; onOpen(): void; onQuit(): void }): OfficeTray {
  const mac = process.platform === 'darwin';
  const image = (name: string) => nativeImage.createFromPath(join(o.iconDir, name));
  const plain = image(mac ? 'trayTemplate.png' : 'tray.png');
  const attention = image(mac ? 'trayAttentionTemplate.png' : 'tray-attention.png');

  const tray = new Tray(plain);
  tray.setToolTip('Agent Office');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Agent Office', click: () => o.onOpen() },
    { type: 'separator' },
    { label: 'Quit', click: () => o.onQuit() },
  ]));
  // On macOS a click opens the menu; on Windows that is the right button, and the left one opens the office.
  if (!mac) tray.on('click', () => o.onOpen());

  return {
    setAttention: (on) => {
      tray.setImage(on ? attention : plain);
      tray.setToolTip(on ? 'Agent Office needs you' : 'Agent Office');
    },
    notice: (text) => {
      if (process.platform === 'win32') tray.displayBalloon({ iconType: 'info', title: 'Agent Office', content: text });
    },
  };
}
