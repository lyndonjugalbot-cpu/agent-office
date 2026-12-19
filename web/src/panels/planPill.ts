import { formatResetTime, type ClaudeView, type PlanUsage, type PlanWindow } from '@agent-office/shared';

export interface PlanPill {
  text: string;
  name: string;
  tone: 'neutral' | 'accent';
  title: string;
}

const LABELS: Record<string, string> = {
  five_hour: '5-hour',
  seven_day: 'Weekly',
  seven_day_opus: 'Weekly Opus',
  seven_day_sonnet: 'Weekly Sonnet',
};
const ORDER = ['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet'];

const pct = (n: number): string => `${Math.round(n)}%`;

/**
 * What the top bar's plan pill says: usage of the 5-hour and weekly windows, the limit, a sign-in prompt, or that a
 * refusal holds the queue (R22).
 */
export function planPill(usage: PlanUsage, claude: ClaudeView, now: Date, timeZone?: string): PlanPill {
  // M6: before the first sign-in check has finished nothing is known about it, so the pill shows the plan as usual.
  if (claude.state !== 'signed_in' && claude.checkedAt !== null) {
    return { text: 'Sign in to Claude', name: 'Sign in to Claude', tone: 'accent', title: 'Sign in to Claude' };
  }
  if (claude.held !== null) {
    return { text: 'Check Claude sign-in', name: 'Check Claude sign-in', tone: 'accent', title: claude.held };
  }
  // A window whose reset has passed no longer says anything about the plan: it counts as unknown (R23).
  const stale = (win: PlanWindow): boolean => win.resetsAt !== null && new Date(win.resetsAt).getTime() <= now.getTime();
  const windows: Record<string, PlanWindow> = Object.fromEntries(Object.entries(usage.windows).filter(([, win]) => !stale(win)));
  const keys = Object.keys(windows).sort((a, b) => {
    const ia = ORDER.indexOf(a);
    const ib = ORDER.indexOf(b);
    if (ia >= 0 || ib >= 0) return (ia < 0 ? ORDER.length : ia) - (ib < 0 ? ORDER.length : ib);
    return a < b ? -1 : a > b ? 1 : 0;
  });
  const lines = keys.map((key) => {
    const win = windows[key]!;
    const reset = win.resetsAt ? `, resets ${formatResetTime(new Date(win.resetsAt), now, timeZone)}` : '';
    return `${LABELS[key] ?? key}: ${pct(win.utilization)}${reset}`;
  });
  const title = lines.length > 0 ? lines.join('\n') : 'Plan usage not known yet';

  if (usage.limitedUntil && new Date(usage.limitedUntil).getTime() > now.getTime()) {
    const at = formatResetTime(new Date(usage.limitedUntil), now, timeZone);
    return { text: `Limit · resets ${at}`, name: `Plan limit reached, resets at ${at}`, tone: 'neutral', title };
  }
  const five = windows.five_hour;
  const week = windows.seven_day;
  if (!five && !week) return { text: 'Plan —', name: 'Plan usage: not known yet', tone: 'neutral', title };
  return {
    text: `Plan ${five ? pct(five.utilization) : '—'} · Week ${week ? pct(week.utilization) : '—'}`,
    name: `Plan usage: ${five ? `${pct(five.utilization)} of 5-hour limit` : '5-hour limit not known yet'}, ${week ? `${pct(week.utilization)} of weekly limit` : 'weekly limit not known yet'}`,
    tone: 'neutral',
    title,
  };
}
