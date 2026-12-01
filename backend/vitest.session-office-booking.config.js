import scheduling from './vitest.scheduling.config.js';
export default { ...scheduling, test: { ...scheduling.test, pool: 'forks', include: [
  ...scheduling.test.include,
  'src/services/__tests__/schoolAppointmentSetting.test.js',
  'src/services/__tests__/appointmentOfficeReservation.test.js',
  'src/models/__tests__/OfficeLocation.physical.test.js'
] } };
