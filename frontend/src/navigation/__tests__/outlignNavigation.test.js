import { expect, it } from 'vitest';
import { buildDashboardCards, dashboardBaseTabs } from '../dashboardCards.js';
it('provides Outlign and focus links while preserving the original checklist content destination', () => {
  const tabs = dashboardBaseTabs({ momentumListEnabled: true });
  expect(tabs.find(t => t.id === 'checklist').label).toBe('Outlign');
  const cards = buildDashboardCards({ user: { role: 'provider' }, orgSlug: 'synthetic', momentumListEnabled: true, filteredTabs: tabs, brandingStore: { getDashboardCardIconUrl: () => '' } });
  const menu = cards.find(c => c.id === 'momentum_nest');
  expect(menu.label).toBe('Outlign');
  expect(menu.children).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'checklist', kind: 'content' }),
    expect.objectContaining({ to: '/synthetic/tasks', label: 'Open Outlign' }),
    expect.objectContaining({ to: '/synthetic/tasks?focus=1' })
  ]));
});
