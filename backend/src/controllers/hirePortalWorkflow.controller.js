import { validateSchoolServiceAvailability } from '../utils/schoolServiceAvailability.js';
import { PDFDocument } from 'pdf-lib';
import { isEmploymentContract, addContractSignatureFields } from '../utils/contractSignatureFields.js';
import {validateFocus} from '../../../frontend/src/navigation/providerFocus.js';
import { validateHireUserSetup } from '../services/hireUserSetup.service.js';
import { randomUUID } from 'node:crypto';
import { portalStateForUser, findHirePortalAgency, getPortalTask, viewPortalSignedFile } from './prehirePortal.controller.js';
import { savePortalStep, portalStepSubmissions, validatePreemployment } from '../services/hirePortalWorkflow.service.js';
import { safePortalUrl } from '../utils/hirePortalWorkflow.js';
import StorageService from '../services/storage.service.js';
import { buildSignedReceipt } from '../services/prehireSignedReceipt.service.js';
import DocumentSigningService from '../services/documentSigning.service.js';
import { getPublishedHandbook } from '../services/workplaceHandbook.service.js';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
async function context(req) {
  const state = await portalStateForUser(req.portalUser.id, { agencyId: req.hireAgencyId });
  const phase = state.candidate.status === 'ONBOARDING' ? 'onboarding' : 'pre_hire';
  const key = String(req.params.stepKey || '');
  const step = state.workflow.steps[phase].find((s) => s.key === key);
  return { state, phase, key, step, userId: req.portalUser.id, agencyId: state.agency.id };
}
export async function saveWorkflowStep(req, res, next) {
  try {
    const ctx = await context(req);
    let value, file;
    if (ctx.phase === 'pre_hire' && ctx.key === 'profile') {
      value = validatePreemployment(req.body?.values, req.body?.complete !== false, ctx.state.workflow.agreementCredential);
      if (req.body?.complete !== false && ctx.state.workflow.agreementCredential && req.body?.credentialReviewed !== true) {
        fail('Confirm the credentials from your employment agreement or enter your updated credentials.');
      }
    } else if (ctx.phase === 'onboarding' && ctx.step?.kind === 'school-availability') {
      value = validateSchoolServiceAvailability(req.body?.values);
    } else if (ctx.phase === 'onboarding' && ctx.step?.kind === 'user-setup') {
      value = validateHireUserSetup(req.body?.values, ctx.step.clinical, ctx.step.focusGroups, ctx.step.serviceProfiles);
    } else if (ctx.phase === 'onboarding' && ctx.step?.kind === 'staff-communications') {
      if(req.body?.complete === false)fail('Review and sign your texting choices. Every choice may be No.');
      value = req.body;
    } else if (ctx.phase === 'onboarding' && ctx.step?.kind === 'clinical-profile') {
      if (req.body?.complete !== false && req.body?.reviewed !== true) fail('Confirm that you have reviewed all four sections.');
      const groups=ctx.step.fields.map(f=>({key:f.group,label:f.label,options:f.options}));
      const clinicalFocus=validateFocus(req.body?.clinicalFocus,groups);
      value={clinicalFocus,values:Object.fromEntries(ctx.step.fields.map(f=>[f.key, f.options.filter(v=>!clinicalFocus.excluded[f.group].includes(v))])),reviewed:req.body?.reviewed===true};
    } else if (['pre_hire','onboarding'].includes(ctx.phase) && ctx.key === 'work-email' && ctx.step?.kind==='work-email') {
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Enter your preferred work email.');
      if (ctx.state.hireAccountMode === 'group_password') fail('Select an available username using account setup.');
      const { default: Agency } = await import('../models/Agency.model.js');
      const { checkHireWorkEmailAvailability } = await import('../services/hireGroupAccount.service.js');
      const availability = await checkHireWorkEmailAvailability({ email, userId: ctx.userId, agency: await Agency.findById(ctx.agencyId) });
      if (!availability.available) {
        if (availability.reason === 'wrong_domain') fail(`Use your agency's @${availability.expectedDomain} domain.`);
        if (availability.reason === 'directory_error') fail('Availability could not be checked. Please try again.', 503);
        fail(availability.reason === 'invalid_email' ? 'Enter a valid work email.' : 'That work email is already in use. Choose another address.');
      }
      value = { email, preferenceOnly: true };
    } else if (ctx.phase === 'pre_hire' && ctx.step?.kind === 'fingerprinting') {
      if (ctx.step.complete) return res.json({ ok: true });
      if (req.body?.acknowledged !== true || req.body?.complete === false) fail('Confirm that you completed the appointment and notified Rachel Finch.');
      const guide = ctx.step.guide;
      if (!guide?.html) fail('People Operations needs to make the fingerprinting lesson available.', 409);
      if (req.body?.guideRevision !== guide.revision) fail('The fingerprinting instructions changed. Reopen this step and review them before saving.', 409);
      value = { title: ctx.step.title, guideHtml: guide.html, guideRevision: guide.revision, acknowledged: true };
    } else {
      if (!ctx.step || !['handbook', 'link', 'video', 'meeting', 'acknowledgement'].includes(ctx.step.kind)) fail('This item is completed by its form, upload or signature.', 403);
      if (req.body?.acknowledged !== true) fail('Confirm that you have completed this step.');
      if (ctx.step.kind === 'handbook') {
        if (ctx.phase !== 'onboarding') fail('Handbook acknowledgment is completed during onboarding.', 403);
        const handbook = await getPublishedHandbook(ctx.agencyId);
        if (!handbook?.version?.id || !handbook.sections?.length) fail('People Operations needs to publish the in-app handbook before it can be acknowledged.');
        if (Number(req.body?.handbookVersionId) !== Number(handbook.version.id)) fail('The handbook has changed. Reopen it and review the current version before acknowledging.', 409);
        value = { title: ctx.step.title, handbookVersionId: handbook.version.id, handbookVersionNumber: handbook.version.version_number, acknowledged: true };
      } else {
        if (!safePortalUrl(ctx.step.url)) fail('People Operations needs to attach this resource before it can be completed.');
        value = { title: ctx.step.title, url: ctx.step.url, acknowledged: true };
      }
      if (ctx.step.kind === 'meeting') {
        const when = new Date(req.body?.scheduledAt);
        if (!Number.isFinite(when.getTime())) fail('Enter the date and time confirmed by the meeting scheduler.');
        value.scheduledAt = when.toISOString();
        value.confirmation = String(req.body?.confirmation || '').slice(0, 1000);
      }
      if (ctx.step.kind === 'acknowledgement' || (ctx.step.kind === 'handbook' && ctx.phase === 'onboarding')) {
        const signerName = ctx.state.workflow.profile?.full_legal_name || `${ctx.state.candidate.firstName} ${ctx.state.candidate.lastName}`;
        const reference = ctx.step.kind === 'handbook' ? `In-app handbook version ${value.handbookVersionNumber} (ID ${value.handbookVersionId})` : `Resource: ${ctx.step.url}`;
        const pdf = await buildSignedReceipt({ title: `${ctx.state.agency.name} · ${ctx.step.title}`, body: `I acknowledge that I reviewed ${ctx.step.title}.\n${reference}\n${ctx.step.instructions || ''}`, signerName, signatureData: req.body?.signatureData });
        const name = `acknowledgement-${randomUUID()}.pdf`;
        const saved = await StorageService.saveAdminDoc(pdf, name, 'application/pdf');
        file = { title: ctx.step.title, path: saved.relativePath, name, mime: 'application/pdf', docType: 'hire_portal_acknowledgement' };
        value.receiptPath = saved.relativePath;
      }
    }
    await savePortalStep({ ...ctx, value, file, complete: req.body?.complete !== false, profile: ctx.key === 'profile' });
    if (['clinical-profile','user-setup'].includes(ctx.step?.kind) && req.body?.complete !== false) {
      setImmediate(async () => {
        try {
          const { default: ProviderSearchIndex } = await import('../models/ProviderSearchIndex.model.js');
          await ProviderSearchIndex.upsertForUserInAgency({ userId: ctx.userId, agencyId: ctx.agencyId });
        } catch { /* Saved profile answers remain authoritative if indexing is unavailable. */ }
      });
    }
    res.json({ ok: true });
  } catch (e) { next(e); }
}

export async function uploadWorkflowFile(req, res, next) {
  try {
    const ctx = await context(req);
    const isProfile = ctx.phase === 'pre_hire' && ['headshot', 'resume'].includes(ctx.key);
    if (!isProfile && ctx.step?.kind !== 'upload') fail('Upload is not part of this step.', 403);
    if (!req.file || req.file.size > 10 * 1024 * 1024) fail('Choose one file up to 10 MB.');
    const mime = req.file.mimetype;
    const types = ctx.key === 'headshot' ? ['image/jpeg', 'image/png', 'image/webp'] : ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
    if (!types.includes(mime)) fail(ctx.key === 'headshot' ? 'Choose a JPEG, PNG or WebP image for your headshot. Documents cannot be used as a photo.' : 'Choose a supported image, PDF or Word file.');
    // Decode headshots to exclude active content and invalid image uploads.
    let bytes = req.file.buffer;
    let ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/jpeg' ? 'jpg' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'application/msword' ? 'doc' : 'docx';
    if (ctx.key === 'headshot') {
      const sharp = (await import('sharp')).default;
      try { bytes = await sharp(bytes, { limitInputPixels: 40000000 }).rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer(); }
      catch { fail('This image could not be opened. Choose a valid JPEG, PNG or WebP photo up to 10 MB.'); }
      ext = 'jpg';
    }
    const name = `hire-${ctx.key}-${randomUUID()}.${ext}`;
    // Keep the package copy independent of the editable employee photo album.
    const saved = await StorageService.saveAdminDoc(bytes, name, ctx.key === 'headshot' ? 'image/jpeg' : mime);
    const profilePhoto = ctx.key === 'headshot' ? await StorageService.saveUserProfilePhoto(ctx.userId, bytes, name, 'image/jpeg') : null;
    const file = { title: ctx.key === 'headshot' ? 'Professional headshot' : ctx.key === 'resume' ? 'Resume / work history' : ctx.step.title,
      path: saved.relativePath, profilePath: profilePhoto?.relativePath, name, mime: ctx.key === 'headshot' ? 'image/jpeg' : mime };
    await savePortalStep({ ...ctx, value: { name: req.file.originalname, path: file.path, mime: file.mime }, file });
    res.status(201).json({ ok: true });
  } catch (e) { next(e); }
}
export async function viewWorkflowFile(req, res, next) {
  try {
    const phase = req.params.phase;
    if (!['pre_hire', 'onboarding'].includes(phase)) fail('File not found.', 404);
    const submissions = await portalStepSubmissions(req.portalUser.id);
    const value = submissions[`${phase}:${req.params.stepKey}`]?.value;
    if (!value?.path && !value?.receiptPath) fail('File not found.', 404);
    res.set({ 'Content-Type': value.mime || 'application/pdf', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'" });
    res.send(await StorageService.readObject(value.path || value.receiptPath));
  } catch (e) { next(e); }
}

export async function previewPortalDocument(req, res, next) {
  try {
    let detail;
    await getPortalTask(req, { json: (data) => { detail = data; }, status: () => ({ json: () => fail('Document not found.', 404) }) }, (e) => { throw e; }, { previewOnly: true });
    if (!detail?.document || detail.taskType !== 'document') fail('Document not found.', 404);
    if (detail.status === 'completed' && detail.signedFileUrl) return viewPortalSignedFile(req, res, next);
    const employmentContract = isEmploymentContract(detail.metadata);
    const needsBrand = detail.document.templateType !== 'pdf' || !detail.document.filePath;
    const agency = needsBrand || employmentContract ? await findHirePortalAgency(req.portalUser.id, req.hireAgencyId) : null;
    if ((needsBrand || employmentContract) && !agency) fail('Pre-hire organization not found.', 404);
    let bytes;
    if (detail.document.templateType === 'pdf' && detail.document.filePath) bytes = await StorageService.readObjectBuffer(detail.document.filePath);
    else if (detail.document.htmlContent) {
      const branded = await DocumentSigningService.applyPacketBrandChromeToHtml(detail.document.htmlContent, { agencyId: agency.id });
      bytes = await DocumentSigningService.convertHTMLToPDF(branded.html, { ...branded.pdfOptions, disableFallback: true });
    } else fail('People Operations needs to attach the document before you can review it.');
    if (employmentContract) {
      const pdf = await PDFDocument.load(bytes);
      await addContractSignatureFields(pdf, {
        employeeName: `${req.portalUser.first_name || ''} ${req.portalUser.last_name || ''}`.trim(),
        agencyName: agency.official_name || agency.name, documentName: detail.title
      });
      bytes = await pdf.save();
    }
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="employment-document.pdf"', 'Cache-Control': 'no-store' });
    res.send(Buffer.from(bytes));
  } catch (e) { next(e); }
}
