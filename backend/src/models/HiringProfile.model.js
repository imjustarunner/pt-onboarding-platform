import pool from '../config/database.js';

function jsonOrNull(value) {
  return value ? JSON.stringify(value) : null;
}

class HiringProfile {
  static async upsert(input) {
    const {
      candidateUserId,
      stage = 'applied',
      appliedRole = null,
      source = null,
      jobDescriptionId = null,
      coverLetterText = null,
      referencesJson = null,
      referencesConsentJson = null,
      referencesConsentAt = null,
      jobAcknowledged = false,
      fluentLanguagesJson = null,
      credential = null,
      licenseNumber = null,
      bestTimeToContact = null,
      interviewAvailability = null,
      independentlyCredentialed = null,
      groupPracticeInsurances = null,
      willingToSupervise = null
    } = input;
    const fullParams = [
      candidateUserId,
      stage,
      appliedRole,
      source,
      jobDescriptionId,
      coverLetterText,
      jsonOrNull(referencesJson),
      jsonOrNull(referencesConsentJson),
      referencesConsentAt || null,
      jobAcknowledged ? 1 : 0,
      jsonOrNull(fluentLanguagesJson),
      credential ? String(credential).trim().slice(0, 255) : null,
      licenseNumber ? String(licenseNumber).trim().slice(0, 120) : null,
      bestTimeToContact ? String(bestTimeToContact).trim().slice(0, 255) : null,
      interviewAvailability ? String(interviewAvailability).trim().slice(0, 4000) : null,
      independentlyCredentialed === true || independentlyCredentialed === 1 || independentlyCredentialed === '1'
        ? 1
        : independentlyCredentialed === false || independentlyCredentialed === 0 || independentlyCredentialed === '0'
          ? 0
          : null,
      groupPracticeInsurances ? String(groupPracticeInsurances).trim().slice(0, 4000) : null,
      willingToSupervise === true || willingToSupervise === 1 || willingToSupervise === '1'
        ? 1
        : willingToSupervise === false || willingToSupervise === 0 || willingToSupervise === '0'
          ? 0
          : null
    ];

    const fields = [
      ['candidate_user_id', 'candidateUserId'], ['stage', 'stage'], ['applied_role', 'appliedRole'],
      ['source', 'source'], ['job_description_id', 'jobDescriptionId'], ['cover_letter_text', 'coverLetterText'],
      ['references_json', 'referencesJson'], ['references_consent_json', 'referencesConsentJson'],
      ['references_consent_at', 'referencesConsentAt'], ['job_acknowledged', 'jobAcknowledged'],
      ['fluent_languages_json', 'fluentLanguagesJson'], ['credential', 'credential'],
      ['license_number', 'licenseNumber'], ['best_time_to_contact', 'bestTimeToContact'],
      ['interview_availability', 'interviewAvailability'], ['independently_credentialed', 'independentlyCredentialed'],
      ['group_practice_insurances', 'groupPracticeInsurances'], ['willing_to_supervise', 'willingToSupervise']
    ];

    // INSERT defaults apply only to new profiles. On an existing profile, an
    // omitted/undefined field is never an instruction to erase application data.
    // Build the UPDATE from this patch, not from a read/copy/write snapshot, so
    // concurrent reference/consent updates survive an unrelated stage change.
    // Explicit null, false and [] remain supported for intentional edits.
    const supplied = key => Object.hasOwn(input, key) && input[key] !== undefined;
    const schemaSizes = [fields.length, 11, 9, 4];
    for (let attempt = 0; attempt < schemaSizes.length; attempt++) {
      const supported = attempt === 2
        ? fields.filter(([, key]) => !['referencesConsentJson', 'referencesConsentAt'].includes(key)).slice(0, 9)
        : fields.slice(0, schemaSizes[attempt]);
      const updates = supported.filter(([, key]) => key !== 'candidateUserId' && supplied(key))
        .map(([column]) => column === 'job_description_id'
          ? `${column} = COALESCE(VALUES(${column}), hiring_profiles.${column})`
          : `${column} = VALUES(${column})`);
      try {
        await pool.execute(
          `INSERT INTO hiring_profiles (${supported.map(([column]) => column).join(', ')})
           VALUES (${supported.map(() => '?').join(', ')})
           ON DUPLICATE KEY UPDATE ${updates.join(', ') || 'candidate_user_id = VALUES(candidate_user_id)'}`,
          supported.map(([column]) => fullParams[fields.findIndex(([name]) => name === column)])
        );
        break;
      } catch (error) {
        if (error?.code !== 'ER_BAD_FIELD_ERROR' || attempt === schemaSizes.length - 1) throw error;
      }
    }

    return this.findByCandidateUserId(candidateUserId);
  }

  static async findByCandidateUserId(candidateUserId) {
    const [rows] = await pool.execute(
      `SELECT *
       FROM hiring_profiles
       WHERE candidate_user_id = ?
       ORDER BY updated_at DESC, id DESC
       LIMIT 1`,
      [candidateUserId]
    );
    return rows[0] || null;
  }
}

export default HiringProfile;
