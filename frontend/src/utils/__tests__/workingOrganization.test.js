import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearChosenOrganization,
  readChosenOrganizationId,
  rememberChosenOrganization,
  resolveWorkingOrganization
} from '../workingOrganization.js';

const itscollc = {
  id: 450,
  name: 'ITSCOLLC',
  slug: 'auricwell-qa-demo',
  organization_type: 'agency',
  feature_flags: {}
};
const schoolBridge = {
  id: 456,
  name: 'SchoolCareBridge QA Company',
  slug: 'scb-qa-company',
  organization_type: 'agency',
  feature_flags: { schoolCareBridgeOnly: true }
};
const production = { id: 3, name: 'ITSCO', slug: 'itsco', organization_type: 'agency' };

describe('working organization', () => {
  beforeEach(() => {
    clearChosenOrganization();
  });

  it('resolves an authorized named route ahead of the saved default', () => {
    const resolved = resolveWorkingOrganization({
      memberships: [schoolBridge, itscollc],
      chosenOrganizationId: 450,
      currentOrganization: schoolBridge,
      routeSlug: 'scb-qa-company',
      role: 'provider'
    });
    expect(resolved.id).toBe(456);
  });

  it('uses a matching URL on first entry', () => {
    const resolved = resolveWorkingOrganization({
      memberships: [schoolBridge, itscollc],
      routeSlug: 'auricwell-qa-demo',
      role: 'support'
    });
    expect(resolved.id).toBe(450);
  });

  it('does not let a host slug that is not a membership replace the current organization', () => {
    const resolved = resolveWorkingOrganization({
      memberships: [schoolBridge, itscollc],
      currentOrganization: itscollc,
      routeSlug: 'itsco',
      role: 'provider'
    });
    expect(resolved.id).toBe(450);
  });

  it('prefers the full QA agency over SchoolCareBridge on a first visit', () => {
    const resolved = resolveWorkingOrganization({
      memberships: [schoolBridge, itscollc],
      role: 'provider'
    });
    expect(resolved.id).toBe(450);
  });

  it('still prefers a production agency over a QA agency when neither was chosen', () => {
    const resolved = resolveWorkingOrganization({
      memberships: [itscollc, production],
      role: 'admin'
    });
    expect(resolved.slug).toBe('itsco');
  });

  it('stores the choice per person', () => {
    rememberChosenOrganization(20, 450);
    expect(readChosenOrganizationId(20)).toBe(450);
    expect(readChosenOrganizationId(21)).toBeNull();
    clearChosenOrganization();
    expect(readChosenOrganizationId(20)).toBeNull();
  });
});

it('preserves eligible cross-company reads while omitting disabled and inactive memberships', async () => {
  const { conversaCompanyIds, namedMembership } = await import('../workingOrganization.js');
  const disabled = { id: 463, slug: 'juniper', feature_flags: '{"plotlineOnly":true}' };
  const former = { id: 464, slug: 'former', membership_is_active: 0 };
  const rows = [disabled, production, itscollc, former];
  expect(conversaCompanyIds(itscollc, rows)).toEqual([450, 3]);
  expect(conversaCompanyIds(former, rows)).toEqual([3, 450]);
  expect(namedMembership(rows, 'former')).toBeNull();
});
it('preserves a school workspace and a scoped secure resource link alongside eligible memberships', async () => {
  const { conversaCompanyIds } = await import('../workingOrganization.js');
  const school = { id:99, organization_type:'school' };
  expect(conversaCompanyIds(school, [school, production])).toEqual([99,3]);
  expect(conversaCompanyIds(production, [production], 99)).toEqual([99,3]);
});
