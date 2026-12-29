/** The desktop app's Background settings, as its main process and the page both see them. */
export interface BackgroundView {
  /** Closing the window leaves the app running, so automations can start. */
  keepRunning: boolean;
  openAtLogin: boolean;
  /** Why starting at login didn't take, and what to do about it. */
  loginProblem: string | null;
}

export type BackgroundPatch = Partial<Pick<BackgroundView, 'keepRunning' | 'openAtLogin'>>;

/** What the desktop app's preload script gives the page. */
export interface BackgroundBridge {
  get(): Promise<BackgroundView>;
  set(patch: BackgroundPatch): Promise<BackgroundView>;
}

/** The channels between the preload script and the main process. */
export const BACKGROUND_CHANNELS = { get: 'background:get', set: 'background:set' } as const;
