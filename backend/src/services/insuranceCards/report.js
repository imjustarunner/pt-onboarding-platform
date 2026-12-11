import pool from '../../config/database.js';
import {
  decodeInsuranceProfile
} from '../../models/GuardianInsuranceProfile.model.js';
import {
  readClientInsurance
} from '../clientInsurance.service.js';
import {
  clientInsurancePayers
} from '../clientInsurancePayers.service.js';
import {
  cardReviewTeam
} from './scope.js';
import {
  cardCycle,
  cardUrlKey,
  CARD_SLOTS
} from './policy.js';
import {
  reconcileSubmission,
  repairPlan,
  submittedPolicyIsSaved
} from './reconciliation.js';

export async function cardReconciliation(agencyId, database = pool) {
  const db = await database.getConnection();
  const counts = Object.fromEntries(Object.keys(repairPlan).map(reason => [reason, 0]));
  let submissions = 0,
    cursor = 0;
  try {
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await db.query('START TRANSACTION READ ONLY');
    const payers = await clientInsurancePayers(agencyId, db);
    const team = await cardReviewTeam(agencyId, db);
    const [
      [installed]
    ] = await db.execute("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='insurance_card_review_receipts'");
    while (true) {
      const [profiles] = await db.execute('SELECT * FROM guardian_insurance_profiles WHERE agency_id=? AND id>? ORDER BY id LIMIT 100', [agencyId, cursor]);
      if (!profiles.length) break;
      for (const row of profiles) {
        cursor = row.id;
        const profile = decodeInsuranceProfile(row);
        if (!CARD_SLOTS.some(slot => profile[cardUrlKey(slot)])) continue;
        const key = [agencyId, row.id];
        const [
          [followup]
        ] = await db.execute('SELECT cycle_hash,state,rejected_slots_json FROM insurance_card_followups WHERE agency_id=? AND profile_id=?', key);
        const [actions] = await db.execute('SELECT cycle_hash,action FROM insurance_card_reviews WHERE agency_id=? AND profile_id=? ORDER BY id', key);
        const [
          [receipt]
        ] = Number(installed.n) ? await db.execute(`SELECT r.ticket_id,t.claimed_by_user_id FROM insurance_card_review_receipts r LEFT JOIN support_tickets t
          ON t.id=r.ticket_id AND t.agency_id=r.agency_id WHERE r.agency_id=? AND r.profile_id=? AND r.cycle_hash=?`, [...key, cardCycle(profile)]) : [
          []
        ];
        const [links] = await db.execute('SELECT DISTINCT c.id FROM clients c LEFT JOIN guardian_insurance_clients g ON g.client_id=c.id AND g.agency_id=c.agency_id AND g.profile_id=? WHERE c.agency_id=? AND (c.id=? OR g.profile_id IS NOT NULL)', [row.id, agencyId, row.client_id || 0]);
        const coverageMatches = [];
        for (const client of links) {
          const coverage = await readClientInsurance(client.id, agencyId, db);
          const slots = ['primary', 'secondary'].filter(slot => profile[slot]?.insurerName || profile[slot]?.memberId);
          coverageMatches.push(slots.length > 0 && slots.every(sourceSlot => submittedPolicyIsSaved(coverage, {
            ...profile,
            id: row.id
          }, sourceSlot, payers)));
        }
        const hasTeam = receipt ? team.some(member => Number(member.id) === Number(receipt.claimed_by_user_id)) : team.length > 0;
        for (const reason of reconcileSubmission({
            profile,
            followup,
            receipt,
            actions,
            coverageMatches,
            hasTeam
          })) counts[reason]++;
        submissions++;
      }
    }
    await db.commit();
    return {
      submissions,
      counts,
      repairPlan
    };
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }
}