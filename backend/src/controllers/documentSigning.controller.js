import {readStoredSignedArtifact,isSignedArtifactStateError} from '../services/storedSignedArtifact.service.js';
import { documentSignerAccess, requireAssignedDocumentSigner, requireCurrentSignatureRequest, requireValidPrimarySignature } from '../utils/documentSignerAccess.js';
import { requireEmployeeCompensationSignatureAccess } from '../services/employeeCompensationSigning.service.js';
import { isEmploymentContract, addContractSignatureFields, signContractField } from '../utils/contractSignatureFields.js';
import Task from '../models/Task.model.js';
import DocumentTemplate from '../models/DocumentTemplate.model.js';
import SignedDocument from '../models/SignedDocument.model.js';
import DocumentSignatureWorkflow from '../models/DocumentSignatureWorkflow.model.js';
import DocumentSigningService from '../services/documentSigning.service.js';
import pool from '../config/database.js';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { validationResult } from 'express-validator';
import { getClientIpAddress } from '../utils/ipAddress.util.js';
import { PDFDocument } from 'pdf-lib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SIGN_OP_TIMEOUT_MS = {
  pdfGenerate: 15000,
  pdfStore: 10000,
  workflowFinalize: 8000,
  taskComplete: 8000
};

async function withTimeout(promise, ms, label) {
  let timeoutId = null;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
          const err = new Error(`${label} timed out after ${ms}ms`);
          err.statusCode = 504;
          reject(err);
        }, ms);
      })
    ]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

const isFieldVisible = (def, values = {}) => {
  const showIf = def?.showIf;
  if (!showIf || !showIf.fieldId) return true;
  const actual = values[showIf.fieldId];
  const expected = showIf.equals;
  if (Array.isArray(expected)) {
    return expected.map(String).includes(String(actual));
  }
  if (expected === '' || expected === null || expected === undefined) {
    return Boolean(actual);
  }
  return String(actual ?? '') === String(expected ?? '');
};

function isWaiverStyleTask(task, signedDoc) {
  const taskTitle = String(task?.title || '').toLowerCase();
  const metadata = signedDoc?.audit_trail && typeof signedDoc.audit_trail === 'object'
    ? signedDoc.audit_trail
    : {};
  const waiverKey = String(metadata?.waiverKey || metadata?.waiver_key || '').toLowerCase();
  return taskTitle.includes('waiver') || waiverKey.includes('waiver');
}

function buildWaiverFallbackHtml({ documentName, user, signedAtIso, sourceHtml = '' }) {
  const safeName = String(documentName || 'Signed Document').replace(/[<>]/g, '');
  const signer = String(`${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.email || 'Signer').replace(/[<>]/g, '');
  const signedAt = String(signedAtIso || new Date().toISOString()).replace(/[<>]/g, '');
  const source = String(sourceHtml || '').trim();
  if (source) {
    return `
      <h1>${safeName}</h1>
      <p>Signer: ${signer} (${String(user?.email || '').replace(/[<>]/g, '')})</p>
      <p>Signed at: ${signedAt}</p>
      <hr />
      ${source}
    `;
  }
  return `
    <h1>${safeName}</h1>
    <p>This waiver was electronically signed and finalized.</p>
    <p>Signer: ${signer}</p>
    <p>Email: ${String(user?.email || '').replace(/[<>]/g, '')}</p>
    <p>Signed at: ${signedAt}</p>
  `;
}

async function generateWaiverPdfInBackground({
  signedDocId,
  userId,
  signatureData,
  workflow,
  signerInfo,
  documentName,
  referenceNumber,
  auditTrail,
  sourceHtml = ''
}) {
  try {
    const latest = await SignedDocument.findById(signedDocId);
    const existingPath = String(latest?.signed_pdf_path || '').trim();
    if (existingPath) return;

    const fallbackHtml = buildWaiverFallbackHtml({
      documentName,
      user: signerInfo,
      signedAtIso: new Date().toISOString(),
      sourceHtml
    });
    const pdfBytes = await DocumentSigningService.generateFinalizedPDF(
      null,
      'html',
      fallbackHtml,
      signatureData,
      workflow,
      signerInfo,
      auditTrail,
      null,
      {
        referenceNumber,
        documentName,
        signatureOnAuditPage: true,
        fieldDefinitions: [],
        fieldValues: {},
        branding: null
      }
    );
    const pdfHash = DocumentSigningService.calculatePDFHash(pdfBytes);
    const StorageService = (await import('../services/storage.service.js')).default;
    const filename = `signed-${signedDocId}-${Date.now()}.pdf`;
    const storageResult = await StorageService.saveSignedDocument(
      userId,
      signedDocId,
      pdfBytes,
      filename
    );
    await pool.execute(
      'UPDATE signed_documents SET signed_pdf_path = ?, pdf_hash = ?, audit_trail = ? WHERE id = ?',
      [storageResult.relativePath, pdfHash, JSON.stringify(auditTrail), signedDocId]
    );
  } catch (err) {
    console.warn('generateWaiverPdfInBackground failed:', err?.message || err);
  }
}

async function materializeWaiverPdfFromStoredSignature({ task, signedDoc }) {
  const auditTrail = signedDoc?.audit_trail && typeof signedDoc.audit_trail === 'object'
    ? signedDoc.audit_trail
    : {};
  const signatureData = String(auditTrail?.signatureData || '').trim();
  if (!signatureData) return null;

  const User = (await import('../models/User.model.js')).default;
  const user = await User.findById(Number(signedDoc.user_id || 0));
  if (!user) return null;

  const UserDocument = (await import('../models/UserDocument.model.js')).default;
  const UserSpecificDocument = (await import('../models/UserSpecificDocument.model.js')).default;
  const userDocument = await UserDocument.findByTask(task.id);
  const userSpecificDocument = await UserSpecificDocument.findByTask(task.id);
  const template =
    userDocument
      ? await DocumentTemplate.findById(userDocument.document_template_id)
      : await DocumentTemplate.findById(signedDoc.document_template_id || task.reference_id);

  const sourceHtml =
    userDocument?.personalized_content ||
    userSpecificDocument?.html_content ||
    template?.html_content ||
    '';

  const documentName = template?.name || userSpecificDocument?.name || task?.title || 'Document';
  const signerInfo = {
    firstName: user.first_name,
    lastName: user.last_name,
    email: user.email,
    userId: user.id
  };
  const workflow =
    await DocumentSignatureWorkflow.findBySignedDocument(signedDoc.id) ||
    { finalized_at: auditTrail?.signedAt || new Date().toISOString() };
  const referenceNumber = String(auditTrail?.documentReference || `DOC-${signedDoc.id}-${Date.now().toString(36).toUpperCase()}`);
  const mergedAuditTrail = {
    ...auditTrail,
    documentReference: referenceNumber,
    documentName
  };
  const fallbackHtml = buildWaiverFallbackHtml({
    documentName,
    user: signerInfo,
    signedAtIso: String(auditTrail?.signedAt || new Date().toISOString()),
    sourceHtml
  });
  const pdfBytes = await withTimeout(
    DocumentSigningService.generateFinalizedPDF(
      null,
      'html',
      fallbackHtml,
      signatureData,
      workflow,
      signerInfo,
      mergedAuditTrail,
      null,
      {
        referenceNumber,
        documentName,
        signatureOnAuditPage: true,
        fieldDefinitions: [],
        fieldValues: auditTrail?.fieldValues && typeof auditTrail.fieldValues === 'object' ? auditTrail.fieldValues : {},
        branding: null
      }
    ),
    SIGN_OP_TIMEOUT_MS.pdfGenerate,
    'waiver materialize pdf'
  );
  const pdfHash = DocumentSigningService.calculatePDFHash(pdfBytes);
  const StorageService = (await import('../services/storage.service.js')).default;
  const filename = `signed-${signedDoc.id}-${Date.now()}.pdf`;
  const storageResult = await withTimeout(
    StorageService.saveSignedDocument(
      Number(signedDoc.user_id),
      Number(signedDoc.id),
      pdfBytes,
      filename
    ),
    SIGN_OP_TIMEOUT_MS.pdfStore,
    'waiver materialize storage'
  );
  await pool.execute(
    'UPDATE signed_documents SET signed_pdf_path = ?, pdf_hash = ?, audit_trail = ? WHERE id = ?',
    [storageResult.relativePath, pdfHash, JSON.stringify(mergedAuditTrail), signedDoc.id]
  );
  return SignedDocument.findById(signedDoc.id);
}

export const getDocumentTask = async (req, res, next) => {
  try {
    const { taskId } = req.params;
    const userId = req.user.id;

    console.log(`getDocumentTask: Fetching task ${taskId} for user ${userId}`);

    const task = await Task.findById(taskId);
    if (!task || task.task_type !== 'document') {
      console.error(`getDocumentTask: Task ${taskId} not found or not a document task`);
      return res.status(404).json({ error: { message: 'Document task not found' } });
    }

    console.log(`getDocumentTask: Task found, reference_id: ${task.reference_id}`);

    // Verify user has access - check direct assignment first (simpler and faster)
    let userHasAccess = false;
    
    // First, check direct assignment (most common case)
    if (task.assigned_to_user_id === userId) {
      console.log('getDocumentTask: User has direct access via assigned_to_user_id');
      userHasAccess = true;
    } else {
      // Check agency assignment
      if (task.assigned_to_agency_id) {
        try {
          const User = (await import('../models/User.model.js')).default;
          const userAgencies = await User.getAgencies(userId);
          userHasAccess = userAgencies.some(agency => agency.id === task.assigned_to_agency_id);
          if (userHasAccess) {
            console.log('getDocumentTask: User has access via agency assignment');
          }
        } catch (agencyError) {
          console.error('getDocumentTask: Error checking agency access:', agencyError);
          // Try the complex query as last resort
          try {
            const userTasks = await Task.findByUser(userId);
            userHasAccess = userTasks.some(t => t.id === parseInt(taskId));
            if (userHasAccess) {
              console.log('getDocumentTask: User has access via Task.findByUser');
            }
          } catch (queryError) {
            console.error('getDocumentTask: Error in Task.findByUser:', queryError);
            console.error('getDocumentTask: Query error details:', {
              message: queryError.message,
              code: queryError.code,
              sqlMessage: queryError.sqlMessage
            });
          }
        }
      } else {
        // No agency assignment, try the complex query
        try {
          const userTasks = await Task.findByUser(userId);
          userHasAccess = userTasks.some(t => t.id === parseInt(taskId));
          if (userHasAccess) {
            console.log('getDocumentTask: User has access via Task.findByUser');
          }
        } catch (queryError) {
          console.error('getDocumentTask: Error in Task.findByUser:', queryError);
          console.error('getDocumentTask: Query error details:', {
            message: queryError.message,
            code: queryError.code,
            sqlMessage: queryError.sqlMessage
          });
        }
      }
    }
    
    if (!userHasAccess) {
      console.error(`getDocumentTask: User ${userId} does not have access to task ${taskId}`);
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    // Check document action type - if review, don't allow signature workflow
    if (task.document_action_type === 'review') {
      console.log(`getDocumentTask: Task ${taskId} is a review document, not signature`);
      return res.status(400).json({ 
        error: { message: 'This document requires review/acknowledgment, not signature. Use the review workflow.' } 
      });
    }

    console.log(`getDocumentTask: Fetching template ${task.reference_id}`);
    const template = await DocumentTemplate.findById(task.reference_id);
    if (!template) {
      console.error(`getDocumentTask: Template ${task.reference_id} not found`);
      return res.status(404).json({ error: { message: 'Template not found' } });
    }

    console.log(`getDocumentTask: Template found, checking for user document or user-specific document...`);
    
    // Try to get user document (personalized copy) or user-specific document
    const UserDocument = (await import('../models/UserDocument.model.js')).default;
    const UserSpecificDocument = (await import('../models/UserSpecificDocument.model.js')).default;
    
    let userDocument = null;
    let userSpecificDocument = null;
    
    try {
      userDocument = await UserDocument.findByTask(taskId);
      if (!userDocument) {
        userSpecificDocument = await UserSpecificDocument.findByTask(taskId);
      }
    } catch (err) {
      console.warn('Error fetching user document or user-specific document:', err);
    }
    
    // Check if already signed
    let existingSigned = null;
    let workflow = null;
    
    try {
      existingSigned = await SignedDocument.findByTask(taskId);
      console.log(`getDocumentTask: Existing signed document: ${existingSigned ? existingSigned.id : 'none'}`);

      if (existingSigned) {
        try {
          console.log(`getDocumentTask: Fetching workflow for signed document ${existingSigned.id}`);
          workflow = await DocumentSignatureWorkflow.findBySignedDocument(existingSigned.id);
          console.log(`getDocumentTask: Workflow found: ${workflow ? workflow.id : 'none'}`);
        } catch (workflowError) {
          console.error(`getDocumentTask: Error fetching workflow:`, workflowError);
          console.error(`getDocumentTask: Workflow error details:`, {
            message: workflowError.message,
            code: workflowError.code,
            sqlMessage: workflowError.sqlMessage
          });
          // Don't fail if workflow doesn't exist, just set to null
          workflow = null;
        }
      }
    } catch (signedDocError) {
      console.error(`getDocumentTask: Error fetching signed document:`, signedDocError);
      console.error(`getDocumentTask: Signed document error details:`, {
        message: signedDocError.message,
        code: signedDocError.code,
        sqlMessage: signedDocError.sqlMessage
      });
      // Continue without signed document - user might be starting fresh
      existingSigned = null;
    }

    const signingAccess = documentSignerAccess(task, existingSigned, req.user);
    if (task.assigned_to_user_id) {
      const User = (await import('../models/User.model.js')).default;
      const assigned = await User.findById(task.assigned_to_user_id);
      signingAccess.assignedSignerName = [assigned?.first_name, assigned?.last_name].filter(Boolean).join(' ') || signingAccess.assignedSignerName;
    }
    res.json({
      task,
      template,
      userDocument, // Personalized copy if exists
      userSpecificDocument, // User-specific document if exists
      signedDocument: existingSigned,
      signingAccess,
      workflow
    });
  } catch (error) {
    console.error('getDocumentTask: Error:', error);
    console.error('getDocumentTask: Error stack:', error.stack);
    console.error('getDocumentTask: Error details:', {
      message: error.message,
      code: error.code,
      sqlMessage: error.sqlMessage,
      sqlState: error.sqlState,
      errno: error.errno
    });
    
    // Always return detailed error info
    return res.status(500).json({
      error: {
        message: error.message || 'Internal server error',
        code: error.code,
        sqlMessage: error.sqlMessage,
        sqlState: error.sqlState,
        errno: error.errno,
        ...(process.env.NODE_ENV === 'development' && { 
          stack: error.stack
        })
      }
    });
  }
};

export const giveConsent = async (req, res, next) => {
  try {
    const { taskId } = req.params;
    const userId = req.user.id;
    const ipAddress = getClientIpAddress(req);
    const userAgent = req.get('user-agent');

    console.log(`giveConsent: Processing consent for task ${taskId}, user ${userId}`);

    const task = await Task.findById(taskId);
    if (!task || task.task_type !== 'document') {
      console.error(`giveConsent: Task ${taskId} not found or not a document task`);
      return res.status(404).json({ error: { message: 'Document task not found' } });
    }

    console.log(`giveConsent: Task found, reference_id: ${task.reference_id}`);

    requireAssignedDocumentSigner(task, req.user);
    await requireEmployeeCompensationSignatureAccess(task, req.user);

    // Check if already signed and finalized (has a PDF path)
    const existingSigned = await SignedDocument.findByTask(taskId);
    if (existingSigned) {
      requireAssignedDocumentSigner(task, req.user, existingSigned);
      // Only block if document is actually finalized (has a signed PDF)
      if (existingSigned.signed_pdf_path && existingSigned.signed_pdf_path.trim() !== '') {
        console.log(`giveConsent: Document already signed and finalized for task ${taskId}`);
        return res.status(400).json({ error: { message: 'Document already signed' } });
      } else {
        // Document record exists but not finalized - delete it and start fresh
        console.log(`giveConsent: Found incomplete signed document (ID: ${existingSigned.id}), deleting to start fresh`);
        try {
          // Delete workflow record first (foreign key constraint)
          await pool.execute('DELETE FROM document_signature_workflow WHERE signed_document_id = ?', [existingSigned.id]);
          console.log(`giveConsent: Deleted workflow for incomplete signed document ${existingSigned.id}`);
          // Then delete the signed document
          await pool.execute('DELETE FROM signed_documents WHERE id = ?', [existingSigned.id]);
          console.log(`giveConsent: Deleted incomplete signed document ${existingSigned.id}`);
        } catch (deleteError) {
          console.error(`giveConsent: Error deleting incomplete signed document:`, deleteError);
          console.error(`giveConsent: Delete error details:`, {
            message: deleteError.message,
            code: deleteError.code,
            sqlMessage: deleteError.sqlMessage
          });
          // Continue anyway - we'll try to create a new one
        }
      }
    }

    // Check for user document or user-specific document
    const UserDocument = (await import('../models/UserDocument.model.js')).default;
    const UserSpecificDocument = (await import('../models/UserSpecificDocument.model.js')).default;
    
    let userDocument = null;
    let userSpecificDocument = null;
    let template = null;
    let documentTemplateId = null;
    let templateVersion = 1;
    let userDocumentId = null;
    
    // Try to get user document first (personalized copy)
    try {
      userDocument = await UserDocument.findByTask(taskId);
      if (userDocument) {
        console.log(`giveConsent: Found user document ${userDocument.id}`);
        template = await DocumentTemplate.findById(userDocument.document_template_id);
        if (template) {
          documentTemplateId = template.id;
          templateVersion = template.version || 1;
          userDocumentId = userDocument.id;
        }
      } else {
        // Check for user-specific document
        userSpecificDocument = await UserSpecificDocument.findByTask(taskId);
        if (userSpecificDocument) {
          console.log(`giveConsent: Found user-specific document ${userSpecificDocument.id}`);
          // Generated contracts are not document_templates rows — leave template id null.
          documentTemplateId = null;
          templateVersion = 1;
          userDocumentId = null;
        } else {
          // Fallback to template (for backward compatibility)
          console.log(`giveConsent: No user document found, using template ${task.reference_id}`);
          template = await DocumentTemplate.findById(task.reference_id);
          if (!template) {
            console.error(`giveConsent: Template ${task.reference_id} not found`);
            return res.status(404).json({ 
              error: { 
                message: 'Document template not found',
                templateId: task.reference_id 
              } 
            });
          }
          documentTemplateId = template.id;
          templateVersion = template.version || 1;
        }
      }
    } catch (err) {
      console.error('giveConsent: Error fetching user document or template:', err);
      // Fallback to template
      template = await DocumentTemplate.findById(task.reference_id);
      if (!template) {
        return res.status(404).json({ 
          error: { 
            message: 'Document template not found',
            templateId: task.reference_id 
          } 
        });
      }
      documentTemplateId = template.id;
      templateVersion = template.version || 1;
    }

    // Validate template version
    if (templateVersion === null || templateVersion === undefined) {
      console.warn(`giveConsent: Template version is null, defaulting to 1`);
      templateVersion = 1;
    }

    console.log(`giveConsent: Creating signed document with template ID ${documentTemplateId}, version: ${templateVersion}...`);
    console.log(`giveConsent: Data being inserted:`, {
      documentTemplateId,
      templateVersion,
      userId,
      taskId,
      userDocumentId,
      signedPdfPath: null,
      pdfHash: null
    });
    
    let signedDoc;
    try {
      // Ensure taskId is an integer
      const taskIdInt = parseInt(taskId);
      if (isNaN(taskIdInt)) {
        throw new Error(`Invalid taskId: ${taskId}`);
      }

      signedDoc = await SignedDocument.create({
        documentTemplateId,
        templateVersion,
        userId,
        taskId: taskIdInt,
        userDocumentId: userDocumentId || null,
        userSpecificDocumentId: userSpecificDocument?.id || null,
        signedPdfPath: null, // NULL during consent phase, will be set on finalization
        pdfHash: null,        // NULL during consent phase, will be set on finalization
        ipAddress: ipAddress || 'unknown',
        userAgent: userAgent || 'unknown',
        auditTrail: {}
      });
      
      if (!signedDoc || !signedDoc.id) {
        throw new Error('Failed to create signed document: No ID returned');
      }
      
      console.log(`giveConsent: Signed document created with ID ${signedDoc.id}`);
    } catch (createError) {
      console.error('giveConsent: Error creating signed document:', createError);
      console.error('giveConsent: Create error details:', {
        message: createError.message,
        code: createError.code,
        sqlMessage: createError.sqlMessage,
        sqlState: createError.sqlState,
        errno: createError.errno,
        sql: createError.sql
      });
      throw createError; // Re-throw to be caught by outer catch
    }

    // Create workflow record
    let workflow;
    try {
      console.log(`giveConsent: Creating workflow for signed document ${signedDoc.id}`);
      workflow = await DocumentSignatureWorkflow.create(signedDoc.id);
      console.log(`giveConsent: Workflow created with ID ${workflow.id}`);
    } catch (workflowError) {
      console.error('giveConsent: Error creating workflow:', workflowError);
      console.error('giveConsent: Workflow error details:', {
        message: workflowError.message,
        code: workflowError.code,
        sqlMessage: workflowError.sqlMessage,
        sqlState: workflowError.sqlState,
        signedDocumentId: signedDoc.id
      });
      // Clean up the signed document if workflow creation fails
      try {
        await pool.execute('DELETE FROM signed_documents WHERE id = ?', [signedDoc.id]);
        console.log(`giveConsent: Cleaned up signed document ${signedDoc.id} after workflow creation failure`);
      } catch (cleanupError) {
        console.error('giveConsent: Error cleaning up signed document:', cleanupError);
      }
      throw workflowError;
    }

    try {
      console.log(`giveConsent: Recording consent for signed document ${signedDoc.id}...`);
      await DocumentSignatureWorkflow.recordConsent(signedDoc.id, ipAddress, userAgent);
      console.log(`giveConsent: Consent recorded successfully`);
    } catch (consentError) {
      console.error('giveConsent: Error recording consent:', consentError);
      console.error('giveConsent: Consent error details:', {
        message: consentError.message,
        code: consentError.code,
        sqlMessage: consentError.sqlMessage
      });
      // Don't fail - workflow is created, consent can be retried
    }

    const finalWorkflow = await DocumentSignatureWorkflow.findBySignedDocument(signedDoc.id);
    res.json({ success: true, workflow: finalWorkflow });
  } catch (error) {
    console.error('giveConsent: Error:', error);
    console.error('giveConsent: Error stack:', error.stack);
    console.error('giveConsent: Error details:', {
      message: error.message,
      code: error.code,
      sqlMessage: error.sqlMessage,
      sqlState: error.sqlState,
      errno: error.errno,
      sql: error.sql
    });
    
    // Always return detailed error info for debugging
    return res.status(Number(error?.status || error?.statusCode) || 500).json({
      error: {
        message: error.message || 'Internal server error',
        code: error.code,
        sqlMessage: error.sqlMessage,
        sqlState: error.sqlState,
        errno: error.errno,
        ...(process.env.NODE_ENV === 'development' && { 
          stack: error.stack,
          sql: error.sql
        })
      }
    });
  }
};

export const recordIntent = async (req, res, next) => {
  try {
    const { taskId } = req.params;
    const userId = req.user.id;
    const ipAddress = getClientIpAddress(req);
    const userAgent = req.get('user-agent');

    const task = await Task.findById(taskId);
    if (!task || task.task_type !== 'document') {
      return res.status(404).json({ error: { message: 'Document task not found' } });
    }

    requireAssignedDocumentSigner(task, req.user);
    await requireEmployeeCompensationSignatureAccess(task, req.user);
    const signedDoc = await SignedDocument.findByTask(taskId);
    if (!signedDoc) {
      return res.status(400).json({ error: { message: 'Consent must be given first' } });
    }

    requireAssignedDocumentSigner(task, req.user, signedDoc);

    await DocumentSignatureWorkflow.recordIntent(signedDoc.id, ipAddress, userAgent);

    res.json({ success: true, workflow: await DocumentSignatureWorkflow.findBySignedDocument(signedDoc.id) });
  } catch (error) {
    next(error);
  }
};

export const signDocument = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', errors: errors.array() } });
    }

    const { taskId } = req.params;
    const { signatureData, fieldValues } = req.body;
    const userId = req.user.id;
    const ipAddress = req.ip || req.connection.remoteAddress;
    const userAgent = req.get('user-agent');

    console.log(`signDocument: Processing signature for task ${taskId}, user ${userId}`);

    if (!signatureData) {
      return res.status(400).json({ error: { message: 'Signature data is required' } });
    }

    const task = await Task.findById(taskId);
    if (!task || task.task_type !== 'document') {
      console.error(`signDocument: Task ${taskId} not found or not a document task`);
      return res.status(404).json({ error: { message: 'Document task not found' } });
    }

    requireAssignedDocumentSigner(task, req.user);
    await requireEmployeeCompensationSignatureAccess(task, req.user);
    const signedDoc = await SignedDocument.findByTask(taskId);
    if (!signedDoc) {
      console.error(`signDocument: Signed document not found for task ${taskId}`);
      return res.status(400).json({ error: { message: 'Consent and intent must be recorded first' } });
    }
    requireAssignedDocumentSigner(task, req.user, signedDoc);
    const existingSignedPath = String(signedDoc.signed_pdf_path || '').trim();
    if (existingSignedPath) {
      console.log(`signDocument: Task ${taskId} already finalized with signed PDF, returning existing result`);
      try {
        if (String(task.status || '').toLowerCase() !== 'completed') {
          await withTimeout(
            Task.markComplete(taskId, userId),
            SIGN_OP_TIMEOUT_MS.taskComplete,
            'task completion'
          );
        }
      } catch (e) {
        console.warn('signDocument: best-effort task completion failed on idempotent return:', e?.message || e);
      }
      return res.json({
        success: true,
        signedDocument: signedDoc,
        downloadUrl: `/api/document-signing/${taskId}/download`,
        alreadyFinalized: true
      });
    }

    const workflow = await DocumentSignatureWorkflow.findBySignedDocument(signedDoc.id);
    if (!workflow) {
      console.error(`signDocument: Workflow not found for signed document ${signedDoc.id}`);
      return res.status(400).json({ error: { message: 'Workflow not found. Please start over.' } });
    }

    if (!workflow.consent_given_at || !workflow.intent_to_sign_at) {
      console.error(`signDocument: Missing consent or intent. Consent: ${workflow.consent_given_at}, Intent: ${workflow.intent_to_sign_at}`);
      return res.status(400).json({ error: { message: 'Consent and intent must be recorded first' } });
    }

    console.log(`signDocument: Recording identity verification...`);
    // Record identity verification (authenticated user = identity binding)
    await DocumentSignatureWorkflow.recordIdentityVerification(signedDoc.id);

    console.log(`signDocument: Fetching user document or template...`);
    
    // Try to get user document first (personalized copy)
    const UserDocument = (await import('../models/UserDocument.model.js')).default;
    const userDocument = await UserDocument.findByTask(taskId);
    
    let template = null;
    let userSpecificDocument = null;
    let templatePath = null;
    let htmlContent = null;
    let templateType = null;
    let signatureCoords = null;

    if (userDocument) {
      // Use personalized user document
      console.log(`signDocument: Using personalized user document ${userDocument.id}`);
      template = await DocumentTemplate.findById(userDocument.document_template_id);
      if (!template) {
        return res.status(404).json({ error: { message: 'Document template not found' } });
      }
      
      templateType = template.template_type;
      if (templateType === 'html') {
        htmlContent = userDocument.personalized_content || template.html_content;
      } else if (templateType === 'pdf') {
        templatePath = userDocument.personalized_file_path || template.file_path || null;
      }
    } else {
      // Check for user-specific document
      const UserSpecificDocument = (await import('../models/UserSpecificDocument.model.js')).default;
      userSpecificDocument = await UserSpecificDocument.findByTask(taskId);
      
      if (userSpecificDocument) {
        console.log(`signDocument: Using user-specific document ${userSpecificDocument.id}`);
        templateType = userSpecificDocument.template_type;
        if (templateType === 'html') {
          htmlContent = userSpecificDocument.html_content;
        } else if (templateType === 'pdf') {
          templatePath = userSpecificDocument.file_path || null;
        }
      } else {
        // Fallback to template (for backward compatibility)
        console.log(`signDocument: Falling back to template ${signedDoc.document_template_id}`);
        template = await DocumentTemplate.findById(signedDoc.document_template_id);
        if (!template) {
          console.error(`signDocument: Template ${signedDoc.document_template_id} not found`);
          return res.status(404).json({ error: { message: 'Document template not found' } });
        }
        
        templateType = template.template_type;
        if (templateType === 'html') {
          htmlContent = template.html_content;
        } else if (templateType === 'pdf') {
          // Use relative path - StorageService will handle GCS vs local
          templatePath = template.file_path || null;
        }
      }
    }

    console.log(`signDocument: Fetching user ${userId}...`);
    const User = (await import('../models/User.model.js')).default;
    const user = await User.findById(userId);
    if (!user) {
      console.error(`signDocument: User ${userId} not found`);
      return res.status(404).json({ error: { message: 'User not found' } });
    }

    const resolveBrandingContext = async () => {
      try {
        const userAgencies = await User.getAgencies(userId);
        const list = Array.isArray(userAgencies) ? userAgencies : [];
        const childOrg = list.find((a) => ['school', 'program', 'learning'].includes(String(a?.organization_type || '').toLowerCase())) || null;
        const parentOrgFromList = list.find((a) => !['school', 'program', 'learning'].includes(String(a?.organization_type || '').toLowerCase())) || null;

        const branding = {
          schoolName: String(childOrg?.official_name || childOrg?.name || '').trim() || null,
          schoolLogoKey: String(childOrg?.logo_path || childOrg?.logo_url || childOrg?.icon_file_path || childOrg?.icon_path || '').trim() || null,
          agencyName: String(parentOrgFromList?.official_name || parentOrgFromList?.name || '').trim() || null,
          agencyLogoKey: String(parentOrgFromList?.logo_path || parentOrgFromList?.logo_url || parentOrgFromList?.icon_file_path || parentOrgFromList?.icon_path || '').trim() || null
        };

        if ((!branding.agencyName || !branding.agencyLogoKey) && childOrg?.id) {
          const AgencySchool = (await import('../models/AgencySchool.model.js')).default;
          const OrganizationAffiliation = (await import('../models/OrganizationAffiliation.model.js')).default;
          const Agency = (await import('../models/Agency.model.js')).default;

          const parentAgencyId =
            await AgencySchool.getActiveAgencyIdForSchool(childOrg.id) ||
            await OrganizationAffiliation.getActiveAgencyIdForOrganization(childOrg.id);

          if (parentAgencyId) {
            const parentOrg = await Agency.findById(parentAgencyId);
            if (parentOrg) {
              if (!branding.agencyName) {
                branding.agencyName = String(parentOrg?.official_name || parentOrg?.name || '').trim() || null;
              }
              if (!branding.agencyLogoKey) {
                branding.agencyLogoKey = String(parentOrg?.logo_path || parentOrg?.logo_url || parentOrg?.icon_file_path || parentOrg?.icon_path || '').trim() || null;
              }
            }
          }
        }

        return branding;
      } catch (e) {
        console.warn('signDocument: failed to resolve branding context:', e?.message || e);
        return null;
      }
    };

    const waiverFastPath = isWaiverStyleTask(task, signedDoc);
    const brandingContext = waiverFastPath ? null : await resolveBrandingContext();

    const documentName =
      template?.name ||
      userSpecificDocument?.name ||
      task?.title ||
      'Document';
    const referenceNumber = `DOC-${signedDoc.id}-${Date.now().toString(36).toUpperCase()}`;
    const mergedAuditTrail = {
      ...(signedDoc.audit_trail || {}),
      documentReference: referenceNumber,
      documentName
    };

    const rawFieldDefs =
      template?.field_definitions ||
      userSpecificDocument?.field_definitions ||
      null;
    let parsedFieldDefs = [];
    try {
      parsedFieldDefs = rawFieldDefs
        ? (typeof rawFieldDefs === 'string' ? JSON.parse(rawFieldDefs) : rawFieldDefs)
        : [];
    } catch {
      parsedFieldDefs = [];
    }
    const normalizedFieldDefs = Array.isArray(parsedFieldDefs) ? parsedFieldDefs : [];
    const normalizedFieldValues = fieldValues && typeof fieldValues === 'object' ? fieldValues : {};

    signatureCoords = DocumentSigningService.resolveSignatureCoords(
      template || userSpecificDocument || {},
      normalizedFieldDefs
    );

    const missingFields = [];
    for (const def of normalizedFieldDefs) {
      if (!def || !def.required) continue;
      if (String(def.type || '').toLowerCase() === 'signature') continue;
      if (!isFieldVisible(def, normalizedFieldValues)) continue;
      if (def.type === 'date' && def.autoToday) continue;
      const val = normalizedFieldValues[def.id];
      if (def.type === 'checkbox') {
        if (val !== true) missingFields.push(def.label || def.id || 'field');
        continue;
      }
      if (def.type === 'select' || def.type === 'radio') {
        const options = Array.isArray(def.options) ? def.options : [];
        const optionValues = options.map((opt) => String(opt.value ?? opt.label ?? '')).filter(Boolean);
        if (!val || (optionValues.length > 0 && !optionValues.includes(String(val)))) {
          missingFields.push(def.label || def.id || 'field');
        }
        continue;
      }
      if (val === null || val === undefined || String(val).trim() === '') {
        missingFields.push(def.label || def.id || 'field');
      }
    }
    if (missingFields.length > 0) {
      return res.status(400).json({
        error: { message: `Missing required fields: ${missingFields.join(', ')}` }
      });
    }

    const signerInfo = {
      firstName: user.first_name,
      lastName: user.last_name,
      email: user.email,
      userId: user.id
    };

    if (waiverFastPath) {
      const fastAuditTrail = {
        ...(mergedAuditTrail || {}),
        waiverFastPath: true,
        signatureData,
        fieldValues: normalizedFieldValues,
        signedAt: new Date().toISOString()
      };
      await pool.execute(
        'UPDATE signed_documents SET audit_trail = ? WHERE id = ?',
        [JSON.stringify(fastAuditTrail), signedDoc.id]
      );
      try {
        await withTimeout(
          DocumentSignatureWorkflow.finalize(signedDoc.id),
          SIGN_OP_TIMEOUT_MS.workflowFinalize,
          'workflow finalization'
        );
      } catch (finalizeErr) {
        console.warn('signDocument: waiver fast-path workflow finalize failed (continuing):', finalizeErr?.message || finalizeErr);
      }
      try {
        await withTimeout(
          Task.markComplete(taskId, userId),
          SIGN_OP_TIMEOUT_MS.taskComplete,
          'task completion'
        );
      } catch (taskErr) {
        console.warn('signDocument: waiver fast-path task completion failed (continuing):', taskErr?.message || taskErr);
      }
      setTimeout(() => {
        void generateWaiverPdfInBackground({
          signedDocId: Number(signedDoc.id),
          userId: Number(userId),
          signatureData,
          workflow: { ...workflow, finalized_at: new Date().toISOString() },
          signerInfo,
          documentName,
          referenceNumber,
          auditTrail: fastAuditTrail,
          sourceHtml: htmlContent
        });
      }, 0);
      return res.json({
        success: true,
        signedDocument: await SignedDocument.findById(signedDoc.id),
        downloadUrl: `/api/document-signing/${taskId}/download`,
        pendingDocumentGeneration: true
      });
    }

    console.log(`signDocument: Generating finalized PDF...`);
    // Generate finalized PDF
    let pdfBytes;
    try {
      pdfBytes = await withTimeout(
        DocumentSigningService.generateFinalizedPDF(
          templatePath,
          templateType,
          htmlContent,
          signatureData,
          workflow,
          signerInfo,
          mergedAuditTrail,
          signatureCoords,
          {
            referenceNumber,
            documentName,
            employmentContract: isEmploymentContract(task?.metadata),
            contractAgencyName: brandingContext?.agencyName || brandingContext?.name || '',
            signatureOnAuditPage: !isEmploymentContract(task?.metadata),
            fieldDefinitions: normalizedFieldDefs,
            fieldValues: normalizedFieldValues,
            branding: brandingContext,
            documentType: template?.document_type || null,
            agencyId: task?.assigned_to_agency_id || template?.agency_id || null
          }
        ),
        SIGN_OP_TIMEOUT_MS.pdfGenerate,
        'pdf generation'
      );
      console.log(`signDocument: PDF generated successfully, size: ${pdfBytes.length} bytes`);
    } catch (pdfError) {
      console.error('signDocument: Error generating PDF:', pdfError);
      console.error('signDocument: PDF error stack:', pdfError.stack);
      throw new Error(`Failed to generate PDF: ${pdfError.message}`);
    }

    console.log(`signDocument: Calculating PDF hash...`);
    // Calculate hash
    const pdfHash = DocumentSigningService.calculatePDFHash(pdfBytes);

    console.log(`signDocument: Saving PDF file using storage service...`);
    // Save PDF using storage service (user-specific, secure structure)
    const StorageService = (await import('../services/storage.service.js')).default;
    const filename = `signed-${signedDoc.id}-${Date.now()}.pdf`;
    const storageResult = await withTimeout(
      StorageService.saveSignedDocument(
        userId,
        signedDoc.id,
        pdfBytes,
        filename
      ),
      SIGN_OP_TIMEOUT_MS.pdfStore,
      'pdf storage'
    );
    console.log(`signDocument: PDF saved to ${storageResult.path}`);

    console.log(`signDocument: Updating signed document record...`);
    // Update signed document with relative path and user_document_id (for database storage)
    const updateQuery = userDocument
      ? 'UPDATE signed_documents SET signed_pdf_path = ?, pdf_hash = ?, user_document_id = ?, audit_trail = ? WHERE id = ?'
      : 'UPDATE signed_documents SET signed_pdf_path = ?, pdf_hash = ?, audit_trail = ? WHERE id = ?';
    const updateParams = userDocument
      ? [storageResult.relativePath, pdfHash, userDocument.id, JSON.stringify(mergedAuditTrail), signedDoc.id]
      : [storageResult.relativePath, pdfHash, JSON.stringify(mergedAuditTrail), signedDoc.id];
    await pool.execute(updateQuery, updateParams);

    console.log(`signDocument: Finalizing workflow...`);
    // Finalize workflow
    try {
      await withTimeout(
        DocumentSignatureWorkflow.finalize(signedDoc.id),
        SIGN_OP_TIMEOUT_MS.workflowFinalize,
        'workflow finalization'
      );
    } catch (finalizeErr) {
      console.warn('signDocument: workflow finalization timed out/failed (continuing):', finalizeErr?.message || finalizeErr);
    }

    console.log(`signDocument: Marking task as complete...`);
    // Mark task as complete
    try {
      await withTimeout(
        Task.markComplete(taskId, userId),
        SIGN_OP_TIMEOUT_MS.taskComplete,
        'task completion'
      );
    } catch (taskErr) {
      console.warn('signDocument: task completion timed out/failed (continuing):', taskErr?.message || taskErr);
    }

    console.log(`signDocument: Successfully finalized document for task ${taskId}`);
    res.json({
      success: true,
      signedDocument: await SignedDocument.findById(signedDoc.id),
      downloadUrl: `/api/document-signing/${taskId}/download`
    });
  } catch (error) {
    console.error('signDocument: Error:', error);
    console.error('signDocument: Error stack:', error.stack);
    console.error('signDocument: Error details:', {
      message: error.message,
      code: error.code,
      sqlMessage: error.sqlMessage,
      sqlState: error.sqlState
    });
    
    const status = Number(error?.status || error?.statusCode || 0) || 500;
    return res.status(status).json({
      error: {
        message: error.message || 'Internal server error',
        code: error.code,
        sqlMessage: error.sqlMessage,
        sqlState: error.sqlState,
        ...(process.env.NODE_ENV === 'development' && { 
          stack: error.stack
        })
      }
    });
  }
};

export const counterSignDocument = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', errors: errors.array() } });
    }

    const { taskId } = req.params;
    const { signatureData } = req.body;
    const userId = req.user.id;

    if (!['super_admin', 'admin', 'support'].includes(req.user.role)) {
      return res.status(403).json({ error: { message: 'Only admins can countersign documents' } });
    }
    if (!signatureData) {
      return res.status(400).json({ error: { message: 'Signature data is required' } });
    }

    const originalTask=await Task.findById(taskId);
    let counterMetadata=originalTask?.metadata||{};if(typeof counterMetadata==='string'){try{counterMetadata=JSON.parse(counterMetadata);}catch{counterMetadata={};}}
    if(counterMetadata.requiredCountersignerUserId && Number(counterMetadata.requiredCountersignerUserId)!==Number(userId)){
      return res.status(403).json({error:{message:'Only the designated agency countersigner may sign this amendment.'}});
    }
    const signedDoc = await SignedDocument.findByTask(taskId);
    if (!signedDoc || !signedDoc.signed_pdf_path) {
      return res.status(400).json({ error: { message: 'Document must be signed before countersigning' } });
    }

    requireValidPrimarySignature(originalTask, signedDoc, req.user);
    await requireEmployeeCompensationSignatureAccess(originalTask, req.user, {countersign:true});
    const existingAudit = signedDoc.audit_trail || {};
    if (existingAudit.adminCountersign?.signedAt) {
      return res.status(400).json({ error: { message: 'Document already countersigned' } });
    }

    const StorageService = (await import('../services/storage.service.js')).default;
    const rawPath = String(signedDoc.signed_pdf_path || '').trim();
    const filename = rawPath.includes('/') ? rawPath.split('/').pop() : rawPath;
    const buffer = await StorageService.readSignedDocument(signedDoc.user_id, signedDoc.id, filename);

    const pdfDoc = await PDFDocument.load(buffer);
    // Older signed agreements keep their original signed pages. Add a dedicated
    // agency field when countersigning instead of moving the employee's signature.
    if (!existingAudit.contractSignatureFields) {
      const [[originalTask]] = await pool.execute('SELECT metadata, title, assigned_to_agency_id FROM tasks WHERE id = ?', [taskId]);
      if (isEmploymentContract(originalTask?.metadata)) {
        const User = (await import('../models/User.model.js')).default;
        const Agency = (await import('../models/Agency.model.js')).default;
        const [employee, agency] = await Promise.all([User.findById(signedDoc.user_id), Agency.findById(originalTask.assigned_to_agency_id)]);
        existingAudit.contractSignatureFields = await addContractSignatureFields(pdfDoc, {
          employeeName: `${employee?.first_name || ''} ${employee?.last_name || ''}`.trim(),
          agencyName: agency?.official_name || agency?.name || '', documentName: originalTask.title,
          employeeSignedAt: existingAudit.signedAt || signedDoc.signed_at || signedDoc.created_at
        });
      }
    }
    if (existingAudit.contractSignatureFields) {
      await signContractField(pdfDoc, existingAudit.contractSignatureFields, 'agency', signatureData, {
        name: `${req.user.first_name || ''} ${req.user.last_name || ''}`.trim()
      });
    }
    await DocumentSigningService.addAdminSignatureToAuditPage(pdfDoc, signatureData, {
      name: `${req.user.first_name || ''} ${req.user.last_name || ''}`.trim(),
      email: req.user.email || null
    });
    const pdfBytes = await pdfDoc.save();

    const pdfHash = DocumentSigningService.calculatePDFHash(pdfBytes);
    const newFilename = `signed-${signedDoc.id}-admin-${Date.now()}.pdf`;
    const storageResult = await StorageService.saveSignedDocument(
      signedDoc.user_id,
      signedDoc.id,
      pdfBytes,
      newFilename
    );

    const adminCountersign = {
      userId,
      name: `${req.user.first_name || ''} ${req.user.last_name || ''}`.trim(),
      email: req.user.email || null,
      signedAt: new Date().toISOString()
    };
    const updatedAudit = { ...existingAudit, adminCountersign };

    await pool.execute(
      'UPDATE signed_documents SET signed_pdf_path = ?, pdf_hash = ?, audit_trail = ? WHERE id = ?',
      [storageResult.relativePath, pdfHash, JSON.stringify(updatedAudit), signedDoc.id]
    );

    // Mark the countersign task as completed and record the timestamp
    try {
      await pool.execute(
        `UPDATE tasks
         SET status = 'completed',
             completed_at = NOW(),
             countersign_signed_at = NOW()
         WHERE document_action_type = 'countersignature'
           AND reference_id = ?
           AND countersign_signer_user_id = ?
           AND status != 'completed'`,
        [taskId, userId]
      );
    } catch (e) {
      console.warn('[counterSign] Failed to mark countersign task complete:', e?.message);
    }

    // Fire-and-forget: check if all countersign tasks for this candidate are done
    setImmediate(async () => {
      try {
        await checkAllCountersignsDone(taskId, pool);
      } catch (e) {
        console.error('[counterSign] checkAllCountersignsDone error:', e?.message);
      }
    });

    res.json({
      success: true,
      signedDocument: await SignedDocument.findById(signedDoc.id),
      downloadUrl: `/api/document-signing/${taskId}/download`
    });
  } catch (error) {
    next(error);
  }
};

async function checkAllCountersignsDone(candidateDocTaskId, dbPool) {
  // Find the candidate user from the original document task
  const [taskRows] = await dbPool.execute(
    'SELECT assigned_to_user_id, assigned_to_agency_id FROM tasks WHERE id = ? LIMIT 1',
    [candidateDocTaskId]
  );
  if (!taskRows.length) return;

  const candidateUserId = taskRows[0].assigned_to_user_id;
  const agencyId = taskRows[0].assigned_to_agency_id;
  if (!candidateUserId) return;

  // Find all countersign tasks whose reference_id is a candidate doc task for this user
  const [countersignRows] = await dbPool.execute(
    `SELECT t.id, t.status
     FROM tasks t
     JOIN tasks candidate_task ON candidate_task.id = t.reference_id
     WHERE t.document_action_type = 'countersignature'
       AND candidate_task.assigned_to_user_id = ?`,
    [candidateUserId]
  );

  if (!countersignRows.length) return;

  const allDone = countersignRows.every(r => r.status === 'completed');
  if (!allDone) return;

  // All countersigns done — create a staff notification task
  console.log(`[counterSign] All countersign tasks complete for candidate ${candidateUserId}. Creating staff notification.`);

  const User = (await import('../models/User.model.js')).default;
  const candidate = await User.findById(candidateUserId);
  if (!candidate) return;

  await dbPool.execute(
    `INSERT INTO tasks (
      task_type, title, description,
      assigned_to_role, assigned_to_agency_id,
      reference_id, metadata, status
    ) VALUES (
      'notification', ?, ?,
      'admin', ?,
      ?, ?, 'pending'
    )`,
    [
      `All countersignatures complete — ${candidate.first_name} ${candidate.last_name}`,
      `All required staff countersignatures have been collected for ${candidate.first_name} ${candidate.last_name}. The contract is fully executed and the candidate is ready to proceed.`,
      agencyId,
      candidateUserId,
      JSON.stringify({ type: 'countersign_complete', candidateUserId, agencyId })
    ]
  );
}

export const viewSignedDocument = async (req, res, next) => {
  try {
    const { taskId } = req.params;
    const userId = req.user.id;

    console.log(`viewSignedDocument: Fetching signed document for task ${taskId}, user ${userId}`);

    const task = await Task.findById(taskId);
    if (!task) {
      console.error(`viewSignedDocument: Task ${taskId} not found`);
      return res.status(404).json({ error: { message: 'Task not found' } });
    }

    requireCurrentSignatureRequest(task);

    const signedDoc = await SignedDocument.findByTask(taskId);
    if (!signedDoc) {
      console.error(`viewSignedDocument: Signed document not found for task ${taskId}`);
      return res.status(404).json({ error: { message: 'Signed document not found. Please complete the signature process first.' } });
    }

    // Check if document is finalized (has a signed PDF)
    if (!signedDoc.signed_pdf_path || (typeof signedDoc.signed_pdf_path === 'string' && signedDoc.signed_pdf_path.trim() === '')) {
      if (isWaiverStyleTask(task, signedDoc)) {
        try {
          const regenerated = await materializeWaiverPdfFromStoredSignature({ task, signedDoc });
          if (regenerated?.signed_pdf_path) {
            signedDoc = regenerated;
          }
        } catch (regenErr) {
          console.warn('viewSignedDocument: waiver materialization failed:', regenErr?.message || regenErr);
        }
      }
      if (!signedDoc.signed_pdf_path || (typeof signedDoc.signed_pdf_path === 'string' && signedDoc.signed_pdf_path.trim() === '')) {
        console.error(`viewSignedDocument: Document for task ${taskId} is not finalized yet`);
        return res.status(400).json({ 
          error: { 
            message: 'Document has not been finalized yet. Please complete the signature process first.',
            status: 'not_finalized'
          } 
        });
      }
    }

    // Verify access - admins/super_admins/support can access any document
    // Regular users can only access their own documents
    if (req.user.role !== 'admin' && req.user.role !== 'super_admin' && req.user.role !== 'support') {
      if (signedDoc.user_id !== userId && task.assigned_to_user_id !== userId) {
        console.error(`viewSignedDocument: Access denied for user ${userId} to task ${taskId}`);
        return res.status(403).json({ error: { message: 'Access denied' } });
      }
    }

    // Use storage service to read the document
    const StorageService = (await import('../services/storage.service.js')).default;
    
    // Parse the stored path to get components
    const pathInfo = StorageService.parseSignedDocumentPath(signedDoc.signed_pdf_path);
    
    if (!pathInfo) {
      const fileBuffer = await readStoredSignedArtifact(signedDoc, {
        expectedSignerUserId: task.assigned_to_user_id,
        readObjectBuffer: StorageService.readObjectBuffer.bind(StorageService)
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="signed-document-${taskId}.pdf"`);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.send(fileBuffer);
    }

    // If old format, migrate it
    let finalPath = signedDoc.signed_pdf_path;
    if (pathInfo.format === 'old') {
      console.log(`viewSignedDocument: Migrating old format path to new structure...`);
      finalPath = await StorageService.migrateOldPathToNew(signedDoc.signed_pdf_path, signedDoc.user_id, signedDoc.id);
      // Update database with new path
      await pool.execute(
        'UPDATE signed_documents SET signed_pdf_path = ? WHERE id = ?',
        [finalPath, signedDoc.id]
      );
      // Re-parse with new path
      const newPathInfo = StorageService.parseSignedDocumentPath(finalPath);
      if (newPathInfo) {
        Object.assign(pathInfo, newPathInfo);
      }
    }

    console.log(`viewSignedDocument: Reading document from storage...`);
    let fileBuffer;
    try {
      if (pathInfo.format === 'new') {
        // New format: use storage service
        try {
          fileBuffer = await StorageService.readSignedDocument(
            pathInfo.userId,
            pathInfo.documentId,
            pathInfo.filename
          );
        } catch (storageError) {
          console.error(`viewSignedDocument: Storage service error:`, storageError);
          // Try fallback to old format if new format fails
          console.log(`viewSignedDocument: Attempting fallback to old format...`);
          const oldPath = path.join(__dirname, '../../uploads', signedDoc.signed_pdf_path);
          try {
            fileBuffer = await fs.readFile(oldPath);
            console.log(`viewSignedDocument: Successfully read from old format path`);
          } catch (oldPathError) {
            console.error(`viewSignedDocument: Old path also failed:`, oldPathError);
            throw storageError; // Throw original error
          }
        }
      } else {
        // Fallback for old format (shouldn't happen after migration)
        const oldPath = path.join(__dirname, '../../uploads', signedDoc.signed_pdf_path);
        fileBuffer = await fs.readFile(oldPath);
      }
    } catch (readError) {
      console.error(`viewSignedDocument: Failed to read file:`, readError);
      console.error(`viewSignedDocument: Path info:`, pathInfo);
      console.error(`viewSignedDocument: Stored path:`, signedDoc.signed_pdf_path);
      console.error(`viewSignedDocument: Final path:`, finalPath);
      
      // Provide more helpful error message
      let errorMessage = 'PDF file not found on server.';
      if (readError.code === 'ENOENT') {
        errorMessage = 'The signed document file was not found. This may be due to: 1) The document was signed before proper file storage was implemented, 2) The file was moved or deleted, or 3) A storage migration issue.';
      } else if (readError.message) {
        errorMessage = `Error reading document: ${readError.message}`;
      }
      
      return res.status(404).json({ 
        error: { 
          message: errorMessage,
          path: finalPath,
          storedPath: signedDoc.signed_pdf_path,
          pathInfo: pathInfo
        } 
      });
    }

    console.log(`viewSignedDocument: File found, sending to client for viewing`);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="signed-document-${taskId}.pdf"`); // inline for viewing, not attachment
    res.send(fileBuffer);
  } catch (error) {
    if (isSignedArtifactStateError(error)) {
      console.warn('viewSignedDocument: Stored signed artifact needs review', {code:error.code});
      return res.status(error.status).json({error:{code:error.code,message:error.message}});
    }
    console.error('viewSignedDocument: Error:', error);
    console.error('viewSignedDocument: Error stack:', error.stack);
    return res.status(Number(error?.status || error?.statusCode) || 500).json({
      error: {
        message: error.message || 'Internal server error',
        ...(process.env.NODE_ENV === 'development' && { 
          stack: error.stack
        })
      }
    });
  }
};

export const downloadSignedDocument = async (req, res, next) => {
  try {
    const { taskId } = req.params;
    const userId = req.user.id;

    console.log(`downloadSignedDocument: Fetching signed document for task ${taskId}, user ${userId}`);

    const task = await Task.findById(taskId);
    if (!task) {
      console.error(`downloadSignedDocument: Task ${taskId} not found`);
      return res.status(404).json({ error: { message: 'Task not found' } });
    }

    requireCurrentSignatureRequest(task);

    let signedDoc = await SignedDocument.findByTask(taskId);
    if (!signedDoc) {
      console.error(`downloadSignedDocument: Signed document not found for task ${taskId}`);
      return res.status(404).json({ error: { message: 'Signed document not found. Please complete the signature process first.' } });
    }

    // Check if document is finalized (has a signed PDF)
    if (!signedDoc.signed_pdf_path || (typeof signedDoc.signed_pdf_path === 'string' && signedDoc.signed_pdf_path.trim() === '')) {
      if (isWaiverStyleTask(task, signedDoc)) {
        try {
          const regenerated = await materializeWaiverPdfFromStoredSignature({ task, signedDoc });
          if (regenerated?.signed_pdf_path) {
            signedDoc = regenerated;
          }
        } catch (regenErr) {
          console.warn('downloadSignedDocument: waiver materialization failed:', regenErr?.message || regenErr);
        }
      }
      if (!signedDoc.signed_pdf_path || (typeof signedDoc.signed_pdf_path === 'string' && signedDoc.signed_pdf_path.trim() === '')) {
        console.error(`downloadSignedDocument: Document for task ${taskId} is not finalized yet`);
        return res.status(400).json({ 
          error: { 
            message: 'Document has not been finalized yet. Please complete the signature process first.',
            status: 'not_finalized'
          } 
        });
      }
    }

    // Verify access - admins/super_admins/support can access any document
    // Regular users can only access their own documents
    if (req.user.role !== 'admin' && req.user.role !== 'super_admin' && req.user.role !== 'support') {
      if (signedDoc.user_id !== userId && task.assigned_to_user_id !== userId) {
        console.error(`downloadSignedDocument: Access denied for user ${userId} to task ${taskId}`);
        return res.status(403).json({ error: { message: 'Access denied' } });
      }
    }

    // Use storage service to read the document
    const StorageService = (await import('../services/storage.service.js')).default;
    
    // Parse the stored path to get components
    const pathInfo = StorageService.parseSignedDocumentPath(signedDoc.signed_pdf_path);
    
    if (!pathInfo) {
      const fileBuffer = await readStoredSignedArtifact(signedDoc, {
        expectedSignerUserId: task.assigned_to_user_id,
        readObjectBuffer: StorageService.readObjectBuffer.bind(StorageService)
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="signed-document-${taskId}.pdf"`);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.send(fileBuffer);
    }

    // If old format, migrate it
    let finalPath = signedDoc.signed_pdf_path;
    if (pathInfo.format === 'old') {
      console.log(`downloadSignedDocument: Migrating old format path to new structure...`);
      finalPath = await StorageService.migrateOldPathToNew(signedDoc.signed_pdf_path, signedDoc.user_id, signedDoc.id);
      // Update database with new path
      await pool.execute(
        'UPDATE signed_documents SET signed_pdf_path = ? WHERE id = ?',
        [finalPath, signedDoc.id]
      );
      // Re-parse with new path
      const newPathInfo = StorageService.parseSignedDocumentPath(finalPath);
      if (newPathInfo) {
        Object.assign(pathInfo, newPathInfo);
      }
    }

    console.log(`downloadSignedDocument: Reading document from storage...`);
    let fileBuffer;
    try {
      if (pathInfo.format === 'new') {
        // New format: use storage service
        fileBuffer = await StorageService.readSignedDocument(
          pathInfo.userId,
          pathInfo.documentId,
          pathInfo.filename
        );
      } else {
        // Fallback for old format (shouldn't happen after migration)
        const oldPath = path.join(__dirname, '../../uploads', signedDoc.signed_pdf_path);
        fileBuffer = await fs.readFile(oldPath);
      }
    } catch (readError) {
      console.error(`downloadSignedDocument: Failed to read file:`, readError);
      return res.status(404).json({ 
        error: { 
          message: 'PDF file not found on server. The document may not have been finalized correctly.',
          path: finalPath
        } 
      });
    }

    console.log(`downloadSignedDocument: File found, sending to client`);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="signed-document-${taskId}.pdf"`);
    res.send(fileBuffer);
  } catch (error) {
    if (isSignedArtifactStateError(error)) {
      console.warn('downloadSignedDocument: Stored signed artifact needs review', {code:error.code});
      return res.status(error.status).json({error:{code:error.code,message:error.message}});
    }
    console.error('downloadSignedDocument: Error:', error);
    console.error('downloadSignedDocument: Error stack:', error.stack);
    console.error('downloadSignedDocument: Error details:', {
      message: error.message,
      code: error.code,
      sqlMessage: error.sqlMessage
    });
    
    return res.status(Number(error?.status || error?.statusCode) || 500).json({
      error: {
        message: error.message || 'Internal server error',
        code: error.code,
        sqlMessage: error.sqlMessage,
        ...(process.env.NODE_ENV === 'development' && { 
          stack: error.stack
        })
      }
    });
  }
};

export const verifyDocument = async (req, res, next) => {
  try {
    const { taskId } = req.params;
    const userId = req.user.id;

    const task = await Task.findById(taskId);
    requireCurrentSignatureRequest(task);
    const signedDoc = await SignedDocument.findByTask(taskId);
    if (!signedDoc) {
      return res.status(404).json({ error: { message: 'Signed document not found' } });
    }

    // Verify access
    if (signedDoc.user_id !== userId && req.user.role !== 'admin' && req.user.role !== 'super_admin' && req.user.role !== 'support') {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    // Use storage service to read the document
    const StorageService = (await import('../services/storage.service.js')).default;
    const pathInfo = StorageService.parseSignedDocumentPath(signedDoc.signed_pdf_path);
    
    if (!pathInfo) {
      return res.status(500).json({ error: { message: 'Invalid document path format' } });
    }

    let fileBuffer;
    if (pathInfo.format === 'new') {
      fileBuffer = await StorageService.readSignedDocument(
        pathInfo.userId,
        pathInfo.documentId,
        pathInfo.filename
      );
    } else {
      // Old format fallback
      const filePath = path.join(__dirname, '../../uploads', signedDoc.signed_pdf_path);
      fileBuffer = await fs.readFile(filePath);
    }

    // Verify PDF integrity using the buffer
    const verification = await DocumentSigningService.verifyPDFIntegrityFromBuffer(fileBuffer, signedDoc.pdf_hash);

    res.json(verification);
  } catch (error) {
    next(error);
  }
};

