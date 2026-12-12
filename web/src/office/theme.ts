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
    name: 'engineering', wall: '#4a5d75', floorWork: '#5d6f86', floorBreak: '#54657c', corridor: '#42536a',
    rug: '#6d8099', rugBorder: '#38bdf8', accent: '#38bdf8', accent2: '#fbbf24',
    art: ['#fde68a', '#a7f3d0', '#bfdbfe', '#fbcfe8'], feature: 'server' } },
  { match: /design|creative|art|brand|ux|ui/, theme: {
    name: 'design', wall: '#e58e73', floorWork: '#c98d64', floorBreak: '#d9a06f', corridor: '#b87a52',
    rug: '#f3e2c7', rugBorder: '#d96f4e', accent: '#d96f4e', accent2: '#2a9d8f',
    art: ['#ef476f', '#ffd166', '#06d6a0', '#118ab2'], feature: 'easel' } },
  { match: /market|growth|social|content|media|seo/, theme: {
    name: 'marketing', wall: '#6d4fa1', floorWork: '#8a6bb5', floorBreak: '#7a5aa8', corridor: '#5d4189',
    rug: '#a78bca', rugBorder: '#facc15', accent: '#facc15', accent2: '#f472b6',
    art: ['#facc15', '#f472b6', '#67e8f9', '#a3e635'], feature: 'board' } },
  { match: /data|analytic|research|science/, theme: {
    name: 'data', wall: '#3f4a7a', floorWork: '#55619a', floorBreak: '#4a568c', corridor: '#36406a',
    rug: '#6b77ad', rugBorder: '#22d3ee', accent: '#22d3ee', accent2: '#a78bfa',
    art: ['#67e8f9', '#a78bfa', '#f9a8d4', '#fde68a'], feature: 'board' } },
  { match: /product|project|program/, theme: {
    name: 'product', wall: '#2f766e', floorWork: '#4b948a', floorBreak: '#3f857b', corridor: '#27655e',
    rug: '#7fb5ab', rugBorder: '#fbbf24', accent: '#fbbf24', accent2: '#fb7185',
    art: ['#fbbf24', '#fb7185', '#a7f3d0', '#bfdbfe'], feature: 'board' } },
  { match: /sales|business|revenue/, theme: {
    name: 'sales', wall: '#4c7a4f', floorWork: '#6b9a6a', floorBreak: '#5d8a5f', corridor: '#3f663f',
    rug: '#93b98a', rugBorder: '#f59e0b', accent: '#f59e0b', accent2: '#fde68a',
    art: ['#f59e0b', '#a3e635', '#fde68a', '#fca5a5'], feature: 'meeting' } },
  { match: /financ|legal|accounting|billing/, theme: {
    name: 'finance', wall: '#35455e', floorWork: '#4d5f7a', floorBreak: '#43536c', corridor: '#2c3a4f',
    rug: '#647691', rugBorder: '#d4af37', accent: '#d4af37', accent2: '#93c5fd',
    art: ['#d4af37', '#93c5fd', '#e5e7eb', '#a7f3d0'], feature: 'shelf' } },
  { match: /people|hr|human|talent|culture/, theme: {
    name: 'people', wall: '#a8bfa5', floorWork: '#c4a484', floorBreak: '#d2b48f', corridor: '#ab8a68',
    rug: '#f0e0cc', rugBorder: '#7d9b76', accent: '#e8836b', accent2: '#7d9b76',
    art: ['#f4a261', '#a8dadc', '#e9c46a', '#f1fa8c'], feature: 'shelf' } },
  { match: /support|success|service|help/, theme: {
    name: 'support', wall: '#5b8db8', floorWork: '#7aa8c9', floorBreak: '#6b9ac0', corridor: '#4a7ba3',
    rug: '#a9c8e0', rugBorder: '#fbbf24', accent: '#fbbf24', accent2: '#34d399',
    art: ['#fbbf24', '#34d399', '#f9a8d4', '#bfdbfe'], feature: 'meeting' } },
  { match: /ops|operation|logistic|admin/, theme: {
    name: 'operations', wall: '#8a7a68', floorWork: '#a8977f', floorBreak: '#9c8a72', corridor: '#756552',
    rug: '#c9bba3', rugBorder: '#e8836b', accent: '#e8836b', accent2: '#2a9d8f',
    art: ['#e8836b', '#2a9d8f', '#e9c46a', '#a8dadc'], feature: 'shelf' } },
];

export const LOBBY_THEME: FloorTheme = {
  name: 'lobby', wall: '#d8cfc0', floorWork: '#b49b78', floorBreak: '#b49b78', corridor: '#a38a66',
  rug: '#8a4b3a', rugBorder: '#d4af37', accent: '#d4af37', accent2: '#5b8db8',
  art: ['#d4af37', '#5b8db8', '#e8836b', '#7d9b76'], feature: 'shelf',
};

function mixHex(base: string, colour: string, amount: number): string {
  const ch = (hex: string, i: number): number => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  const out = [0, 1, 2].map((i) => Math.round(ch(base, i) * (1 - amount) + ch(colour, i) * amount));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * A floor's interior theme: matched by department name when one fits, else built from the
 * department's own colour so every floor still looks designed. The lobby is warm and neutral.
 */
export function themeFor(floor: Pick<FloorMap, 'kind' | 'division' | 'label' | 'color'>): FloorTheme {
  if (floor.kind === 'lobby') return LOBBY_THEME;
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
