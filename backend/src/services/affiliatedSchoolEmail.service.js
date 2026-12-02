import { withMessagingJobLock } from './messagingJobLock.service.js';
import pool from '../config/database.js';
import Directory from './googleWorkspaceDirectory.service.js';
import { activeManagedStaff, managedDomain } from './managedWorkspaceGroupPolicy.js';
import { normalizeStaffContactAddress } from '../utils/staffContactAddress.js';

const fail = (message, status) => Object.assign(new Error(message), { status });

async function workAccount(agencyId, userId, db) {
  const [[row]] = await db.execute(`SELECT u.role,u.is_active,u.is_archived,u.is_demo,u.status,
      u.login_is_group_email,u.sso_password_override,ua.is_active AS membership_active,
      a.id,a.is_active AS agency_active,a.organization_type,a.slug,a.feature_flags
    FROM users u JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=?
    JOIN agencies a ON a.id=ua.agency_id WHERE u.id=?`, [agencyId,userId]);
  if (!row || !activeManagedStaff(row)) return null;
  const flags = typeof row.feature_flags === 'string' ? JSON.parse(row.feature_flags || '{}') : row.feature_flags || {};
  if (flags.googleSsoEnabled !== false && ![row.login_is_group_email,row.sso_password_override].some(value => Number(value) === 1)) return null;
  return managedDomain({...row,is_active:row.agency_active});
}

async function schoolGroups(agencyId, userId, addresses, db) {
  const restrict = addresses?.length ? `AND LOWER(TRIM(sp.itsco_email)) IN (${addresses.map(() => '?').join(',')})` : '';
  const [rows] = await db.execute(`SELECT school.id,school.name,LOWER(TRIM(sp.itsco_email)) AS email,
    (EXISTS (SELECT 1 FROM user_agencies ua WHERE ua.user_id=? AND ua.agency_id=school.id AND ua.is_active=1)
      OR EXISTS (SELECT 1 FROM provider_school_assignments psa WHERE psa.provider_user_id=? AND psa.school_organization_id=school.id AND psa.is_active=1)
      OR EXISTS (SELECT 1 FROM client_provider_assignments ca JOIN clients c ON c.id=ca.client_id AND c.agency_id=?
        WHERE ca.provider_user_id=? AND ca.organization_id=school.id AND ca.is_active=1
          AND c.status NOT IN ('ARCHIVED','INACTIVE','TERMINATED'))) AS affiliated
    FROM agencies school JOIN school_profiles sp ON sp.school_organization_id=school.id
    WHERE school.organization_type='school' AND school.is_active=1 AND NULLIF(TRIM(sp.itsco_email),'') IS NOT NULL
      AND (EXISTS (SELECT 1 FROM organization_affiliations oa WHERE oa.organization_id=school.id AND oa.agency_id=? AND oa.is_active=1)
        OR EXISTS (SELECT 1 FROM agency_schools ash WHERE ash.school_organization_id=school.id AND ash.agency_id=? AND ash.is_active=1))
      ${restrict} ORDER BY school.name,school.id`, [userId,userId,agencyId,userId,agencyId,agencyId,...(addresses || [])]);
  return rows;
}

export async function affiliatedSchoolEmailRecipients({ agencyId, userId }, db = pool) {
  const domain = await workAccount(agencyId,userId,db);
  if (!domain) return [];
  const groups = await schoolGroups(agencyId,userId,null,db);
  return groups.filter(group => Number(group.affiliated) === 1 && normalizeStaffContactAddress(group.email).endsWith(`@${domain}`))
    .map(({id,name,email}) => ({id,name,email}));
}

/** This runs immediately before an explicit manual Conversa send, after the
 * usual sender and recipient checks. Membership is scoped to the verified work
 * group and active school affiliation. An existing subscription is preserved. */
export async function ensureAffiliatedSchoolEmailPosting({ identity, userId, recipients }, { db=pool, directory=Directory } = {}) {
  if (identity.identity_key !== `personal_${userId}`) return;
  const agencyId = Number(identity.agency_id);
  const domain = await workAccount(agencyId,userId,db);
  const from = normalizeStaffContactAddress(identity.from_email);
  if (!domain || !from.endsWith(`@${domain}`)) return;
  const addresses = [...new Set(recipients.flatMap(value => String(value || '').match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || [])
    .map(normalizeStaffContactAddress).filter(email => email.endsWith(`@${domain}`) && email !== from))];
  if (!addresses.length) return;
  const groups = await schoolGroups(agencyId,userId,addresses,db);
  if (!groups.length) return;
  if (groups.some(group => Number(group.affiliated) !== 1)) throw fail('Select a school affiliated with your account or contact your scheduling team.',403);
  try {
    const workGroup = await directory.getGroup({groupEmail:from});
    if (normalizeStaffContactAddress(workGroup?.email) !== from) throw fail('Your verified work group is unavailable.',409);
    const admin = await directory.getClient();
    for (const school of groups) {
      const schoolGroup = await directory.getGroup({groupEmail:school.email});
      if (normalizeStaffContactAddress(schoolGroup?.email) !== school.email) throw fail('The affiliated school group needs Workspace setup.',409);
      const policy = await directory.getGroupPostingPolicy(school.email);
      if (['ANYONE_CAN_POST','ALL_IN_DOMAIN_CAN_POST'].includes(policy)) continue;
      if (policy !== 'ALL_MEMBERS_CAN_POST') throw fail('This school group’s posting policy requires a Workspace administrator to review access.',409);
      const membership = await admin.members.hasMember({groupKey:school.email,memberKey:from});
      if (membership.data?.isMember === true) continue;
      const result = await directory.addGroupMember({groupEmail:school.email,memberEmail:from,role:'MEMBER',memberType:'GROUP',deliverySettings:'NONE',client:admin});
      if (!result?.id && !result?.alreadyMember) throw fail('Workspace did not confirm school group access.',503);
      if (result.alreadyMember) continue;
      try {
        await db.execute(`INSERT INTO affiliated_school_posting_grants
          (agency_id,user_id,school_id,group_email,work_group_email,directory_member_id) VALUES (?,?,?,?,?,?)
          ON DUPLICATE KEY UPDATE group_email=VALUES(group_email),directory_member_id=VALUES(directory_member_id),revoked_at=NULL`,
        [agencyId,userId,school.id,school.email,from,result.id]);
      } catch (error) {
        await directory.removeGroupMember({groupEmail:school.email,memberEmail:from}).catch(() => {});
        throw error;
      }
      await db.execute(`INSERT INTO user_activity_log (agency_id,user_id,action_type,metadata)
        VALUES (?,NULL,'affiliated_school_email_access',?)`, [agencyId,JSON.stringify({
        requestedByUserId:userId,schoolOrganizationId:school.id,actor:{kind:'automation',source:'workspace_school_posting'}
      })]);
    }
  } catch (error) {
    if (error.status) throw error;
    throw fail('Workspace could not verify posting access for this school group. Please try again.',503);
  }
}


// Retire app-created memberships when the verified work mailbox or school
// relationship ends. School-managed memberships and any promoted roles are left alone.
export async function retireStaleSchoolPostingGrants() {
  return withMessagingJobLock('school-posting-grants', async () => {
    const [grants] = await pool.execute(`SELECT DISTINCT g.* FROM affiliated_school_posting_grants g
      WHERE g.revoked_at IS NULL ORDER BY g.agency_id,g.user_id,g.school_id`);
    const admin = grants.length ? await Directory.getClient() : null;
    for (const grant of grants) {
      try {
        const id = [grant.agency_id,grant.user_id,grant.school_id,grant.work_group_email];
        const [[identity]] = await pool.execute(`SELECT from_email FROM email_sender_identities WHERE agency_id=? AND identity_key=? AND is_active=1`,
          [grant.agency_id,`personal_${grant.user_id}`]);
        const domain = await workAccount(grant.agency_id,grant.user_id,pool);
        if (domain && normalizeStaffContactAddress(identity?.from_email) === grant.work_group_email) {
          const groups = await schoolGroups(grant.agency_id,grant.user_id,[grant.group_email],pool);
          if (groups.some(s => Number(s.id) === Number(grant.school_id) && Number(s.affiliated) === 1)) continue;
        }
        const membership = await admin.members.get({groupKey:grant.group_email,memberKey:grant.work_group_email})
          .then(result => result.data, error => {
            if (Number(error.code || error.response?.status) === 404) return null;
            throw error;
          });
        if (membership?.id === grant.directory_member_id && membership.type === 'GROUP' && membership.role === 'MEMBER') {
          await Directory.removeGroupMember({groupEmail:grant.group_email,memberEmail:grant.work_group_email});
        }
        await pool.execute(`UPDATE affiliated_school_posting_grants SET revoked_at=UTC_TIMESTAMP(3)
          WHERE agency_id=? AND user_id=? AND school_id=? AND work_group_email=? AND revoked_at IS NULL`, id);
        await pool.execute(`INSERT INTO user_activity_log (agency_id,user_id,action_type,metadata)
          VALUES (?,NULL,'affiliated_school_email_access_retired',?)`, [grant.agency_id,JSON.stringify({
          recipientUserId:grant.user_id,schoolOrganizationId:grant.school_id,actor:{kind:'automation',source:'workspace_school_posting'}
        })]);
      } catch (error) { console.warn('[School posting access] Retirement needs review:', error.code || 'retirement_failed'); }
    }
  });
}
