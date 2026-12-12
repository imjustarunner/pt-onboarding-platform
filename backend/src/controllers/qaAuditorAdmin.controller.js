import {
  listQaAuditorAccounts,
  verifyAgency450SyntheticHygiene,
  provisionQaAuditorAccount,
  updateQaAuditorAccount,
  revokeQaAuditorAccount,
  reactivateQaAuditorAccount
} from '../services/qaAuditorAdmin.service.js';
import { logAuditEvent } from '../services/auditEvent.service.js';
import { QA_AUDITOR_AGENCY_ID } from '../utils/qaAuditorPolicy.js';

export async function listAccounts(req, res, next) {
  try {
    res.set('Cache-Control', 'no-store');
    const accounts = await listQaAuditorAccounts();
    res.json({ accounts, restrictedAgencyId: QA_AUDITOR_AGENCY_ID });
  } catch (error) {
    next(error);
  }
}

export async function checkAgency450Hygiene(req, res, next) {
  try {
    res.set('Cache-Control', 'no-store');
    const report = await verifyAgency450SyntheticHygiene();
    res.json(report);
  } catch (error) {
    next(error);
  }
}

export async function createAccount(req, res, next) {
  try {
    const result = await provisionQaAuditorAccount({
      actorUserId: req.user?.id,
      email: req.body?.email,
      firstName: req.body?.firstName,
      lastName: req.body?.lastName,
      agencyId: req.body?.agencyId ?? QA_AUDITOR_AGENCY_ID,
      expiresAt: req.body?.expiresAt ?? null,
      expiresInDays: req.body?.expiresInDays,
      scopes: req.body?.scopes,
      notes: req.body?.notes
    });
    await logAuditEvent(req, {
      actionType: 'qa_auditor_provisioned',
      agencyId: QA_AUDITOR_AGENCY_ID,
      metadata: {
        qaAuditorAccountId: result.accountId,
        targetUserId: result.account?.userId,
        scopes: result.account?.scopes,
        expiresAt: result.account?.expiresAt
      }
    }).catch(() => {});
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function patchAccount(req, res, next) {
  try {
    const account = await updateQaAuditorAccount({
      actorUserId: req.user?.id,
      accountId: req.params.id,
      scopes: req.body?.scopes,
      expiresAt: req.body?.expiresAt,
      expiresInDays: req.body?.expiresInDays,
      notes: req.body?.notes
    });
    await logAuditEvent(req, {
      actionType: 'qa_auditor_updated',
      agencyId: QA_AUDITOR_AGENCY_ID,
      metadata: {
        qaAuditorAccountId: account?.id,
        targetUserId: account?.userId,
        scopes: account?.scopes,
        expiresAt: account?.expiresAt
      }
    }).catch(() => {});
    res.json({ account });
  } catch (error) {
    next(error);
  }
}

export async function revokeAccount(req, res, next) {
  try {
    const account = await revokeQaAuditorAccount({
      actorUserId: req.user?.id,
      accountId: req.params.id,
      reason: req.body?.reason ?? null
    });
    await logAuditEvent(req, {
      actionType: 'qa_auditor_revoked',
      agencyId: QA_AUDITOR_AGENCY_ID,
      metadata: {
        qaAuditorAccountId: account?.id,
        targetUserId: account?.userId,
        reason: req.body?.reason || null
      }
    }).catch(() => {});
    res.json({ account });
  } catch (error) {
    next(error);
  }
}

export async function reactivateAccount(req, res, next) {
  try {
    const account = await reactivateQaAuditorAccount({
      actorUserId: req.user?.id,
      accountId: req.params.id,
      expiresAt: req.body?.expiresAt ?? null,
      expiresInDays: req.body?.expiresInDays
    });
    await logAuditEvent(req, {
      actionType: 'qa_auditor_reactivated',
      agencyId: QA_AUDITOR_AGENCY_ID,
      metadata: {
        qaAuditorAccountId: account?.id,
        targetUserId: account?.userId,
        expiresAt: account?.expiresAt
      }
    }).catch(() => {});
    res.json({ account });
  } catch (error) {
    next(error);
  }
}
