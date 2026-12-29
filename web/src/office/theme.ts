/**
 * Department interior themes: each floor gets its own designed identity (walls, floors, rug,
 * wall art and a feature prop), the way the concept render shows Engineering slate-blue and
 * techy, Design coral and creative, Marketing purple and bold. Pure data, no three.js.
 */
import { FALLBACK_COLOUR, normaliseColour } from './colour';
import type { FloorMap } from './layout';

export type FeatureProp = 'server' | 'easel' | 'board' | 'shelf' | 'meeting';

export interface FloorTheme {
  name: string;
  wall: string;
  floorWork: string;
  floorBreak: string;
  corridor: string;
  rug: string;
  rugBorder: string;
  accent: string;
  accent2: string;
  art: string[];
  feature: FeatureProp;
}

const THEMES: Array<{ match: RegExp; theme: FloorTheme }> = [
  { match: /engineer|develop|software|tech|platform|infra/, theme: {
    name: 'engineering', wall: '#33475e', floorWork: '#8a6844', floorBreak: '#7d5f3e', corridor: '#6e5436',
    rug: '#2e4257', rugBorder: '#c98a3d', accent: '#e0a458', accent2: '#7fb3c8',
    art: ['#fde68a', '#a7f3d0', '#bfdbfe', '#fbcfe8'], feature: 'server' } },
  { match: /design|creative|art|brand|ux|ui/, theme: {
    name: 'design', wall: '#b45a41', floorWork: '#a97a50', floorBreak: '#9c6f47', corridor: '#8a623d',
    rug: '#7a3b2e', rugBorder: '#e8c39a', accent: '#e8c39a', accent2: '#2f6f6a',
    art: ['#ef476f', '#ffd166', '#06d6a0', '#118ab2'], feature: 'easel' } },
  { match: /market|growth|social|content|media|seo/, theme: {
    name: 'marketing', wall: '#4e3670', floorWork: '#8a6844', floorBreak: '#7d5f3e', corridor: '#6e5436',
    rug: '#3d2a58', rugBorder: '#d9a441', accent: '#d9a441', accent2: '#c65d7b',
    art: ['#facc15', '#f472b6', '#67e8f9', '#a3e635'], feature: 'board' } },
  { match: /data|analytic|research|science/, theme: {
    name: 'data', wall: '#2c3557', floorWork: '#7d5f3e', floorBreak: '#725636', corridor: '#63492d',
    rug: '#232b47', rugBorder: '#4fa3a5', accent: '#4fa3a5', accent2: '#c9a86a',
    art: ['#67e8f9', '#a78bfa', '#f9a8d4', '#fde68a'], feature: 'board' } },
  { match: /product|project|program/, theme: {
    name: 'product', wall: '#20554e', floorWork: '#8a6844', floorBreak: '#7d5f3e', corridor: '#6e5436',
    rug: '#173f3a', rugBorder: '#d9a441', accent: '#d9a441', accent2: '#c65d4e',
    art: ['#fbbf24', '#fb7185', '#a7f3d0', '#bfdbfe'], feature: 'board' } },
  { match: /sales|business|revenue/, theme: {
    name: 'sales', wall: '#3c5c3e', floorWork: '#96714a', floorBreak: '#87663f', corridor: '#775833',
    rug: '#2c4630', rugBorder: '#d9a441', accent: '#d9a441', accent2: '#e8c39a',
    art: ['#f59e0b', '#a3e635', '#fde68a', '#fca5a5'], feature: 'meeting' } },
  { match: /financ|legal|accounting|billing/, theme: {
    name: 'finance', wall: '#26344a', floorWork: '#6e5436', floorBreak: '#63492d', corridor: '#554026',
    rug: '#1d2939', rugBorder: '#b08d3e', accent: '#b08d3e', accent2: '#8aa5c4',
    art: ['#d4af37', '#93c5fd', '#e5e7eb', '#a7f3d0'], feature: 'shelf' } },
  { match: /people|hr|human|talent|culture/, theme: {
    name: 'people', wall: '#7d9471', floorWork: '#b08a5e', floorBreak: '#a27d54', corridor: '#8f6f49',
    rug: '#5c7052', rugBorder: '#e0b48c', accent: '#c96f4a', accent2: '#e8c39a',
    art: ['#f4a261', '#a8dadc', '#e9c46a', '#f1fa8c'], feature: 'shelf' } },
  { match: /support|success|service|help/, theme: {
    name: 'support', wall: '#3e6484', floorWork: '#96714a', floorBreak: '#87663f', corridor: '#775833',
    rug: '#2f4d66', rugBorder: '#d9a441', accent: '#d9a441', accent2: '#5fa88a',
    art: ['#fbbf24', '#34d399', '#f9a8d4', '#bfdbfe'], feature: 'meeting' } },
  { match: /ops|operation|logistic|admin/, theme: {
    name: 'operations', wall: '#6b5a45', floorWork: '#8a6844', floorBreak: '#7d5f3e', corridor: '#6e5436',
    rug: '#4f4232', rugBorder: '#c96f4a', accent: '#c96f4a', accent2: '#2f6f6a',
    art: ['#e8836b', '#2a9d8f', '#e9c46a', '#a8dadc'], feature: 'shelf' } },
];

/** The themes of the boards' new departments (floors redesign 2): chosen by division only, never by words. */
const BOARD_THEMES: Record<string, FloorTheme> = {
  academic: {
    name: 'academic', wall: '#2f4a3c', floorWork: '#7a5a3a', floorBreak: '#6e5034', corridor: '#5f442b',
    rug: '#6a2a2a', rugBorder: '#c9a24a', accent: '#c9a24a', accent2: '#7a2f2f',
    art: ['#c9a24a', '#7a2f2f', '#5b8db8', '#e8c39a'], feature: 'shelf' },
  gamedev: {
    name: 'gamedev', wall: '#2a1f4a', floorWork: '#40395e', floorBreak: '#352f52', corridor: '#2b2646',
    rug: '#1f1a38', rugBorder: '#a855f7', accent: '#22d3ee', accent2: '#f0409a',
    art: ['#22d3ee', '#f0409a', '#a855f7', '#facc15'], feature: 'server' },
  healthcare: {
    name: 'healthcare', wall: '#bfd8d2', floorWork: '#d9dfe0', floorBreak: '#c8d4d6', corridor: '#a9c4c4',
    rug: '#3f8f8a', rugBorder: '#e6f2ef', accent: '#2a9d8f', accent2: '#e76f6f',
    art: ['#2a9d8f', '#e76f6f', '#e9c46a', '#a8dadc'], feature: 'board' },
  paidmedia: {
    name: 'paidmedia', wall: '#30343f', floorWork: '#6b5a48', floorBreak: '#5f4f3f', corridor: '#514335',
    rug: '#23262f', rugBorder: '#f5b63a', accent: '#f5b63a', accent2: '#e5533d',
    art: ['#f5b63a', '#e5533d', '#67e8f9', '#a3e635'], feature: 'board' },
};

/** The theme each board division takes, by its slug, before any word matching. */
export const DIVISION_THEME: Readonly<Record<string, string>> = {
  academic: 'academic', design: 'design', engineering: 'engineering', finance: 'finance',
  'game-development': 'gamedev', healthcare: 'healthcare', marketing: 'marketing', 'paid-media': 'paidmedia',
  support: 'support',
};

/** Every named theme. */
const BY_NAME: Record<string, FloorTheme> = {
  ...Object.fromEntries(THEMES.map((t) => [t.theme.name, t.theme])),
  ...BOARD_THEMES,
};

export const LOBBY_THEME: FloorTheme = {
  name: 'lobby', wall: '#8a6a4e', floorWork: '#7d5f3e', floorBreak: '#725636', corridor: '#63492d',
  rug: '#5e2f26', rugBorder: '#b08d3e', accent: '#b08d3e', accent2: '#3e6484',
  art: ['#d4af37', '#5b8db8', '#e8836b', '#7d9b76'], feature: 'shelf',
};

/** The CEO's floor (CEO spec §9.2): deep navy walls, a walnut floor and gold. */
export const EXECUTIVE_THEME: FloorTheme = {
  name: 'executive', wall: '#1f2a44', floorWork: '#5a3d27', floorBreak: '#523722', corridor: '#4a321f',
  rug: '#17203a', rugBorder: '#d4af37', accent: '#d4af37', accent2: '#3b2416',
  art: ['#d4af37', '#8aa5c4', '#7a3e22', '#e8dcc4'], feature: 'shelf',
};

function mixHex(base: string, colour: string, amount: number): string {
  const ch = (hex: string, i: number): number => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  const out = [0, 1, 2].map((i) => Math.round(ch(base, i) * (1 - amount) + ch(colour, i) * amount));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * A floor's interior theme: its division's board theme when it has one, else matched by department name when one fits, else built from the
 * department's own colour so every floor still looks designed. The lobby is warm and neutral; the CEO's floor is navy and gold.
 */
export function themeFor(floor: Pick<FloorMap, 'kind' | 'division' | 'template' | 'label' | 'color'>): FloorTheme {
  if (floor.kind === 'lobby') return LOBBY_THEME;
  if (floor.kind === 'executive') return EXECUTIVE_THEME;
  const slug = floor.template && floor.template !== 'default' ? floor.template : floor.division;
  const named = slug !== null && slug !== undefined ? DIVISION_THEME[slug] : undefined;
  if (named && BY_NAME[named]) return BY_NAME[named];
  const key = `${floor.division ?? ''} ${floor.label}`.toLowerCase();
  const hit = THEMES.find((t) => t.match.test(key));
  if (hit) return hit.theme;
  const c = normaliseColour(floor.color, FALLBACK_COLOUR);
  return {
    name: 'department',
    wall: mixHex('#ece8e1', c, 0.55),
    floorWork: mixHex('#d4d8de', c, 0.45),
    floorBreak: mixHex('#d4d8de', c, 0.6),
    corridor: mixHex('#d4d8de', c, 0.75),
    rug: mixHex('#f3ead9', c, 0.35),
    rugBorder: c,
    accent: c,
    accent2: '#fbbf24',
    art: [c, '#fbbf24', '#a7f3d0', '#fbcfe8'],
    feature: 'shelf',
  };
}
