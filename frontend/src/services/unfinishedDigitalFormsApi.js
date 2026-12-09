import api from './api';

const quiet = { skipGlobalLoading: true };

export async function fetchUnfinishedDigitalFormsSnapshot(agencyId, {
  scope = 'all',
  schoolOrganizationId = null
} = {}) {
  const params = {};
  if (agencyId) params.agencyId = agencyId;
  if (scope) params.scope = scope;
  if (schoolOrganizationId) params.schoolOrganizationId = schoolOrganizationId;
  const { data } = await api.get('/unfinished-digital-forms/snapshot', { params, ...quiet });
  return data;
}

export async function checkSavedEnrollmentReadiness(agencyId, submissionIds) {
  const { data } = await api.post('/unfinished-digital-forms/readiness', { agencyId, submissionIds }, quiet);
  return data.reviews;
}
export async function acceptSavedEnrollment(agencyId, submissionId, revision) {
  const { data } = await api.post(`/unfinished-digital-forms/${submissionId}/accept`, { agencyId, revision, reviewed: true }, quiet);
  return data;
}

export async function recoverSavedSchoolEnrollment(agencyId, submissionId, action, reason, recipient) {
  const { data } = await api.post(`/unfinished-digital-forms/${submissionId}/recovery`, { agencyId, action, reason, recipient }, quiet);
  return data;
}
