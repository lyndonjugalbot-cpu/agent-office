import { describe, expect, it } from 'vitest';
import { LOBBY_THEME, themeFor, type FloorTheme } from '../src/office/theme';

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
