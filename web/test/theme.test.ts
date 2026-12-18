import { describe, expect, it } from 'vitest';
import { LOBBY_THEME, themeFor, type FloorTheme, DIVISION_THEME } from '../src/office/theme';

const dept = (label: string, division = '', color = '#3366ff') =>
  ({ kind: 'department' as const, division, label, color });

describe('themeFor', () => {
  it.each([
    ['Platform Team', 'engineering', '#33475e', '#c98a3d', 'server'],
    ['UX Research', 'design', '#b45a41', '#e8c39a', 'easel'],
    ['Growth', 'marketing', '#4e3670', '#d9a441', 'board'],
    ['Analytics', 'data', '#2c3557', '#4fa3a5', 'board'],
    ['Program Office', 'product', '#20554e', '#d9a441', 'board'],
    ['Revenue', 'sales', '#3c5c3e', '#d9a441', 'meeting'],
    ['Billing', 'finance', '#26344a', '#b08d3e', 'shelf'],
    ['Talent', 'people', '#7d9471', '#e0b48c', 'shelf'],
    ['Customer Success', 'support', '#3e6484', '#d9a441', 'meeting'],
    ['Logistics', 'operations', '#6b5a45', '#c96f4a', 'shelf'],
  ])('matches %s to the %s theme', (label, name, wall, rugBorder, feature) => {
    const t = themeFor(dept(label));
    expect(t.name).toBe(name);
    expect(t.wall).toBe(wall);
    expect(t.rugBorder).toBe(rugBorder);
    expect(t.feature).toBe(feature);
  });

  it('matches on the division as well as the label, ignoring case', () => {
    expect(themeFor(dept('Crew', 'DESIGN')).name).toBe('design');
  });

  it('gives the lobby its own warm theme', () => {
    const t = themeFor({ kind: 'lobby', division: null, label: 'Lobby', color: '#9ca3af' });
    expect(t).toBe(LOBBY_THEME);
    expect(t.wall).toBe('#8a6a4e');
  });

  it('builds an unmatched department from its own colour with a shelf', () => {
    const t = themeFor(dept('Moonshots'));
    expect(t).toMatchObject({ name: 'department', rugBorder: '#3366ff', accent: '#3366ff', accent2: '#fbbf24', feature: 'shelf' });
  });

  it('uses #rrggbb colours everywhere', () => {
    const labels = ['Platform', 'Design', 'Growth', 'Data', 'Product', 'Sales', 'Finance', 'People', 'Support', 'Ops', 'Moonshots'];
    const themes: FloorTheme[] = [...labels.map((l) => themeFor(dept(l))), LOBBY_THEME];
    for (const t of themes) {
      const colours = [t.wall, t.floorWork, t.floorBreak, t.corridor, t.rug, t.rugBorder, t.accent, t.accent2, ...t.art];
      for (const c of colours) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe('themes by division (floors redesign 2)', () => {
  const dept = (division: string, label: string) => themeFor({ kind: 'department', division, label, color: '#000000' });
  it('Game Development and Paid Media take their own themes, not the word-matched ones', () => {
    expect(dept('game-development', 'Game Development').name).toBe('gamedev');
    expect(dept('paid-media', 'Paid Media').name).toBe('paidmedia');
  });
  it('every board division takes its theme by its slug', () => {
    expect(Object.entries(DIVISION_THEME)).toEqual([
      ['academic', 'academic'], ['design', 'design'], ['engineering', 'engineering'], ['finance', 'finance'],
      ['game-development', 'gamedev'], ['healthcare', 'healthcare'], ['marketing', 'marketing'],
      ['paid-media', 'paidmedia'], ['support', 'support'],
    ]);
    for (const [division, name] of Object.entries(DIVISION_THEME)) expect(dept(division, 'Anything').name).toBe(name);
  });
  it('a division without a board still takes its word-matched theme', () => {
    expect(dept('product', 'Product').name).toBe('product');
  });
  it.each([
    ['academic', ['#2f4a3c', '#7a5a3a', '#6e5034', '#5f442b', '#6a2a2a', '#c9a24a', '#c9a24a', '#7a2f2f'], ['#c9a24a', '#7a2f2f', '#5b8db8', '#e8c39a']],
    ['game-development', ['#2a1f4a', '#40395e', '#352f52', '#2b2646', '#1f1a38', '#a855f7', '#22d3ee', '#f0409a'], ['#22d3ee', '#f0409a', '#a855f7', '#facc15']],
    ['healthcare', ['#bfd8d2', '#d9dfe0', '#c8d4d6', '#a9c4c4', '#3f8f8a', '#e6f2ef', '#2a9d8f', '#e76f6f'], ['#2a9d8f', '#e76f6f', '#e9c46a', '#a8dadc']],
    ['paid-media', ['#30343f', '#6b5a48', '#5f4f3f', '#514335', '#23262f', '#f5b63a', '#f5b63a', '#e5533d'], ['#f5b63a', '#e5533d', '#67e8f9', '#a3e635']],
  ])('the %s theme has the board colours', (division, swatches, art) => {
    const t = dept(division, 'x');
    expect([t.wall, t.floorWork, t.floorBreak, t.corridor, t.rug, t.rugBorder, t.accent, t.accent2]).toEqual(swatches);
    expect(t.art).toEqual(art);
  });
});
