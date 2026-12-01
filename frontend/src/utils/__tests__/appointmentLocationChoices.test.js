import { expect, it } from 'vitest';
import { appointmentLocationChoices } from '../appointmentLocationChoices.js';
const office = { id: 16, placeOfService: '11', name: 'Office', physicalOfficeLocationId: 1, physicalOfficeName: '437 Windchime' };
it('offers one physical office while retaining a saved billing-specific service location', () => {
  const rows = [office, { ...office, id: 22, billingOfficeLocationId: 8 }];
  expect(appointmentLocationChoices(rows)).toMatchObject([{ id: 16, label: '437 Windchime' }]);
  expect(appointmentLocationChoices(rows, 22)).toMatchObject([{ id: 22, label: '437 Windchime' }]);
  expect(rows).toHaveLength(2);
});
it('keeps different buildings and school sites separate even when they bill through Windchime', () => {
  const rows = [office, { ...office, id: 23, physicalOfficeLocationId: 6, physicalOfficeName: 'Denver' },
    { ...office, id: 30, name: 'School A', placeOfService: '03', schoolOrganizationId: 5 },
    { ...office, id: 31, name: 'School B', placeOfService: '03', schoolOrganizationId: 6 }];
  expect(appointmentLocationChoices(rows)).toHaveLength(4);
});
