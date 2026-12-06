import Client from '../models/Client.model.js';
import AgencyContact from '../models/AgencyContact.model.js';
import { assertClinicalSmsRecipient } from '../services/clinicalSmsAccess.service.js';
import pool from '../config/database.js';
import { resolveCommunicationResourcePrincipal } from '../services/communicationResourcePrincipal.service.js';
import { requireConversationAccess } from '../services/communicationAccess.service.js';

// This is an actor-only receipt lookup. Never return payloads, fingerprints, addresses or carrier IDs.
export async function readSubmissionStatus(req, res, next) {
  try {
    const key = req.body?.conversaIntentId;
    if (typeof key !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(key)) {
      return res.status(400).json({error:{message:'Invalid submission reference.'}});
    }
    res.set('Cache-Control','private, no-store');
    const [[intent]] = await pool.execute(`SELECT agency_id,operation,state,message_log_id,queue_id,conversation_id,message_id
      FROM conversa_send_intents WHERE actor_user_id=? AND request_key=?`, [req.user.id,'user:'+key.toLowerCase()]);
    if (!intent || (req.conversaMobileAgencyIds && (intent.operation !== 'clinical_sms' ||
        !req.conversaMobileAgencyIds.has(Number(intent.agency_id))))) return res.json({state:'unavailable'});
    let principal;
    try {
      // A mobile clinical receipt uses the current sender's role for this agency.
      // The route separately requires the currently allowed line and original operation.
      ({ principal } = await resolveCommunicationResourcePrincipal(req.user, intent.agency_id, {
        restrictBroadMailboxRole: req.user.demoMode === true
      }));
      if (intent.conversation_id) await requireConversationAccess(principal,intent.conversation_id);
    } catch (error) {
      if ([401,403,404].includes(error.status)) return res.json({state:'unavailable'});
      throw error;
    }
    if (req.conversaMobileLineIds && !intent.message_log_id) return res.json({state:'unavailable'});
    let row;
    if (intent.queue_id) {
      [[row]] = await pool.execute('SELECT status FROM hub_message_queue WHERE id=? AND user_id=? AND agency_id=?', [intent.queue_id,req.user.id,intent.agency_id]);
    } else if (intent.message_log_id) {
      [[row]] = await pool.execute("SELECT delivery_status AS status,number_id,client_id,agency_contact_id FROM message_logs WHERE id=? AND user_id=? AND agency_id=? AND direction='OUTBOUND'", [intent.message_log_id,req.user.id,intent.agency_id]);
      if (!row || (req.conversaMobileLineIds && !req.conversaMobileLineIds.has(Number(row.number_id)))) {
        return res.json({state:'unavailable'});
      }
      const [client, contact] = await Promise.all([
        row.client_id ? Client.findById(row.client_id, { includeSensitive:false }) : null,
        row.agency_contact_id ? AgencyContact.findById(row.agency_contact_id) : null
      ]);
      try {
        await assertClinicalSmsRecipient({user:principal, client, contact});
      } catch (error) {
        if ([401,403,404].includes(error.status)) return res.json({state:'unavailable'});
        throw error;
      }
    } else if (intent.message_id && intent.conversation_id) {
      [[row]] = await pool.execute(`SELECT m.send_status AS status FROM communication_messages m JOIN communication_conversations c ON c.id=m.conversation_id
        WHERE m.id=? AND c.id=? AND c.agency_id=? AND m.author_user_id=?`, [intent.message_id,intent.conversation_id,intent.agency_id,req.user.id]);
    }
    const knownStates = ['queued','queued_secure','sending','scheduled','sent','delivered','failed','rejected','cancelled','unknown','pending','received','accepted','submitted','undeliverable','expired'];
    const state = knownStates.includes(row?.status) ? row.status : null;
    return res.json({state:intent.state, historyState: state === 'queued_secure' ? 'queued' : state});
  } catch (error) { next(error); }
}
