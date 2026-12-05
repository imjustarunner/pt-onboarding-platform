import pool from '../config/database.js';
import { publicUploadsUrlFromStoredPath } from '../utils/uploads.js';

export const SCHEDULE_DISPLAY_HELPER_ROLES = ['support', 'admin', 'clinical_practice_assistant', 'super_admin', 'superadmin'];
const staffRoles = ['support','admin','staff','provider','provider_plus','clinical_practice_assistant','supervisor','intern','intern_plus','facilitator','tutor','clinician','assistant_admin','super_admin','superadmin'];
const fail = (status,message) => Object.assign(new Error(message), {status});
const json = value => typeof value === 'string' ? JSON.parse(value) : value || {};
const booleanFields = new Set(['singleColorEnabled','scheduleSideBySide','showMyRooms','hideWeekend','showAllHours','showOfficeQuickGlance']);
const enums = {
  clientNameDisplay:['full','initials','hidden'], timeFormat:['12h','24h'], rowHeightMode:['compact','normal','large','xl'],
  spanMode:['day','agenda','week'], weekStartsOn:['monday','sunday']
};
const displayFields = new Set([...booleanFields,...Object.keys(enums),'singleColor','calendarDisplayTimezone',
  'layoutDefaultsVersion','scheduleDefaultsVersion','schedulePaletteVersion','hiddenHoldReasonCodes','holdReasons']);
export function validateScheduleDisplayUpdate(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key => !['schedule_display_prefs','schedule_color_overrides'].includes(key))) throw fail(400,'Choose calendar display settings.');
  const output = {};
  for (const [field,value] of Object.entries(input)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail(400,'Choose valid calendar display settings.');
    for (const [key,setting] of Object.entries(value)) {
      if (field === 'schedule_color_overrides' || key === 'singleColor') {
        if ((field === 'schedule_color_overrides' && !/^[a-z_]{1,60}$/.test(key)) || typeof setting !== 'string' || !/^#[0-9a-f]{6}$/i.test(setting)) throw fail(400,'Choose a valid calendar color.');
      } else {
        if (!displayFields.has(key)) throw fail(400,'This setting cannot be changed from the calendar display.');
        if (booleanFields.has(key) && typeof setting !== 'boolean') throw fail(400,'Choose a valid display option.');
        if (enums[key] && !enums[key].includes(setting)) throw fail(400,'Choose a valid display option.');
        if (key.endsWith('Version') && (!Number.isInteger(setting) || setting < 0 || setting > 100)) throw fail(400,'Invalid display version.');
        if (key === 'calendarDisplayTimezone' && (typeof setting !== 'string' || setting.length > 100)) throw fail(400,'Choose a valid time zone.');
        if (key === 'calendarDisplayTimezone' && setting !== '') {
          try { new Intl.DateTimeFormat('en', {timeZone:setting}); } catch { throw fail(400,'Choose a valid time zone.'); }
        }
        if (key === 'hiddenHoldReasonCodes' && (!Array.isArray(setting) || setting.length > 40 || setting.some(item => typeof item !== 'string' || item.length > 100))) throw fail(400,'Invalid hidden schedule blocks.');
        if (key === 'holdReasons' && (!Array.isArray(setting) || setting.length > 40 || setting.some(item =>
          !item || Object.keys(item).some(field => !['code','label'].includes(field)) || typeof item.code !== 'string' || item.code.length > 100 || typeof item.label !== 'string' || item.label.length > 200))) throw fail(400,'Invalid schedule block labels.');
      }
    }
    output[field] = value;
  }
  return output;
}

export async function scheduleDisplayAccess(actor, targetUserId, db = pool) {
  const targetId = Number(targetUserId), actorId = Number(actor?.id);
  if (!Number.isSafeInteger(targetId) || targetId < 1 || !Number.isSafeInteger(actorId) || actorId < 1) throw fail(400,'Choose a staff calendar.');
  const [rows] = await db.execute(`SELECT id,role,first_name,last_name,preferred_name,profile_photo_path,is_active,is_archived,is_assistant_account
    FROM users WHERE id IN (?,?)`,[actorId,targetId]);
  const viewer = rows.find(row => Number(row.id) === actorId), target = rows.find(row => Number(row.id) === targetId);
  if (!viewer || !target) throw fail(404,'Staff calendar not found.');
  if (Number(viewer.is_assistant_account) || Number(target.is_assistant_account)
    || !staffRoles.includes(target.role) || !Number(viewer.is_active) || Number(viewer.is_archived)) throw fail(403,'Calendar display access is unavailable.');
  if (actorId === targetId) return {target,agencyId:null};
  if (!SCHEDULE_DISPLAY_HELPER_ROLES.includes(viewer.role) || !Number(target.is_active) || Number(target.is_archived)) throw fail(403,'You cannot change this staff calendar’s display settings.');
  const superadmin = ['super_admin','superadmin'].includes(viewer.role);
  const [agencies] = await db.execute(`SELECT org.id FROM agencies org
    JOIN user_agencies subject ON subject.agency_id=org.id AND subject.user_id=? AND subject.is_active=1
    ${superadmin ? '' : 'JOIN user_agencies helper ON helper.agency_id=org.id AND helper.user_id=? AND helper.is_active=1'}
    WHERE org.is_active=1 AND COALESCE(org.is_archived,0)=0 ORDER BY org.id LIMIT 1`,superadmin ? [targetId] : [targetId,actorId]);
  if (!agencies.length) throw fail(403,'An active shared agency is required to help with this calendar.');
  return {target,agencyId:agencies[0].id};
}

export function scheduleDisplaySubject(user) {
  return {id:Number(user.id),firstName:user.preferred_name || user.first_name || '',lastName:user.last_name || '',
    profilePhotoUrl:publicUploadsUrlFromStoredPath(user.profile_photo_path) || null};
}
export async function readScheduleDisplayPreferences(actor,targetId,db=pool) {
  const {target} = await scheduleDisplayAccess(actor,targetId,db);
  const [[prefs]] = await db.execute('SELECT schedule_display_prefs,schedule_color_overrides FROM user_preferences WHERE user_id=?',[target.id]);
  return {subject:scheduleDisplaySubject(target),schedule_display_prefs:json(prefs?.schedule_display_prefs),
    schedule_color_overrides:json(prefs?.schedule_color_overrides)};
}
export async function saveScheduleDisplayPreferences(actor,targetId,input,db=pool) {
  const updates = validateScheduleDisplayUpdate(input);
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const {target,agencyId} = await scheduleDisplayAccess(actor,targetId,connection);
    await connection.execute('INSERT IGNORE INTO user_preferences (user_id) VALUES (?)',[target.id]);
    const [[before]] = await connection.execute('SELECT schedule_display_prefs,schedule_color_overrides FROM user_preferences WHERE user_id=? FOR UPDATE',[target.id]);
    for (const [field,value] of Object.entries(updates)) {
      await connection.execute(`UPDATE user_preferences SET ${field}=JSON_MERGE_PATCH(COALESCE(${field},JSON_OBJECT()),CAST(? AS JSON)) WHERE user_id=?`,[JSON.stringify(value),target.id]);
    }
    if (Number(actor.id) !== Number(target.id)) {
      const changed = Object.keys(updates);
      await connection.execute(`INSERT INTO admin_audit_log(action_type,actor_user_id,target_user_id,agency_id,metadata)
        VALUES ('schedule_display_preferences_updated',?,?,?,?)`,[actor.id,target.id,agencyId,JSON.stringify({
          before:Object.fromEntries(changed.map(field=>[field,json(before?.[field])])),changes:updates
        })]);
    }
    await connection.commit();
    return {ok:true,subject:scheduleDisplaySubject(target)};
  } catch(error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}
