import { treatmentGoalIdentity } from '../../../../frontend/src/utils/treatmentGoalIdentity.js';
import { withRecordedObjectiveScale } from '../../services/treatmentPlanImport.service.js';
import { upsertClinicalDiagnosis } from '../../services/clinicalDiagnosisAttach.service.js';
import { persistTreatmentPlanSections } from '../../services/treatmentPlanSectionStorage.service.js';
import { splitTreatmentPlanSections } from '../../services/treatmentPlanSections.service.js';
import clinicalPool from '../../config/clinicalDatabase.js';
import { fingerprintPlanText } from './ClinicalTreatmentObjectiveRating.model.js';

function parseInterventionsField(raw) {
  if (!raw) return [];
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.map(value => String(value || '')
      .replace(/^[\s]*(?:estimated|projected)\s+completion\s*:.*$/i, '')
      .split(/\s*[;|·]\s*(?:estimated|projected)\s+completion\s*:/i)[0].trim()).filter(Boolean))];
  } catch {
    return [];
  }
}

async function persistObjectiveInterventions(conn, objectiveId, interventions) {
  const id = Number(objectiveId || 0);
  if (!id) return;
  try {
    await conn.execute(
      `UPDATE clinical_treatment_plan_objectives SET interventions_json = ? WHERE id = ?`,
      [JSON.stringify(parseInterventionsField(interventions)), id]
    );
  } catch (e) {
    if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
  }
}

async function resolvePlanDiagnoses(conn, { agencyId, clientId, clinicalSessionId, createdByUserId, diagnoses, stageDiagnoses }) {
  const [chartRows] = await conn.execute(
    `SELECT icd10_code, justification FROM clinical_diagnoses
     WHERE agency_id = ? AND client_id = ? AND is_active = 1 ORDER BY id DESC`,
    [agencyId, clientId]
  );
  const linked = [];
  for (const diagnosis of diagnoses) {
    const existing = chartRows.find(row => row.icd10_code === diagnosis.icd10Code);
    const justification = diagnosis.justification || existing?.justification || null;
    const diagnosisId = await upsertClinicalDiagnosis({
      agencyId,
      clientId,
      icd10Code: diagnosis.icd10Code,
      description: diagnosis.description,
      justification,
      createdByUserId,
      clinicalSessionId,
      setPrimary: diagnosis.isPrimary
    }, { transaction: conn, snapshotOnly: stageDiagnoses });
    linked.push({ stressorEventMonth: diagnosis.stressorEventMonth || null, diagnosisId, isPrimary: diagnosis.isPrimary, justification });
  }
  return linked;
}

class ClinicalTreatmentPlan {
  static async updateDraftObjectiveInterventions({ objectiveId, agencyId, clientId, actorUserId, interventions }) {
    const [result] = await clinicalPool.execute(`UPDATE clinical_treatment_plan_objectives o
      INNER JOIN clinical_treatment_plan_goals g ON g.id=o.goal_id
      INNER JOIN clinical_treatment_plans p ON p.id=g.treatment_plan_id
      SET o.interventions_json=? WHERE o.id=? AND p.agency_id=? AND p.client_id=?
      AND p.created_by_user_id=? AND p.status='draft'`,
    [JSON.stringify(parseInterventionsField(interventions)), objectiveId, agencyId, clientId, actorUserId]);
    return Number(result.affectedRows) > 0;
  }
  static async create({
    agencyId,
    clientId,
    clinicalSessionId = null,
    clinicalNoteId = null,
    title = 'Treatment Plan',
    status = 'draft',
    dischargePlan = null,
    presentingProblem = null,
    prescribedFrequency = null,
    sourceToolId = null,
    planAidId = null,
    createdByUserId,
    goals = [],
    primaryDiagnosisId = null,
    diagnosticJustification = null,
    diagnoses = [],
    stageDiagnoses = false,
    effectiveDate = null,
    supersedesImportedDraftId = null,
    supersedesChartDraftId = null
  }) {
    // New clinical content stays pending until the provider and supervisor review
    // this exact version. Existing historical active records are left intact.
    if (['active', 'final', 'finalized', 'approved', 'signed'].includes(String(status || '').toLowerCase())) status = 'draft';
    const conn = await clinicalPool.getConnection();
    try {
      await conn.beginTransaction();
      const sourceDraftId=supersedesChartDraftId || supersedesImportedDraftId;
      if (sourceDraftId) {
        const [[source]] = await conn.execute('SELECT status,source_tool_id FROM clinical_treatment_plans WHERE id = ? AND agency_id = ? AND client_id = ? FOR UPDATE', [sourceDraftId,agencyId,clientId]);
        if (!source || source.status !== 'draft' || (!supersedesChartDraftId && !(String(source.source_tool_id || '').startsWith('client_records_import:') || source.source_tool_id === 'client_creation_record_import'))) {
          throw Object.assign(new Error('This imported draft changed or was already finalized. Reload the treatment plans before continuing.'), {status:409});
        }
      }
      const linkedDiagnoses = diagnoses.length ? await resolvePlanDiagnoses(conn, {
        agencyId, clientId, clinicalSessionId, createdByUserId, diagnoses, stageDiagnoses
      }) : [];
      if (linkedDiagnoses.length) {
        primaryDiagnosisId = linkedDiagnoses[0].diagnosisId;
        diagnosticJustification = linkedDiagnoses[0].justification;
      }
      let planId;
      try {
        const [result] = await conn.execute(
          `INSERT INTO clinical_treatment_plans
           (agency_id, client_id, clinical_session_id, clinical_note_id, title, effective_date, status, discharge_plan,
            source_tool_id, created_by_user_id, primary_diagnosis_id, diagnostic_justification)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            agencyId,
            clientId,
            clinicalSessionId,
            clinicalNoteId,
            title,
            effectiveDate || null,
            status,
            dischargePlan,
            sourceToolId,
            createdByUserId,
            primaryDiagnosisId || null,
            diagnosticJustification || null
          ]
        );
        planId = result.insertId;
      } catch (e) {
        if (e.code !== 'ER_BAD_FIELD_ERROR') throw e;
        try {
          const [result] = await conn.execute(
            `INSERT INTO clinical_treatment_plans
             (agency_id, client_id, clinical_session_id, clinical_note_id, title, status, discharge_plan,
              source_tool_id, created_by_user_id, primary_diagnosis_id, diagnostic_justification)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              agencyId,
              clientId,
              clinicalSessionId,
              clinicalNoteId,
              title,
              status,
              dischargePlan,
              sourceToolId,
              createdByUserId,
              primaryDiagnosisId || null,
              diagnosticJustification || null
            ]
          );
          planId = result.insertId;
        } catch (e2) {
          if (e2.code !== 'ER_BAD_FIELD_ERROR') throw e2;
          const [result] = await conn.execute(
            `INSERT INTO clinical_treatment_plans
             (agency_id, client_id, clinical_session_id, clinical_note_id, title, status, discharge_plan, source_tool_id, created_by_user_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              agencyId,
              clientId,
              clinicalSessionId,
              clinicalNoteId,
              title,
              status,
              dischargePlan,
              sourceToolId,
              createdByUserId
            ]
          );
          planId = result.insertId;
        }
      }
      if (planAidId) await conn.execute('UPDATE clinical_treatment_plans SET plan_aid_id=? WHERE id=?', [planAidId, planId]);
      for (const [index, diagnosis] of linkedDiagnoses.entries()) {
        await conn.execute(
          `INSERT INTO clinical_treatment_plan_diagnoses
           (treatment_plan_id, diagnosis_id, sort_order, is_primary, justification, stressor_event_month)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [planId, diagnosis.diagnosisId, index + 1, diagnosis.isPrimary ? 1 : 0, diagnosis.justification, diagnosis.stressorEventMonth]
        );
      }
      const sections = splitTreatmentPlanSections({ dischargePlan, presentingProblem, prescribedFrequency });
      await persistTreatmentPlanSections(conn, { planId, agencyId, clientId, sections });
      for (const g of goals || []) {
        const goalText = g.goalText || '';
        const [gRes] = await conn.execute(
          `INSERT INTO clinical_treatment_plan_goals
           (treatment_plan_id, goal_index, goal_text, projected_completion, status)
           VALUES (?, ?, ?, ?, ?)`,
          [
            planId,
            g.goalIndex || 1,
            goalText,
            g.projectedCompletion || null,
            g.status || 'active'
          ]
        );
        const goalId = gRes.insertId;
        try {
          await conn.execute(
            `UPDATE clinical_treatment_plan_goals SET content_fingerprint = ? WHERE id = ?`,
            [fingerprintPlanText(goalText), goalId]
          );
        } catch {
          // lineage columns from clinical migration 005 may not exist yet
        }
        for (const o of g.objectives || []) {
          const objectiveText = o.objectiveText || '';
          let oRes;
          try {
            [oRes] = await conn.execute(
              `INSERT INTO clinical_treatment_plan_objectives
               (goal_id, objective_index, objective_text, scale_current, scale_target, scale_direction, measurement_method)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [
                goalId,
                o.objectiveIndex || 1,
                objectiveText,
                o.scaleCurrent ?? null,
                o.scaleTarget ?? null,
                o.scaleDirection === 'increase' || o.scaleDirection === 'decrease' ? o.scaleDirection : null,
                o.measurementMethod || null
              ]
            );
          } catch (objErr) {
            if (objErr.code !== 'ER_BAD_FIELD_ERROR') throw objErr;
            [oRes] = await conn.execute(
              `INSERT INTO clinical_treatment_plan_objectives
               (goal_id, objective_index, objective_text, scale_current, scale_target, measurement_method)
               VALUES (?, ?, ?, ?, ?, ?)`,
              [
                goalId,
                o.objectiveIndex || 1,
                objectiveText,
                o.scaleCurrent ?? null,
                o.scaleTarget ?? null,
                o.measurementMethod || null
              ]
            );
          }
          try {
            await conn.execute(
              `UPDATE clinical_treatment_plan_objectives
               SET content_fingerprint = ?, status = 'active'
               WHERE id = ?`,
              [fingerprintPlanText(objectiveText), oRes.insertId]
            );
          } catch {
            // lineage columns from clinical migration 005 may not exist yet
          }
          if (o.scaleCurrent != null) {
            try {
              await conn.execute(
                `UPDATE clinical_treatment_plan_objectives
                 SET scale_start = COALESCE(scale_start, ?)
                 WHERE id = ?`,
                [o.scaleCurrent, oRes.insertId]
              );
            } catch {
              // scale_start from clinical migration 010 may not exist yet
            }
          }
          await persistObjectiveInterventions(conn, oRes.insertId, o.interventions);
          if (o.projectedCompletion || o.kioskPrompt || o.kioskPromptOther) {
            await conn.execute(`UPDATE clinical_treatment_plan_objectives
              SET projected_completion=?,kiosk_prompt=?,kiosk_prompt_other=? WHERE id=?`,
            [o.projectedCompletion || null,o.kioskPrompt || null,o.kioskPromptOther || null,oRes.insertId]);
          }
        }
      }
      if (sourceDraftId) await conn.execute("UPDATE clinical_treatment_plans SET status = 'superseded', updated_at = NOW() WHERE id = ? AND agency_id = ? AND client_id = ? AND status = 'draft'", [sourceDraftId,agencyId,clientId]);
      if(['active','final','finalized'].includes(status))await conn.execute("UPDATE clinical_treatment_plans SET client_ack_status='awaiting_portal' WHERE id=?",[planId]);
      await conn.commit();
      return this.findById(planId);
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }

  static async findById(id, database = clinicalPool) {
    const [rows] = await database.execute(
      `SELECT * FROM clinical_treatment_plans WHERE id = ? LIMIT 1`,
      [id]
    );
    const plan = rows?.[0];
    if (!plan) return null;
    const [goals] = await database.execute(
      `SELECT * FROM clinical_treatment_plan_goals
       WHERE treatment_plan_id = ?
       ORDER BY goal_index ASC, id ASC`,
      [id]
    );
    const outGoals = [];
    for (const g of goals || []) {
      const [objs] = await database.execute(
        `SELECT * FROM clinical_treatment_plan_objectives
         WHERE goal_id = ?
         ORDER BY objective_index ASC, id ASC`,
        [g.id]
      );
      outGoals.push({
        ...g,
        objectives: (objs || []).map((o) => ({
          ...withRecordedObjectiveScale(o),
          interventions: parseInterventionsField(o.interventions_json)
        }))
      });
    }
    let planDiagnoses = [];
    try {
      const [dxRows] = await database.execute(
        `SELECT pd.id, pd.treatment_plan_id, pd.diagnosis_id, pd.sort_order, pd.is_primary, pd.justification, pd.stressor_event_month,
                d.icd10_code, d.description
         FROM clinical_treatment_plan_diagnoses pd
         INNER JOIN clinical_diagnoses d ON d.id = pd.diagnosis_id
         WHERE pd.treatment_plan_id = ?
         ORDER BY pd.sort_order ASC, pd.id ASC`,
        [id]
      );
      planDiagnoses = dxRows || [];
    } catch (e) {
      if (e.code !== 'ER_NO_SUCH_TABLE' && e.code !== 'ER_BAD_FIELD_ERROR') throw e;
    }
    return { ...plan, ...splitTreatmentPlanSections(plan), goals: outGoals, planDiagnoses };
  }

  static async setKioskShare(planId, enabled) {
    const id = Number(planId || 0);
    if (!id) return;
    try {
      await clinicalPool.execute(
        `UPDATE clinical_treatment_plans SET kiosk_share_enabled = ? WHERE id = ?`,
        [enabled ? 1 : 0, id]
      );
    } catch (e) {
      if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
    }
  }

  /**
   * Update or insert the "Prescribed Frequency of Treatment" block inside discharge_plan.
   */
  static async updatePrescribedFrequency({ planId, agencyId, clientId, prescribedFrequency } = {}) {
    const id = Number(planId || 0), aid = Number(agencyId || 0), cid = Number(clientId || 0);
    if (!id || !aid || !cid) return null;
    const conn = await clinicalPool.getConnection();
    try {
      await conn.beginTransaction();
      const [[locked]] = await conn.execute('SELECT id,status FROM clinical_treatment_plans WHERE id=? AND agency_id=? AND client_id=? FOR UPDATE', [id, aid, cid]);
      if (!locked) throw Object.assign(new Error('Treatment plan not found'), { status: 404 });
      if (locked.status !== 'draft') throw Object.assign(new Error('Create a treatment-plan revision before changing an approved plan frequency.'), { status: 409 });
      const plan = await this.findById(id, conn);
      const sections = splitTreatmentPlanSections(plan);
      await persistTreatmentPlanSections(conn, { planId: id, agencyId: aid, clientId: cid, sections: { ...sections, prescribedFrequency: String(prescribedFrequency || '').trim() } });
      await conn.commit();
      return this.findById(id);
    } catch (error) { await conn.rollback(); throw error; }
    finally { conn.release(); }
  }

  static async updateObjectiveKioskPrompts(objectiveId, { kioskPrompt, kioskPromptOther } = {}) {
    const id = Number(objectiveId || 0);
    if (!id) return;
    const sets = [];
    const params = [];
    if (kioskPrompt !== undefined) {
      sets.push('kiosk_prompt = ?', 'kiosk_prompt_verified_at = NULL', 'kiosk_prompt_verified_by = NULL');
      params.push(kioskPrompt ? String(kioskPrompt).slice(0, 500) : null);
    }
    if (kioskPromptOther !== undefined) {
      sets.push('kiosk_prompt_other = ?', 'kiosk_prompt_other_verified_at = NULL', 'kiosk_prompt_other_verified_by = NULL');
      params.push(kioskPromptOther ? String(kioskPromptOther).slice(0, 500) : null);
    }
    if (!sets.length) return;
    params.push(id);
    try {
      await clinicalPool.execute(
        `UPDATE clinical_treatment_plan_objectives SET ${sets.join(', ')} WHERE id = ?`,
        params
      );
    } catch (e) {
      if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
    }
  }

  static async listByClient({ agencyId, clientId }) {
    try {
      const [rows] = await clinicalPool.execute(
        `SELECT id, agency_id, client_id, created_by_user_id, clinical_session_id, clinical_note_id, title, effective_date,
                status, source_tool_id, primary_diagnosis_id, was_active, created_at, updated_at
         FROM clinical_treatment_plans
         WHERE agency_id = ? AND client_id = ?
         ORDER BY COALESCE(effective_date, DATE(created_at)) DESC, id DESC`,
        [agencyId, clientId]
      );
      return rows || [];
    } catch (e) {
      if (e.code !== 'ER_BAD_FIELD_ERROR') throw e;
      const [rows] = await clinicalPool.execute(
        `SELECT id, agency_id, client_id, created_by_user_id, clinical_session_id, clinical_note_id, title, status, source_tool_id, created_at, updated_at
         FROM clinical_treatment_plans
         WHERE agency_id = ? AND client_id = ?
         ORDER BY created_at DESC`,
        [agencyId, clientId]
      );
      return rows || [];
    }
  }

  /**
   * Client-setup only: remove intake-packet bootstrap drafts once the clinician
   * uploads/imports an authoritative plan (not on Cancel — cancel must leave setup intact).
   */
  static async voidPacketBootstrapDrafts({ agencyId, clientId, exceptPlanId = null } = {}) {
    const aid = Number(agencyId || 0);
    const cid = Number(clientId || 0);
    if (!aid || !cid) return 0;
    const exceptId = Number(exceptPlanId || 0) || null;
    try {
      const params = [aid, cid, 'intake_packet_bootstrap'];
      let sql = `UPDATE clinical_treatment_plans
                 SET status = 'discarded',
                     title = CASE
                       WHEN title LIKE '%Draft%' THEN 'Discarded treatment plan draft'
                       ELSE CONCAT(COALESCE(title, 'Treatment Plan'), ' (discarded)')
                     END,
                     updated_at = NOW()
                 WHERE agency_id = ?
                   AND client_id = ?
                   AND source_tool_id = ?
                   AND LOWER(COALESCE(status, '')) = 'draft'`;
      if (exceptId) {
        sql += ' AND id <> ?';
        params.push(exceptId);
      }
      const [result] = await clinicalPool.execute(sql, params);
      return Number(result?.affectedRows || 0);
    } catch (e) {
      if (e?.code === 'ER_BAD_FIELD_ERROR' || e?.code === 'ER_TRUNCATED_WRONG_VALUE_FOR_FIELD') {
        try {
          const params = [aid, cid, 'intake_packet_bootstrap'];
          let sql = `UPDATE clinical_treatment_plans
                     SET status = 'inactive'
                     WHERE agency_id = ?
                       AND client_id = ?
                       AND source_tool_id = ?
                       AND LOWER(COALESCE(status, '')) = 'draft'`;
          if (exceptId) {
            sql += ' AND id <> ?';
            params.push(exceptId);
          }
          const [result] = await clinicalPool.execute(sql, params);
          return Number(result?.affectedRows || 0);
        } catch {
          return 0;
        }
      }
      throw e;
    }
  }

  /**
   * Discard a chart treatment-plan draft (clinician cancelled / deleted draft).
   * Does not delete rows — marks discarded so Notes / setup stay consistent.
   */
  static async discardDraft({ planId, agencyId, clientId } = {}) {
    const pid = Number(planId || 0);
    const aid = Number(agencyId || 0);
    const cid = Number(clientId || 0);
    if (!pid || !aid || !cid) return null;
    const [rows] = await clinicalPool.execute(
      `SELECT id, status, title FROM clinical_treatment_plans
       WHERE id = ? AND agency_id = ? AND client_id = ?
       LIMIT 1`,
      [pid, aid, cid]
    );
    const plan = rows?.[0];
    if (!plan) return null;
    if (String(plan.status || '').toLowerCase() !== 'draft') {
      const err = new Error('Only draft treatment plans can be discarded');
      err.status = 400;
      throw err;
    }
    const nextTitle = /draft/i.test(String(plan.title || ''))
      ? 'Discarded treatment plan draft'
      : `${String(plan.title || 'Treatment Plan').trim()} (discarded)`;
    try {
      await clinicalPool.execute(
        `UPDATE clinical_treatment_plans
         SET status = 'discarded', title = ?, updated_at = NOW()
         WHERE id = ? AND agency_id = ? AND client_id = ?`,
        [nextTitle, pid, aid, cid]
      );
    } catch (e) {
      if (e?.code === 'ER_TRUNCATED_WRONG_VALUE_FOR_FIELD') {
        await clinicalPool.execute(
          `UPDATE clinical_treatment_plans
           SET status = 'inactive', title = ?, updated_at = NOW()
           WHERE id = ? AND agency_id = ? AND client_id = ?`,
          [nextTitle, pid, aid, cid]
        );
      } else {
        throw e;
      }
    }
    return this.findById(pid);
  }

  /**
   * Replace ordered diagnosis links for a plan. Keeps primary_diagnosis_id in sync.
   */
  static async replacePlanDiagnoses({
    planId,
    diagnoses = [],
    primaryDiagnosisId = null
  }) {
    const pid = Number(planId || 0);
    if (!pid) return [];
    const conn = await clinicalPool.getConnection();
    try {
      await conn.beginTransaction();
      const [[locked]] = await conn.execute('SELECT id,status FROM clinical_treatment_plans WHERE id=? FOR UPDATE', [pid]);
      if (!locked || locked.status !== 'draft') throw Object.assign(new Error('Create a pending treatment-plan revision before changing approved plan diagnoses.'), { status: 409 });
      try {
        await conn.execute(`DELETE FROM clinical_treatment_plan_diagnoses WHERE treatment_plan_id = ?`, [pid]);
        let primaryId = Number(primaryDiagnosisId || 0) || null;
        for (let i = 0; i < (diagnoses || []).length; i += 1) {
          const d = diagnoses[i];
          const diagnosisId = Number(d.diagnosisId || d.diagnosis_id || d.id || 0);
          if (!diagnosisId) continue;
          const isPrimary = d.isPrimary === true || d.is_primary === true || d.isPrimary === 1 || Number(d.is_primary) === 1
            || (!primaryId && i === 0);
          if (isPrimary) primaryId = diagnosisId;
          await conn.execute(
            `INSERT INTO clinical_treatment_plan_diagnoses
             (treatment_plan_id, diagnosis_id, sort_order, is_primary, justification, stressor_event_month)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              pid,
              diagnosisId,
              Number(d.sortOrder || d.sort_order || i + 1),
              isPrimary ? 1 : 0,
              d.justification ? String(d.justification) : null, d.stressorEventMonth || d.stressor_event_month || null
            ]
          );
        }
        if (primaryId) {
          try {
            await conn.execute(
              `UPDATE clinical_treatment_plans SET primary_diagnosis_id = ? WHERE id = ?`,
              [primaryId, pid]
            );
          } catch {
            // column may be missing pre-006
          }
        }
        await conn.commit();
      } catch (e) {
        await conn.rollback();
        if (e.code === 'ER_NO_SUCH_TABLE') return [];
        throw e;
      }
      return this.findById(pid);
    } finally {
      conn.release();
    }
  }
  /**
   * Identity-preserving draft amendment:
   * - scale_target / projected_completion / measurement_method only → update in place
   * - substantive objective_text change → supersede objective, insert new
   * - substantive goal_text change → supersede goal, insert new goal + require new objectives
   */
  static async amend({ planId, agencyId, clientId, goals = [] }) {
    let plan = await this.findById(planId);
    if (!plan) throw new Error('Treatment plan not found');
    if (Number(plan.agency_id) !== Number(agencyId) || Number(plan.client_id) !== Number(clientId)) {
      throw new Error('Treatment plan does not belong to this agency/client');
    }

    const conn = await clinicalPool.getConnection();
    try {
      await conn.beginTransaction();
      const [[locked]] = await conn.execute('SELECT id,status FROM clinical_treatment_plans WHERE id=? AND agency_id=? AND client_id=? FOR UPDATE', [planId, agencyId, clientId]);
      if (!locked || locked.status !== 'draft') throw Object.assign(new Error('Create a pending treatment-plan revision before changing an approved plan.'), { status: 409 });
      plan = await this.findById(planId, conn);
      const existingGoals = plan.goals || [];

      for (const incoming of goals || []) {
        const existingGoal = incoming.goalId
          ? existingGoals.find((g) => Number(g.id) === Number(incoming.goalId))
          : null;

        if (!existingGoal) {
          const goalText = incoming.goalText || '';
          const [gRes] = await conn.execute(
            `INSERT INTO clinical_treatment_plan_goals
             (treatment_plan_id, goal_index, goal_text, projected_completion, status, content_fingerprint)
             VALUES (?, ?, ?, ?, 'active', ?)`,
            [
              planId,
              incoming.goalIndex || existingGoals.length + 1,
              goalText,
              incoming.projectedCompletion || null,
              fingerprintPlanText(goalText)
            ]
          );
          const newGoalId = gRes.insertId;
          for (const o of incoming.objectives || []) {
            const objectiveText = o.objectiveText || '';
            const [oRes] = await conn.execute(
              `INSERT INTO clinical_treatment_plan_objectives
               (goal_id, objective_index, objective_text, scale_current, scale_target, measurement_method, content_fingerprint, status)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
              [
                newGoalId,
                o.objectiveIndex || 1,
                objectiveText,
                o.scaleCurrent ?? null,
                o.scaleTarget ?? null,
                o.measurementMethod || null,
                fingerprintPlanText(objectiveText)
              ]
            );
            await persistObjectiveInterventions(conn, oRes.insertId, o.interventions);
          }
          continue;
        }

        const newGoalFp = fingerprintPlanText(incoming.goalText || existingGoal.goal_text);
        const goalTextChanged = treatmentGoalIdentity(incoming.goalText || existingGoal.goal_text) !== treatmentGoalIdentity(existingGoal.goal_text);

        if (goalTextChanged) {
          const [gRes] = await conn.execute(
            `INSERT INTO clinical_treatment_plan_goals
             (treatment_plan_id, goal_index, goal_text, projected_completion, status, content_fingerprint)
             VALUES (?, ?, ?, ?, 'active', ?)`,
            [
              planId,
              incoming.goalIndex || existingGoal.goal_index,
              incoming.goalText || '',
              incoming.projectedCompletion ?? existingGoal.projected_completion,
              newGoalFp
            ]
          );
          const newGoalId = gRes.insertId;
          await conn.execute(
            `UPDATE clinical_treatment_plan_goals
             SET status = 'superseded', superseded_at = NOW(), replaced_by_id = ?
             WHERE id = ?`,
            [newGoalId, existingGoal.id]
          );
          await conn.execute(
            `UPDATE clinical_treatment_plan_objectives
             SET status = 'superseded', superseded_at = NOW()
             WHERE goal_id = ? AND superseded_at IS NULL`,
            [existingGoal.id]
          );
          const objs = incoming.objectives || [];
          if (!objs.length) {
            throw new Error('Changing a goal requires at least one new objective');
          }
          for (const o of objs) {
            const objectiveText = o.objectiveText || '';
            const [oRes] = await conn.execute(
              `INSERT INTO clinical_treatment_plan_objectives
               (goal_id, objective_index, objective_text, scale_current, scale_target, measurement_method, content_fingerprint, status)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
              [
                newGoalId,
                o.objectiveIndex || 1,
                objectiveText,
                o.scaleCurrent ?? null,
                o.scaleTarget ?? null,
                o.measurementMethod || null,
                fingerprintPlanText(objectiveText)
              ]
            );
            await persistObjectiveInterventions(conn, oRes.insertId, o.interventions);
          }
          continue;
        }

        if (incoming.goalText !== undefined) await conn.execute('UPDATE clinical_treatment_plan_goals SET goal_text=?,content_fingerprint=? WHERE id=?', [incoming.goalText,newGoalFp,existingGoal.id]);
        if (incoming.projectedCompletion !== undefined) {
          await conn.execute(
            `UPDATE clinical_treatment_plan_goals SET projected_completion = ? WHERE id = ?`,
            [incoming.projectedCompletion || null, existingGoal.id]
          );
        }

        const existingObjs = existingGoal.objectives || [];
        for (const o of incoming.objectives || []) {
          const existingObj = o.objectiveId
            ? existingObjs.find((x) => Number(x.id) === Number(o.objectiveId))
            : null;

          if (!existingObj) {
            const objectiveText = o.objectiveText || '';
            const [oRes] = await conn.execute(
              `INSERT INTO clinical_treatment_plan_objectives
               (goal_id, objective_index, objective_text, scale_current, scale_target, measurement_method, content_fingerprint, status)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
              [
                existingGoal.id,
                o.objectiveIndex || existingObjs.length + 1,
                objectiveText,
                o.scaleCurrent ?? null,
                o.scaleTarget ?? null,
                o.measurementMethod || null,
                fingerprintPlanText(objectiveText)
              ]
            );
            await persistObjectiveInterventions(conn, oRes.insertId, o.interventions);
            continue;
          }

          const newObjFp = fingerprintPlanText(o.objectiveText || existingObj.objective_text);
          const objTextChanged = treatmentGoalIdentity(o.objectiveText || existingObj.objective_text) !== treatmentGoalIdentity(existingObj.objective_text);

          if (objTextChanged) {
            const [oRes] = await conn.execute(
              `INSERT INTO clinical_treatment_plan_objectives
               (goal_id, objective_index, objective_text, scale_current, scale_target, measurement_method, content_fingerprint, status)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
              [
                existingGoal.id,
                o.objectiveIndex || existingObj.objective_index,
                o.objectiveText || '',
                o.scaleCurrent ?? existingObj.scale_current,
                o.scaleTarget ?? existingObj.scale_target,
                o.measurementMethod ?? existingObj.measurement_method,
                newObjFp
              ]
            );
            await conn.execute(
              `UPDATE clinical_treatment_plan_objectives
               SET status = 'superseded', superseded_at = NOW(), replaced_by_id = ?
               WHERE id = ?`,
              [oRes.insertId, existingObj.id]
            );
            await persistObjectiveInterventions(conn, oRes.insertId, o.interventions);
          } else {
            if (o.objectiveText !== undefined) await conn.execute('UPDATE clinical_treatment_plan_objectives SET objective_text=?,content_fingerprint=? WHERE id=?', [o.objectiveText,newObjFp,existingObj.id]);
            if (o.interventions) {
              await persistObjectiveInterventions(conn, existingObj.id, o.interventions);
            }
            if (o.scaleTarget !== undefined) {
              await conn.execute(
                `UPDATE clinical_treatment_plan_objectives SET scale_target = ? WHERE id = ?`,
                [o.scaleTarget, existingObj.id]
              );
            }
            if (o.scaleCurrent !== undefined) {
              await conn.execute(
                `UPDATE clinical_treatment_plan_objectives SET scale_current = ? WHERE id = ?`,
                [o.scaleCurrent, existingObj.id]
              );
            }
            if (o.measurementMethod !== undefined) {
              await conn.execute(
                `UPDATE clinical_treatment_plan_objectives SET measurement_method = ? WHERE id = ?`,
                [o.measurementMethod, existingObj.id]
              );
            }
          }
        }
      }

      await conn.commit();
      return this.findById(planId);
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }
}

export default ClinicalTreatmentPlan;
