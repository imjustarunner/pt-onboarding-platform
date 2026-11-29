import { expect, it } from 'vitest';
import { buildDashboardCards, dashboardBaseTabs } from '../dashboardCards.js';
it('provides one branded Outlign link for active staff', () => {
  const tabs = dashboardBaseTabs({ momentumListEnabled: true });
  expect(tabs.find(t => t.id === 'checklist').label).toBe('Outlign');
  const cards = buildDashboardCards({ user: { role: 'provider' }, orgSlug: 'synthetic', momentumListEnabled: true, isOnboardingComplete: true, filteredTabs: tabs, brandingStore: { getDashboardCardIconUrl: () => '' } });
  const menu = cards.find(c => c.id === 'momentum_nest');
  expect(menu).toMatchObject({ label: 'Outlign', kind: 'link', to: '/synthetic/tasks', iconUrl: '/assets/outlign/icon.svg' });
  expect(menu.children).toBeUndefined();
});

it('keeps the checklist accessible during onboarding', () => {
  const cards = buildDashboardCards({
    user: { role: 'provider' }, orgSlug: 'synthetic', momentumListEnabled: true,
    filteredTabs: dashboardBaseTabs({ momentumListEnabled: true }),
    brandingStore: { getDashboardCardIconUrl: () => '' }
  });
  expect(cards.find(c => c.id === 'momentum_nest').children).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'checklist', kind: 'content', label: 'Checklist' })
  ]));
});
