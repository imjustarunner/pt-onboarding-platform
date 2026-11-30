import pool from '../config/database.js';
import Notification from '../models/Notification.model.js';
import { isSharedPlatformSupportTicket } from './sharedSupportEmailAccess.service.js';

export async function notifyReferralSupport({agencyId,ticketId,actorUserId=null,title='Referral support request',shareWithPlatform=false}, dependencies={}) {
  const db=dependencies.database || pool;
  const notify=dependencies.notify || (input=>Notification.create(input));
  let shared=false;
  if(shareWithPlatform) {
    const [[ticket]]=await db.execute('SELECT * FROM support_tickets WHERE id=? AND agency_id=?',[ticketId,agencyId]);
    shared=await isSharedPlatformSupportTicket(ticket,db);
  }
  const [members] = await db.execute(`SELECT DISTINCT u.id FROM users u
    LEFT JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=? AND ua.is_active=1
    LEFT JOIN agencies a ON a.id=ua.agency_id AND a.is_active=1 AND COALESCE(a.is_archived,0)=0
    WHERE COALESCE(u.is_active,1)=1 AND COALESCE(u.is_archived,0)=0
      AND COALESCE(u.is_assistant_account,0)=0 AND COALESCE(u.is_demo,0)=0
      AND ((ua.user_id IS NOT NULL AND (LOWER(COALESCE(NULLIF(ua.agency_role,''),u.role)) IN ('support','admin','super_admin')
        OR (a.account_owner_user_id=u.id AND a.organization_type IN ('life_coach','consultant'))))
        OR (?=1 AND u.has_platform_support=1 AND UPPER(COALESCE(u.status,'')) IN ('ACTIVE','ACTIVE_EMPLOYEE','COMPLETED')))`,[agencyId,shared?1:0]);
  for(const member of members) await notify({type:'support_ticket_created',severity:'info',
    title,message:'A conversation is available in the shared support queue.',
    userId:member.id,agencyId,relatedEntityType:'support_ticket',relatedEntityId:ticketId,actorUserId,actorSource:'Referral support'});
}
