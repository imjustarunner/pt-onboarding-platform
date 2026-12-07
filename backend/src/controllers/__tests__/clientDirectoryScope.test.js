import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ execute: vi.fn(), byAgency: vi.fn(), findAll: vi.fn(), byId: vi.fn(), agencies: vi.fn(), supervisorAccess: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: h.execute } }));
vi.mock('../../models/Client.model.js', () => ({ default: { findByAgencyId: h.byAgency, findAll: h.findAll, findById: h.byId } }));
vi.mock('../../models/User.model.js', () => ({ default: { getAgencies: h.agencies, supervisorHasAccess: h.supervisorAccess } }));
vi.mock('../../services/clientRenewalFlags.service.js', () => ({
  computeRenewalFlagsForClients: async () => new Map(), attachRenewalFlagsToClients: rows => rows,
  filterClientsByRenewalFlag: rows => rows
}));

// These controller exports share a module with many write workflows. Keep
// those unrelated workflows inert while executing the real directory handlers,
// real scope helper, role checks, CPA merge and response pagination below.
for (const module of [
  '../../services/clientTerminationWorkflow.service.js', '../../utils/supervisorSchoolAccess.js',
  '../../services/clientCareReadAccess.service.js', '../../services/clientSchedulingGuard.service.js',
  '../../services/clientClosureReview.service.js', '../../services/clientChartIdentity.service.js',
  '../../services/clientServiceCatalog.service.js', '../../services/clientServiceContext.service.js',
  '../../services/parentContactCounts.service.js', '../../services/faxExtraction.service.js',
  '../../services/faxIntake.service.js', '../../services/clientInsurance.service.js',
  '../../services/clientAccountSupportAccess.service.js', '../../models/GuardianInsuranceProfile.model.js',
  '../../services/familyBillingPolicy.service.js', '../../models/ClientStatusHistory.model.js',
  '../../models/ClientNotes.model.js', '../../models/ClientGuardian.model.js',
  '../../models/ClientGuardianIntakeProfile.model.js', '../../models/ClientSchoolStaffRoiAccess.model.js',
  '../../models/Agency.model.js', '../../models/OrganizationAffiliation.model.js', '../../models/AgencySchool.model.js',
  '../../services/storage.service.js', '../../services/documentEncryption.service.js',
  '../../services/providerSlots.service.js', '../../services/d11Compliance.service.js',
  '../../services/clientNotifications.service.js', '../../services/clientOnboardingTask.service.js',
  '../../services/auditEvent.service.js', '../../services/clientAccessLog.service.js',
  '../../services/clientRecordAccess.service.js', '../../models/Notification.model.js',
  '../../services/notificationDispatcher.service.js', '../../services/clientAlerts.service.js',
  '../../utils/clientStatusCatalog.js', '../../services/clientRecordsStatus.service.js',
  '../../services/demographicsImport.service.js', '../../utils/intakeGrade.util.js',
  '../../services/intakeResponsesEncryption.service.js', '../../services/companyEventRegistrationSwitch.service.js',
  '../../models/AgencyIntakeFieldTemplate.model.js', '../../models/IntakeSubmission.model.js',
  '../../services/fallContinuation.service.js', '../../services/clientSchoolYear.service.js',
  '../../services/clientTerminationSchoolYear.service.js', '../../services/clientTerminationDetails.service.js',
  '../../services/enrollmentFollowup.service.js', '../../services/enrollmentFollowupReply.service.js',
  '../../services/clientNameDuplicate.service.js', '../../services/devFill.service.js',
  '../../services/clientRenewal.service.js', '../../services/noteAidClientLifecycle.service.js'
]) vi.doMock(module, () => ({ default: {} }));

const { getClients, getClientsForUser } = await import('../client.controller.js');

const rows = [
  { id: 101, agency_id: 1, provider_id: 7, status: 'CURRENT', full_name: 'Synthetic Own Client' },
  { id: 102, agency_id: 1, provider_id: 9, status: 'CURRENT', full_name: 'Synthetic Other Client' },
  { id: 103, agency_id: 1, provider_id: 9, counseling_provider_id: 7, status: 'CURRENT', full_name: 'Synthetic Service Assignment' },
  { id: 104, agency_id: 1, provider_id: 9, status: 'CURRENT', full_name: 'Synthetic Legacy Assignment' },
  { id: 105, agency_id: 2, provider_id: 9, status: 'CURRENT', full_name: 'Synthetic Other Agency' }
];
const modelFilter = (agencyIds, options) => rows.filter(row => agencyIds.includes(row.agency_id)
  && (!options.provider_id || row.provider_id === Number(options.provider_id) || row.counseling_provider_id === Number(options.provider_id))).map(row => ({ ...row }));
let req, res, next, consoleError;

beforeEach(() => {
  vi.clearAllMocks();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  req = { user: { id: 7, role: 'provider' }, query: {}, params: {} };
  res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  next = vi.fn();
  h.agencies.mockResolvedValue([{ id: 1, organization_type: 'agency', is_active: 1 }]);
  h.byAgency.mockImplementation(async (agencyId, options) => modelFilter([Number(agencyId)], options));
  h.findAll.mockImplementation(async options => modelFilter(options.agency_ids, options));
  h.byId.mockImplementation(async id => rows.find(row => row.id === Number(id)) || null);
  h.supervisorAccess.mockResolvedValue(true);
  h.execute.mockImplementation(async (sql, params = []) => {
    if (sql.includes('SELECT id, name FROM agencies')) return [[{ id: 1, name: 'Synthetic Agency' }]];
    if (sql.includes('SELECT DISTINCT cpa.client_id')) {
      // Include an out-of-scope synthetic row to exercise the controller's
      // defensive agency check on separately hydrated assignment rows too.
      return [Number(params[0]) === 7 ? [{ client_id: 104 }, { client_id: 105 }] : []];
    }
    if (sql.includes('FROM client_status_history') || sql.includes('MIN(ca.created_at)')) return [[]];
    throw new Error(`Unexpected directory query: ${sql}`);
  });
});
afterEach(() => { consoleError.mockRestore(); });

const response = () => res.json.mock.calls.at(-1)?.[0];
const ids = value => (Array.isArray(value) ? value : value.items).map(row => row.id).sort((a, b) => a - b);

describe('directory scope is enforced by the real server handler', () => {
  it.each(['provider', 'provider_plus'])('limits an unfiltered %s request to primary, counseling and legacy assigned clients', async role => {
    req.user.role = role;
    await getClients(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(ids(response())).toEqual([101, 103, 104]);
    expect(h.byAgency).toHaveBeenCalledWith(1, expect.objectContaining({ provider_id: 7 }));
    expect(JSON.stringify(response())).not.toContain('Synthetic Other Client');
    expect(JSON.stringify(response())).not.toContain('Synthetic Other Agency');
  });

  it.each([undefined, '', '0', '9', 'invalid'])('does not broaden provider scope with provider_id=%s', async provider_id => {
    req.query.provider_id = provider_id;
    await getClients(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(ids(response())).toEqual([101, 103, 104]);
    const assignmentRead = h.execute.mock.calls.find(([sql]) => sql.includes('SELECT DISTINCT cpa.client_id'));
    expect(assignmentRead[1]).toEqual([7, 1]);
  });

  it('keeps paginated totals and names within the provider assignment scope', async () => {
    req.query = { paginate: 'true', per_page: '2', page: '1' };
    await getClients(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(response()).toMatchObject({ total: 3, per_page: 2, summary: { total: 3 } });
    expect(response().items).toHaveLength(2);
    expect(h.findAll).not.toHaveBeenCalled();
    expect(JSON.stringify(response())).not.toContain('Synthetic Other Client');
  });

  it('preserves the explicit own-caseload query path and its assigned clients', async () => {
    req.query = { caseload: 'mine', provider_id: '9' };
    await getClients(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(ids(response())).toEqual([101, 103, 104]);
    expect(h.findAll).toHaveBeenCalledWith(expect.objectContaining({ provider_id: 7, providerAgencyIds: [1], directoryAssignments: false }));
    expect(h.byAgency).not.toHaveBeenCalled();
  });

  it.each(['admin', 'support', 'staff'])('preserves agency directory access for %s', async role => {
    req.user.role = role;
    await getClients(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(ids(response())).toEqual([101, 102, 103, 104]);
    expect(h.byAgency).toHaveBeenCalledWith(1, expect.objectContaining({ provider_id: undefined }));
  });

  it('allows an authorized administrator to filter another provider', async () => {
    req.user.role = 'admin'; req.query.provider_id = '9';
    await getClients(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(ids(response())).toEqual([102, 103, 104]);
    expect(h.byAgency).toHaveBeenCalledWith(1, expect.objectContaining({ provider_id: 9 }));
  });

  it('rejects a provider without a usable authenticated id before reading any client', async () => {
    req.user.id = 0;
    await getClients(req, res, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 403 }));
    expect(h.byAgency).not.toHaveBeenCalled(); expect(h.findAll).not.toHaveBeenCalled();
    expect(h.execute).not.toHaveBeenCalled(); expect(res.json).not.toHaveBeenCalled();
  });

  it('preserves supervised caseload access through its explicit authorization route', async () => {
    req.params.userId = '9'; req.query.agencyId = '1';
    await getClientsForUser(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(h.supervisorAccess).toHaveBeenCalledWith(7, 9, 1);
    expect(ids(response())).toEqual([102, 103, 104]);
  });

  it('does not expose another caseload when the supervisor relationship is denied', async () => {
    req.params.userId = '9'; req.query.agencyId = '1'; h.supervisorAccess.mockResolvedValue(false);
    await getClientsForUser(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(h.byAgency).not.toHaveBeenCalled(); expect(h.byId).not.toHaveBeenCalled();
  });
});
