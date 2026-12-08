import pool from '../config/database.js';
import { activeManagedStaff, managedDomain } from './managedWorkspaceGroupPolicy.js';
import { DEPARTMENTAL_GROUPS, assertDepartmentalGroupAccess } from './departmentalGroupAccess.service.js';
import { isFoundersGroup } from './foundersGroupPolicy.js';
const emails = value => (Array.isArray(value) ? value : [value]).flatMap(v => String(v || '').match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || []).map(e => e.toLowerCase());
const json = value => typeof value === 'string' ? JSON.parse(value || '[]') : value || [];
async function findGroups(where, params, db = pool) {
  try { const [rows] = await db.execute(`SELECT g.*,a.is_active,a.organization_type,a.slug,a.feature_flags FROM managed_workspace_groups g JOIN agencies a ON a.id=g.agency_id WHERE ${where}`,params); return rows || []; }
  catch(e) { if(e.code==='ER_NO_SUCH_TABLE')return []; throw e; }
}
export async function assertManagedGroupManager(group, userId) {
  if(!managedDomain(group) || !userId || (group.group_key!=='spanish'&&!json(group.manager_user_ids).map(Number).includes(Number(userId)))) throw Object.assign(new Error('Only this group’s managers can contact its members.'),{status:403,code:'GROUP_MANAGER_REQUIRED'});
  const [[row]] = await pool.execute(`SELECT u.*,ua.is_active AS membership_active FROM users u JOIN user_agencies ua ON ua.user_id=u.id WHERE u.id=? AND ua.agency_id=?`,[userId,group.agency_id]);
  if(!row || !activeManagedStaff(row)) throw Object.assign(new Error('Active staff membership is required to contact this group.'),{status:403,code:'GROUP_MANAGER_REQUIRED'});
}
export async function assertManagedChatPost(threadId,userId,db = pool) {
  const groups=await findGroups('g.chat_thread_id=?',[threadId],db);
  if(!groups.length)return;
  const group=groups[0];
  if (DEPARTMENTAL_GROUPS[group.group_key]) await assertDepartmentalGroupAccess({ agencyId: group.agency_id, userId, groupKey: group.group_key, db });
  const [[row]]=await db.execute(`SELECT u.*,ua.is_active AS membership_active
    FROM chat_thread_participants p JOIN users u ON u.id=p.user_id
    JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=?
    WHERE p.thread_id=? AND p.user_id=?`,[group.agency_id,threadId,userId]);
  if(!Number(group.is_active) || !row || !activeManagedStaff(row)) {
    throw Object.assign(new Error('Active group membership is required to message this channel.'),{status:403,code:'GROUP_MEMBER_REQUIRED'});
  }
}
export async function assertManagedMeetingGroupEditable(groupId) {
  if((await findGroups('g.meeting_group_id=?',[groupId])).length) throw Object.assign(new Error('This group is managed automatically from staff records. Update staff credentials, work locations, or supervision assignments instead.'),{status:409});
}
async function managedEmailGroups({to, cc, bcc}, agencyId = null) {
  const targets = [...new Set([...emails(to), ...emails(cc), ...emails(bcc)])];
  if (!targets.length) return [];
  const placeholders = targets.map(() => '?').join(',');
  const match = `(LOWER(g.email) IN (${placeholders}) OR (g.group_key='spanish' AND REPLACE(LOWER(g.email),'spanish@','espanol@') IN (${placeholders})))`;
  const groups = await findGroups(agencyId ? `g.agency_id=? AND ${match}` : match,
    agencyId ? [agencyId, ...targets, ...targets] : [...targets, ...targets]);
  return groups.filter(group => !DEPARTMENTAL_GROUPS[group.group_key] && !isFoundersGroup(group));
}

export async function checkGroupEmailPosting({agencyId, userId, to, cc, bcc}) {
  for (const group of await managedEmailGroups({to, cc, bcc}, agencyId)) {
    await assertManagedGroupManager(group, userId);
  }
}

/** Add the same posting restriction used by Send to visible recipient choices. */
export async function annotateManagedGroupEmailAvailability(people, userId) {
  const byAgency = new Map();
  for (const person of people) {
    if (!person.email || !person.agencyId) continue;
    const agencyId = Number(person.agencyId);
    if (!byAgency.has(agencyId)) byAgency.set(agencyId, []);
    byAgency.get(agencyId).push(person);
  }
  for (const [agencyId, recipients] of byAgency) {
    const groups = await managedEmailGroups({to: recipients.map(person => person.email)}, agencyId);
    for (const group of groups) {
      try {
        await assertManagedGroupManager(group, userId);
      } catch (error) {
        if (error.code !== 'GROUP_MANAGER_REQUIRED') throw error;
        const reason = error.message + ' Ask a group manager to send your message.';
        const groupAddresses = new Set([String(group.email).toLowerCase()]);
        if (group.group_key === 'spanish') groupAddresses.add(String(group.email).toLowerCase().replace(/^spanish@/, 'espanol@'));
        for (const person of recipients) {
          if (!groupAddresses.has(String(person.email).trim().toLowerCase())) continue;
          person.methods = [...(person.methods || []).filter(method => method.id !== 'email'),
            {id: 'email', available: false, recommended: false, reason}];
          if (person.preferredMethod === 'email') person.preferredMethod = null;
        }
      }
    }
  }
  return people;
}

/** Expand authorized distribution groups into Bcc only at delivery. */
export async function managedGroupEnvelope({to,cc=null,bcc=null,actorUserId}) {
  const groups = await managedEmailGroups({to, cc, bcc});
  if (!groups.length) return {to, cc, bcc};
  const expanded=new Set(),groupEmails=new Set();
  for(const group of groups) {
    await assertManagedGroupManager(group,actorUserId);
    groupEmails.add(String(group.email).toLowerCase());
    if(group.group_key==='spanish')groupEmails.add(String(group.email).toLowerCase().replace(/^spanish@/,'espanol@'));
    for(const address of json(group.member_emails)) expanded.add(String(address).toLowerCase());
  }
  const keptTo=emails(to).filter(e=>!groupEmails.has(e)),keptCc=emails(cc).filter(e=>!groupEmails.has(e));
  const hidden=[...new Set([...emails(bcc).filter(e=>!groupEmails.has(e)),...expanded])].filter(e=>!keptTo.includes(e)&&!keptCc.includes(e));
  if(!keptTo.length&&!keptCc.length&&!hidden.length)throw Object.assign(new Error('This group has no deliverable staff mailboxes yet.'),{status:409,code:'GROUP_EMPTY'});
  return {to:keptTo.join(', '),cc:keptCc.join(', ')||null,bcc:hidden.join(', ')||null};
}

export async function managedChatPostingAllowed(threadId,userId) {
  try { await assertManagedChatPost(threadId,userId);return true; }
  catch(e) { if(['GROUP_MANAGER_REQUIRED','GROUP_MEMBER_REQUIRED','DEPARTMENTAL_GROUP_ACCESS_REQUIRED'].includes(e.code))return false;throw e; }
}
export async function assertManagedMeetingInvite(groupIds,userId) {
  if(!groupIds.length)return;
  const groups=await findGroups(`g.meeting_group_id IN (${groupIds.map(()=>'?').join(',')})`,groupIds);
  for(const group of groups)await assertManagedGroupManager(group,userId);
}

/** Sending as the intake team is limited to its current app-channel members. */
export async function assertSpanishGroupSender(agencyId,userId) {
 const [[row]]=await pool.execute(`SELECT u.*,ua.is_active AS membership_active FROM managed_workspace_groups g
   JOIN chat_thread_participants p ON p.thread_id=g.chat_thread_id AND p.user_id=?
   JOIN users u ON u.id=p.user_id JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=g.agency_id
   WHERE g.agency_id=? AND g.group_key='spanish' LIMIT 1`,[userId,agencyId]);
 if(!row||!activeManagedStaff(row))throw Object.assign(new Error('Only the Spanish intake team and its Support members can send from this address.'),{status:403,code:'SPANISH_SENDER_REQUIRED'});
}
