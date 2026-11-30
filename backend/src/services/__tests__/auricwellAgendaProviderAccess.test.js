import { beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ person: null, rollout: true, tutoring: vi.fn() }));
vi.mock('../providerServiceOfferings.service.js',()=>({readProviderServices:state.tutoring}));
vi.mock('../../config/database.js', () => ({ onTableWrite: vi.fn(), default: { execute: vi.fn(async sql => {
  if (sql.includes('SELECT u.id,u.first_name')) return [[state.person]];
  if (sql === 'SELECT feature_flags, slug FROM agencies WHERE id = ?') return [[{ feature_flags: { clientSessionBookingRollout: { revision: 1, entries: [{ providerUserId: 19, enabled: state.rollout }] } } }]];
  if (sql.startsWith('SELECT id,work_email,personal_email')) return [[{ login_is_group_email: 1, sso_password_override: 1,
    work_email: 'provider@work.example.test', personal_email: 'provider@personal.example.test', password_hash: 'synthetic-hash' }]];
  if (sql.startsWith('SELECT id,state FROM provider_account_conversions')) return [[]];
  if (sql.startsWith('SELECT u.role,u.is_active')) return [[]];
  if (sql.includes('u.sees_clients,u.has_provider_access')) return [[state.person]];
  if (sql.includes('SELECT DISTINCT c.id')) return [[]];
  throw new Error(`Unexpected synthetic provider eligibility query: ${sql.slice(0, 70)}`);
} ) } }));
vi.mock('../../models/Agency.model.js', () => ({ default: { findById: vi.fn(async () => ({ id: 2, timezone: 'America/Denver' })) } }));
vi.mock('../../models/AgencyServiceLocation.model.js', () => ({ default: { listByAgency: vi.fn(async () => []) } }));
vi.mock('../appointment.service.js', () => ({ resolveBookingOptions: vi.fn(async () => ({ services: [] })) }));
vi.mock('../transitionClientImportAccess.service.js',()=>({hasTransitionClientImportAccess:vi.fn(async()=>false)}));
import { createAuricwellAgendaImporter } from '../auricwellAgendaImport.service.js';
import User from '../../models/User.model.js';
import {hasTransitionClientImportAccess} from '../transitionClientImportAccess.service.js';

const actor = { id: 7, role: 'super_admin' };
const options = () => createAuricwellAgendaImporter().options({ actor, agencyId: 2, providerId: 19 });
beforeEach(() => {
  hasTransitionClientImportAccess.mockResolvedValue(false);
  state.rollout = true;
  state.tutoring.mockResolvedValue({careEligibility:{canProvideTutoring:true},services:[{serviceType:'tutoring',offered:true}]});
  state.person = { id: 19, first_name: 'DEMO', last_name: 'Dual role', role: 'admin', credential: 'LPC', status: 'ACTIVE_EMPLOYEE', is_active: 1, is_archived: 0,
    membership_active: 1, sees_clients: 1, has_provider_access: 1, agency_role: null, public_details_json: null };
});

describe('agenda uses the canonical care and booking eligibility gates', () => {
  it('admits a transition delegate within their active practice without changing their role or allowing cross-practice access',async()=>{
    const delegate={id:8,role:'provider_plus'},membership=vi.spyOn(User,'getAgencies').mockResolvedValue([{id:2,is_active:1}]);
    hasTransitionClientImportAccess.mockImplementation(async(_actor,aid)=>aid===2);
    try {
      await expect(createAuricwellAgendaImporter().options({actor:delegate,agencyId:2,providerId:19})).resolves.toMatchObject({providerId:19});
      expect(delegate).toEqual({id:8,role:'provider_plus'});
      membership.mockResolvedValue([{id:6,is_active:1}]);
      await expect(createAuricwellAgendaImporter().options({actor:delegate,agencyId:2,providerId:19})).rejects.toMatchObject({status:403});
      await expect(createAuricwellAgendaImporter().options({actor:delegate,agencyId:6,providerId:19})).rejects.toMatchObject({status:403});
    }finally{membership.mockRestore();}
  });
  it('accepts active dual-role administrators who see clients and have booking enabled', async () => {
    await expect(options()).resolves.toMatchObject({ agencyId: 2, providerId: 19 });
  });
  it('accepts a selected employee with explicit provider access and enabled client care', async () => {
    state.person.role = 'employee';
    await expect(options()).resolves.toMatchObject({ providerId: 19 });
  });
  it.each([
    ['booking is disabled', () => { state.rollout = false; }],
    ['Sees clients is off', () => { state.person.sees_clients = 0; }],
    ['membership is inactive', () => { state.person.membership_active = 0; }],
    ['tenant role excludes client care', () => { state.person.agency_role = 'support'; }],
    ['staff has no care role or provider access', () => { state.person.role = 'employee'; state.person.has_provider_access = 0; }]
  ])('does not grant access when %s', async (_label, change) => {
    change();
    await expect(options()).rejects.toMatchObject({ status: 403 });
  });
});

it('does not allow one provider to read or plan a different provider’s schedule', async () => {
  const actor = { id: 19, role: 'provider' };
  await expect(createAuricwellAgendaImporter().options({ actor, agencyId: 2, providerId: 20, planner: true }))
    .rejects.toMatchObject({ status: 403, message: 'You can only plan your own schedule.' });
});

it('lets an agency-qualified tutor use EHR transition for their offered learning service without granting clinical care',async()=>{
 state.person.role='staff';state.person.agency_role='tutor';
 await expect(createAuricwellAgendaImporter().options({actor,agencyId:6,providerId:19})).resolves.toMatchObject({providerId:19,agencyId:6});
 expect(state.tutoring).toHaveBeenCalledWith(19,6,expect.anything());
 state.tutoring.mockResolvedValue({careEligibility:{canProvideTutoring:true},services:[{serviceType:'tutoring',offered:false}]});
 await expect(createAuricwellAgendaImporter().options({actor,agencyId:6,providerId:19})).rejects.toMatchObject({status:403});
});
