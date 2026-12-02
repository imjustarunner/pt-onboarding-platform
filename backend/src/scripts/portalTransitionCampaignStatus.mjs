// Read-only operational preflight. Never creates accounts, tokens, queue rows or
// messages, and never prints names, email addresses, phone numbers or credentials.
import pool from '../config/database.js';
import {transitionCandidates} from '../services/portalTransitionCampaignStore.js';
import {transitionDeliveryPreflight} from '../services/portalTransitionCampaign.service.js';
import {transitionEnabled,transitionHash,transitionPractice,TRANSITION_TIME_ZONE} from '../services/portalTransitionCampaignPolicy.js';

try {
  const candidates=await transitionCandidates();
  const unique=new Map();
  for (const row of candidates) if (!unique.has(row.guardian_user_id)) unique.set(row.guardian_user_id,row);
  const readiness={};
  for (const recipient of unique.values()) {
    const key=transitionPractice(recipient.agency_slug).key;
    const counts=readiness[key] ||= {eligible:0,ready:0,held:{}};
    counts.eligible++;
    try {
      const result=await transitionDeliveryPreflight({...recipient,recipient_hash:transitionHash(recipient.email)});
      if (result.ready) counts.ready++;
      else counts.held[result.reason]=(counts.held[result.reason]||0)+1;
    } catch {counts.held.preflight_unavailable=(counts.held.preflight_unavailable||0)+1;}
  }
  const [queue]=await pool.execute(`SELECT agency_id,state,reason,COUNT(*) AS count FROM portal_transition_campaign_queue GROUP BY agency_id,state,reason`);
  const [windows]=await pool.execute(`SELECT window_key,attempts,started_at,completed_at FROM portal_transition_campaign_windows ORDER BY window_key DESC LIMIT 6`);
  console.log(JSON.stringify({readOnly:true,enabled:transitionEnabled(),schedule:{timeZone:TRANSITION_TIME_ZONE,
    localTimes:['09:00','15:00'],totalPerWindow:50},readiness,queue,windows},null,2));
} catch(error) {
  console.error(JSON.stringify({readOnly:true,ready:false,reason:error.code || 'preflight_failed'}));
  process.exitCode=1;
} finally {await pool.end();}
// Imported application services may retain background timers. This standalone
// read-only command has completed all work and must return a deterministic exit.
process.exit(process.exitCode || 0);
