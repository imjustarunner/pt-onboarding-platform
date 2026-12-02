import { isolatePrivatePdfPage } from './privatePdfRendering.js';
import { isEmploymentContract, addContractSignatureFields, signContractField } from '../utils/contractSignatureFields.js';
import { applyDocumentAnnotations } from '../utils/pdfDocumentAnnotations.js';
import { findContractPlaceholders } from '../utils/contractPlaceholders.js';
import { loadSigningPdf } from '../utils/signingPdf.js';
import { fitPdfFieldText } from '../utils/pdfFormFields.js';
import { validateHireDocumentFields } from '../utils/hireDocumentFields.js';
import { schoolRoiCalendarDates, schoolRoiSignedTimestamp } from '../utils/schoolRoiCalendarDate.js';
import { isValidTimeZone } from '../utils/zonedWallTime.util.js';
import { PDFDocument, rgb } from 'pdf-lib';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import puppeteer from 'puppeteer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Normalize text for pdf-lib WinAnsi encoding: compose combining marks,
// strip remaining combiners, and map smart punctuation to ASCII equivalents.
const sanitizeForPdf = (text) =>
  String(text || '')
    .normalize('NFC')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019\u201A\uFFFD]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2026]/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');

function documentSigningTimeZone(options = {}, auditTrail = {}) {
  const supplied = [options?.timeZone, auditTrail?.timeZone].find(isValidTimeZone);
  return { timeZone: supplied ? String(supplied).trim() : 'UTC', suppliedTimeZone: !!supplied };
}

// Circuit-breaker: skip Puppeteer briefly after failures (not 5 minutes —
// printable packets cannot use the text fallback, so a long open circuit
// makes every school print/download fail with 503).
let _puppeteerCircuitOpen = false;
let _puppeteerLastFailure = 0;
const CIRCUIT_RESET_MS = 30 * 1000;

// One Chromium at a time. Concurrent launches (View + Print, two tabs) OOM
// Alpine Chromium and surface as Target.setDiscoverTargets / Target closed.
let _pdfWorkTail = Promise.resolve();

function enqueuePdfWork(work) {
  const run = _pdfWorkTail.then(work, work);
  _pdfWorkTail = run.then(() => undefined, () => undefined);
  return run;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function puppeteerLaunchArgs() {
  return [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--disable-accelerated-2d-canvas',
    '--no-first-run',
    '--no-zygote'
  ];
}

async function resolveChromiumExecutable() {
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/usr/lib/chromium/chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium'
  ].filter(Boolean);
  const seen = new Set();
  for (const candidate of candidates) {
    const p = String(candidate || '').trim();
    if (!p || seen.has(p)) continue;
    seen.add(p);
    try {
      await fs.stat(p);
      return p;
    } catch {
      /* try next */
    }
  }
  return null;
}

function isChromiumProtocolCrash(error) {
  const msg = String(error?.message || error || '');
  return /Target closed|setDiscoverTargets|Protocol error|Browser closed|Session closed|Connection closed/i.test(msg);
}

function pdfOptionsFrom(options = {}) {
  const pdfOptions = {
    printBackground: options.printBackground !== undefined ? options.printBackground : true,
    margin: options.margin || { top: '1in', right: '1in', bottom: '1in', left: '1in' },
    preferCSSPageSize: options.preferCSSPageSize || false,
    displayHeaderFooter: options.displayHeaderFooter === true,
    headerTemplate: options.headerTemplate || '<div></div>',
    footerTemplate: options.footerTemplate || '<div></div>',
    timeout: options.pdfTimeout || 60000
  };
  if (options.width && options.height) {
    pdfOptions.width = options.width;
    pdfOptions.height = options.height;
  } else {
    pdfOptions.format = options.format || 'Letter';
  }
  return pdfOptions;
}

class DocumentSigningService {
  /**
   * Apply tenant header/footer/watermark (no cover) for audio recording consent PDFs.
   */
  static async applyPacketBrandChromeToHtml(htmlContent, options = {}) {
    try {
      const { resolvePacketBrandChrome, packetBodyFontCss } = await import('./packetBrandChrome.service.js');
      const { buildPdfChromeTemplates } = await import('./schoolPrintablePacket.service.js');
      const Agency = (await import('../models/Agency.model.js')).default;
      const agencyId = Number(options?.agencyId || options?.branding?.agencyId || 0) || null;
      const agency = agencyId ? await Agency.findById(agencyId) : (options?.agency || null);
      const brand = await resolvePacketBrandChrome(agency || {}, { packetKind: 'office' });
      const watermark = brand?.watermarkDataUrl || null;
      const includeVersion = options?.includeVersion !== false;
      const originalStyles = [...String(htmlContent).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(match => match[1]).join('\n');
      const bodyContent = String(htmlContent).match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] || htmlContent;
      const wrapped = `<!DOCTYPE html>
<html><head><meta charset="utf-8" />
<style>
${originalStyles}
  ${packetBodyFontCss(brand)}
  body { font-family: ${brand?.bodyFontFamily || "Arial, sans-serif"} !important; margin: 0; padding: 0.25in 0; color: #111; position: relative; }
  .packet-watermark {
    position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
    width: 55%; max-width: 420px; opacity: 0.08; z-index: 0; pointer-events: none;
  }
  .packet-body { position: relative; z-index: 1; }
</style></head>
<body>
  ${watermark ? `<img class="packet-watermark" src="${watermark}" alt="" />` : ''}
  <div class="packet-body">${bodyContent}</div>
</body></html>`;
      const { headerTemplate, footerTemplate } = buildPdfChromeTemplates({ brand, includeVersion });
      return {
        html: wrapped,
        pdfOptions: {
          displayHeaderFooter: true,
          headerTemplate,
          footerTemplate,
          margin: { top: '0.75in', right: '0.5in', bottom: '0.5in', left: '0.5in' },
          printBackground: true
        }
      };
    } catch (e) {
      console.warn('[documentSigning] packet brand chrome skipped:', e?.message);
      return { html: htmlContent, pdfOptions: {} };
    }
  }

  static resolveSignatureCoords(template = {}, fieldDefinitions = null) {
    let defs = fieldDefinitions;
    if (!Array.isArray(defs)) {
      const raw = template?.field_definitions;
      if (Array.isArray(raw)) defs = raw;
      else if (typeof raw === 'string') {
        try {
          defs = JSON.parse(raw);
        } catch {
          defs = [];
        }
      } else {
        defs = [];
      }
    }

    const sigField = (defs || []).find(
      (f) => String(f?.type || '').toLowerCase() === 'signature' && f?.x != null && f?.y != null
    );
    if (sigField) {
      return {
        x: sigField.x,
        y: sigField.y,
        width: sigField.width ?? 200,
        height: sigField.height ?? 60,
        page: sigField.page ?? null
      };
    }

    return {
      x: template?.signature_x ?? null,
      y: template?.signature_y ?? null,
      width: template?.signature_width ?? 200,
      height: template?.signature_height ?? 60,
      page: template?.signature_page ?? null
    };
  }

  /**
   * Generate finalized PDF with signature and audit certificate
   */
  static async generateFinalizedPDF(
    templatePath,
    templateType,
    htmlContent,
    signatureImage,
    workflowData,
    userData,
    auditTrail,
    signatureCoords = null,
    options = {}
  ) {
    console.log(`DocumentSigningService.generateFinalizedPDF: Starting PDF generation`);
    console.log(`DocumentSigningService.generateFinalizedPDF: Template type: ${templateType}, has templatePath: ${!!templatePath}, has htmlContent: ${!!htmlContent}`);
    
    let pdfDoc;

    try {
      // Load or create base PDF
      if (templateType === 'pdf' && templatePath) {
        console.log(`DocumentSigningService.generateFinalizedPDF: Loading PDF template from ${templatePath}`);
        
        // templatePath is the GCS key (e.g., "templates/filename.pdf" or "user_documents/filename.pdf")
        const StorageService = (await import('./storage.service.js')).default;
        let cleaned = String(templatePath || '').trim();
        if (cleaned.includes('/uploads/')) {
          cleaned = cleaned.split('/uploads/').pop();
        }
        if (cleaned.startsWith('/')) cleaned = cleaned.slice(1);
        if (cleaned.startsWith('uploads/')) cleaned = cleaned.slice('uploads/'.length);

        let templateBuffer = null;
        if (cleaned.startsWith('user_documents/')) {
          const filename = cleaned.replace('user_documents/', '');
          templateBuffer = await StorageService.readUserDocument(filename);
        } else if (cleaned.startsWith('user_specific_documents/')) {
          const filename = cleaned.replace('user_specific_documents/', '');
          templateBuffer = await StorageService.readUserSpecificDocument(filename);
        } else if (cleaned.startsWith('templates/')) {
          const filename = cleaned.replace('templates/', '');
          templateBuffer = await StorageService.readTemplate(filename);
        } else {
          // Default to templates if no prefix provided
          const filename = cleaned.includes('/') ? cleaned.split('/').pop() : cleaned;
          templateBuffer = await StorageService.readTemplate(filename);
        }
        
        pdfDoc = await loadSigningPdf(templateBuffer);
        console.log(`DocumentSigningService.generateFinalizedPDF: PDF template loaded successfully`);
      } else if (templateType === 'html' && htmlContent) {
        console.log(`DocumentSigningService.generateFinalizedPDF: Converting HTML to PDF...`);
        const documentType = String(options?.documentType || options?.document_type || '').toLowerCase();
        let htmlForPdf = htmlContent;
        let convertOpts = { branding: options?.branding || null };
        if (documentType === 'audio_recording_consent' || options.hirePortalBranding) {
          const branded = await this.applyPacketBrandChromeToHtml(htmlContent, options);
          htmlForPdf = branded.html;
          convertOpts = { ...convertOpts, ...branded.pdfOptions };
        } else if (documentType === 'treatment_summary') {
          const branded = await this.applyPacketBrandChromeToHtml(htmlContent, {
            ...options,
            includeVersion: false
          });
          htmlForPdf = branded.html;
          convertOpts = { ...convertOpts, ...branded.pdfOptions };
        }
        const htmlPdf = await this.convertHTMLToPDF(htmlForPdf, { ...convertOpts, disableFallback: options.hirePortalBranding === true });
        console.log(`DocumentSigningService.generateFinalizedPDF: HTML converted to PDF, loading into PDFDocument...`);
        pdfDoc = await PDFDocument.load(htmlPdf);
        console.log(`DocumentSigningService.generateFinalizedPDF: HTML PDF loaded successfully`);
      } else {
        throw new Error(`Invalid template type (${templateType}) or missing content. templatePath: ${!!templatePath}, htmlContent: ${!!htmlContent}`);
      }

      const {
        referenceNumber = null,
        documentName = null,
        signatureOnAuditPage = false,
        omitRawAuditTrail = false,
        fieldDefinitions = [],
        fieldValues = {}
      } = options || {};

      const suppressSignatureDate =
        Array.isArray(fieldDefinitions) &&
        fieldDefinitions.some((f) => String(f?.type || '').toLowerCase() === 'date' && f?.autoToday);

      if (referenceNumber) {
        await this.addReferenceToOriginalPages(pdfDoc, referenceNumber);
      }

      // Add custom field values to the original document
      if (Array.isArray(fieldDefinitions) && fieldDefinitions.length > 0) {
        await this.addFieldValuesToPDF(pdfDoc, fieldDefinitions, fieldValues, { flattenNative: false });
      }

      // Native fields must be filled before flattening. The saved PDF is the
      // retained record and must not expose editable fields.
      if (templateType === 'pdf') pdfDoc.getForm().flatten();

      let contractLayout = null;
      if (options.employmentContract) {
        contractLayout = await addContractSignatureFields(pdfDoc, {
          employeeName: `${userData.firstName || ''} ${userData.lastName || ''}`.trim(),
          agencyName: options.contractAgencyName || '', documentName
        });
        await signContractField(pdfDoc, contractLayout, 'employee', signatureImage, {
          name: `${userData.firstName || ''} ${userData.lastName || ''}`.trim(), signedAt: auditTrail.signedAt
        });
        auditTrail.contractSignatureFields = contractLayout;
      }
      const placedEntries = await applyDocumentAnnotations(pdfDoc, options.employmentContract ? [] : (options.documentAnnotations || []), signatureImage);
      if (placedEntries.length) auditTrail.documentAnnotations = placedEntries;

      // Add signature image at fixed bottom position (original document)
      if (signatureImage && !contractLayout && !placedEntries.some(entry => entry.kind === 'signature')) {
        console.log(`DocumentSigningService.generateFinalizedPDF: Adding signature to PDF...`);
        console.log(`DocumentSigningService.generateFinalizedPDF: Signature coordinates:`, signatureCoords);
        await this.addSignatureToPDF(pdfDoc, signatureImage, signatureCoords, {
          suppressDate: suppressSignatureDate,
          signedAt: workflowData?.finalized_at || workflowData?.intent_to_sign_at || auditTrail?.signedAt || new Date(),
          timeZone: documentSigningTimeZone(options, auditTrail).timeZone
        });
        console.log(`DocumentSigningService.generateFinalizedPDF: Signature added successfully`);
      }

      // Add audit certificate page
      console.log(`DocumentSigningService.generateFinalizedPDF: Adding audit certificate page...`);
      await this.addAuditCertificatePage(pdfDoc, workflowData, userData, auditTrail, {
        referenceNumber,
        documentName,
        signatureImage: signatureOnAuditPage ? signatureImage : null,
        omitRawAuditTrail,
        timeZone: options.timeZone
      });
      console.log(`DocumentSigningService.generateFinalizedPDF: Audit certificate added successfully`);

      // Save finalized PDF
      console.log(`DocumentSigningService.generateFinalizedPDF: Saving PDF...`);
      const pdfBytes = await pdfDoc.save();
      console.log(`DocumentSigningService.generateFinalizedPDF: PDF saved successfully, size: ${pdfBytes.length} bytes`);
      return pdfBytes;
    } catch (error) {
      console.error('DocumentSigningService.generateFinalizedPDF: Error:', error);
      console.error('DocumentSigningService.generateFinalizedPDF: Error stack:', error.stack);
      throw error;
    }
  }

  /**
   * Convert HTML to PDF using Puppeteer with fallback to simple PDF generation
   */
  static failPdfRendererUnavailable(detail = '') {
    const extra = String(detail || '').trim();
    const err = new Error(
      extra
        ? `PDF rendering is unavailable (${extra}). Retry in a moment, or contact support if this keeps happening.`
        : 'PDF rendering is unavailable (no working Chromium/Puppeteer). This document requires real ' +
          'browser rendering and cannot use the plain-text fallback — set PUPPETEER_EXECUTABLE_PATH to a ' +
          'local Chrome/Chromium binary to render it in this environment.'
    );
    err.statusCode = 503;
    err.code = 'PDF_RENDERER_UNAVAILABLE';
    throw err;
  }

  static async launchPdfBrowser({ headless = 'new' } = {}) {
    const executablePath = await resolveChromiumExecutable();
    if (!executablePath) return null;
    return puppeteer.launch({
      executablePath,
      headless,
      args: puppeteerLaunchArgs(),
      timeout: 30000,
      protocolTimeout: 120000
    });
  }

  static async launchPdfBrowserResilient() {
    const attempts = [{ headless: 'new' }, { headless: 'new' }, { headless: true }];
    let lastError = null;
    for (let i = 0; i < attempts.length; i++) {
      try {
        const browser = await this.launchPdfBrowser(attempts[i]);
        if (!browser) return null;
        if (typeof browser.isConnected === 'function' && !browser.isConnected()) {
          try { await browser.close(); } catch { /* ignore */ }
          throw new Error('Chromium disconnected immediately after launch');
        }
        return browser;
      } catch (error) {
        lastError = error;
        console.warn(
          `DocumentSigningService.launchPdfBrowser: attempt ${i + 1} failed:`,
          error?.message || error
        );
        await sleep(400 * (i + 1));
      }
    }
    throw lastError || new Error('Unable to launch Chromium');
  }

  static async renderHtmlWithBrowser(browser, htmlContent, options = {}) {
    const page = await browser.newPage();
    try {
      if (options.networkIsolation === true) await isolatePrivatePdfPage(page);
      await page.setContent(htmlContent, {
        waitUntil: 'domcontentloaded',
        timeout: options.setContentTimeout || 30000
      });
      await new Promise((resolve) => setTimeout(resolve, 250));
      return await page.pdf(pdfOptionsFrom(options));
    } finally {
      try { await page.close(); } catch { /* ignore */ }
    }
  }

  static async convertHTMLToPDF(htmlContent, options = {}) {
    return enqueuePdfWork(() => this._convertHTMLToPDFLocked(htmlContent, options));
  }

  static async _convertHTMLToPDFLocked(htmlContent, options = {}) {
    const disableFallback = options.disableFallback === true;
    const failNoRender = (detail) => this.failPdfRendererUnavailable(detail);

    if (_puppeteerCircuitOpen) {
      if (Date.now() - _puppeteerLastFailure < CIRCUIT_RESET_MS) {
        console.log('DocumentSigningService.convertHTMLToPDF: circuit open — skipping Puppeteer, using fallback');
        if (disableFallback) return failNoRender('renderer recovering after a recent failure');
        return this.convertHTMLToPDFFallback(htmlContent, options);
      }
      _puppeteerCircuitOpen = false;
      console.log('DocumentSigningService.convertHTMLToPDF: circuit reset — retrying Puppeteer');
    }

    let browser;
    try {
      browser = await this.launchPdfBrowserResilient();
      if (!browser) {
        console.warn('DocumentSigningService.convertHTMLToPDF: no Chromium found — using fallback');
        _puppeteerCircuitOpen = true;
        _puppeteerLastFailure = Date.now();
        if (disableFallback) return failNoRender('no Chromium binary found');
        return this.convertHTMLToPDFFallback(htmlContent, options);
      }

      const pdf = await this.renderHtmlWithBrowser(browser, htmlContent, options);
      console.log(`DocumentSigningService.convertHTMLToPDF: PDF generated, size: ${pdf.length} bytes`);
      _puppeteerCircuitOpen = false;
      await browser.close();
      return pdf;
    } catch (error) {
      console.error('DocumentSigningService.convertHTMLToPDF: Puppeteer failed:', error.message);
      _puppeteerCircuitOpen = true;
      _puppeteerLastFailure = Date.now();
      if (browser) {
        try { await browser.close(); } catch { /* ignore */ }
      }
      if (disableFallback) return failNoRender(error.message);
      if (isChromiumProtocolCrash(error)) {
        console.warn('DocumentSigningService.convertHTMLToPDF: Chromium protocol crash — using fallback');
      }
    }

    console.warn('DocumentSigningService.convertHTMLToPDF: using fallback PDF generation');
    return this.convertHTMLToPDFFallback(htmlContent, options);
  }

  /**
   * Render several HTML documents in one Chromium process (cover + body packets).
   */
  static async convertHTMLDocumentsToPdfs(documents = [], sharedOptions = {}) {
    return enqueuePdfWork(() => this._convertHTMLDocumentsToPdfsLocked(documents, sharedOptions));
  }

  static async _convertHTMLDocumentsToPdfsLocked(documents = [], sharedOptions = {}) {
    const disableFallback = sharedOptions.disableFallback === true
      || documents.some((d) => d?.options?.disableFallback === true);
    const failNoRender = (detail) => this.failPdfRendererUnavailable(detail);

    if (_puppeteerCircuitOpen && Date.now() - _puppeteerLastFailure < CIRCUIT_RESET_MS) {
      if (disableFallback) return failNoRender('renderer recovering after a recent failure');
    } else if (_puppeteerCircuitOpen) {
      _puppeteerCircuitOpen = false;
    }

    let browser;
    try {
      browser = await this.launchPdfBrowserResilient();
      if (!browser) {
        _puppeteerCircuitOpen = true;
        _puppeteerLastFailure = Date.now();
        return failNoRender('no Chromium binary found');
      }
      const out = [];
      for (const doc of documents) {
        const html = doc?.html ?? doc?.htmlContent ?? '';
        const options = { ...sharedOptions, ...(doc?.options || {}) };
        const pdf = await this.renderHtmlWithBrowser(browser, html, options);
        out.push(pdf);
      }
      _puppeteerCircuitOpen = false;
      await browser.close();
      browser = null;
      return out;
    } catch (error) {
      console.error('DocumentSigningService.convertHTMLDocumentsToPdfs: Puppeteer failed:', error.message);
      _puppeteerCircuitOpen = true;
      _puppeteerLastFailure = Date.now();
      if (browser) {
        try { await browser.close(); } catch { /* ignore */ }
      }
      if (error?.code === 'PDF_RENDERER_UNAVAILABLE') throw error;
      return failNoRender(error.message);
    }
  }

  /**
   * Fallback method to create a simple PDF from HTML content when Puppeteer fails
   */
  static async convertHTMLToPDFFallback(htmlContent, options = {}) {
    console.log('DocumentSigningService.convertHTMLToPDFFallback: Creating styled PDF fallback from HTML...');

    const decodeEntities = (input) =>
      String(input || '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&#39;/g, "'")
        .replace(/&quot;/gi, '"');

    const stripTags = (input) =>
      decodeEntities(String(input || '').replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();

    const raw = String(htmlContent || '')
      .replace(/<head[^>]*>[\s\S]*?<\/head>/gi, '')
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');

    const titleMatch = raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const title = sanitizeForPdf(stripTags(titleMatch?.[1])) || 'Document';

    const HEADING_SENTINEL = 'HDNG__:';
    const normalizedText = raw
      .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_, inner) => `\n${HEADING_SENTINEL}${stripTags(inner)}\n`)
      .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_, inner) => `\n${HEADING_SENTINEL}${stripTags(inner)}\n`)
      .replace(/<li[^>]*>/gi, '\n- ')
      .replace(/<\/li>/gi, '\n')
      .replace(/<\/(h1|p|div|ul|ol)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n');
    const tagStripped = normalizedText.replace(/<[^>]+>/g, ' ');
    const lines = tagStripped
      .split('\n')
      .map((s) => {
        const decoded = decodeEntities(s).replace(/\s+/g, ' ').trim();
        if (decoded.startsWith(HEADING_SENTINEL)) {
          return HEADING_SENTINEL + sanitizeForPdf(decoded.slice(HEADING_SENTINEL.length).trim());
        }
        return sanitizeForPdf(decoded);
      })
      .filter(Boolean)
      .filter((line) => line !== title)
      .filter((line) => line !== `${HEADING_SENTINEL}${title}`)
      .filter((line) => !/^school staff signature$/i.test(line))
      .filter((line) => !/^signature:?$/i.test(line))
      .filter((line) => !/^date$/i.test(line))
      .filter((line) => !/^-?\s*signature:?\s*$/i.test(line));

    const pdfDoc = await PDFDocument.create();
    const helvetica = await pdfDoc.embedFont('Helvetica');
    const helveticaBold = await pdfDoc.embedFont('Helvetica-Bold');
    const pageWidth = 612;
    const pageHeight = 792;
    const margin = 54;
    const maxWidth = pageWidth - (margin * 2);
    const minYForContent = 210;
    const brandGreen = rgb(0.10, 0.43, 0.31);
    const softPanel = rgb(0.95, 0.98, 0.97);
    const branding = options?.branding && typeof options.branding === 'object' ? options.branding : {};
    const schoolName = sanitizeForPdf(branding.schoolName);
    const agencyName = sanitizeForPdf(branding.agencyName);

    const normalizeStorageKey = (value) => {
      let rawValue = String(value || '').trim();
      if (!rawValue) return '';
      try {
        if (/^https?:\/\//i.test(rawValue)) {
          const parsed = new URL(rawValue);
          rawValue = parsed.pathname || '';
        }
      } catch {
        // ignore URL parse errors
      }
      rawValue = rawValue.replace(/^\/+/, '');
      if (rawValue.startsWith('uploads/')) return rawValue;
      if (rawValue.startsWith('logos/')) return `uploads/${rawValue}`;
      if (!rawValue.includes('/')) return `uploads/logos/${rawValue}`;
      return rawValue;
    };

    const readLogoByKey = async (logoValue) => {
      const rawLogo = String(logoValue || '').trim();
      if (!rawLogo) return null;

      const embedFromBytes = async (bytes) => {
        try {
          return await pdfDoc.embedPng(bytes);
        } catch {
          return await pdfDoc.embedJpg(bytes);
        }
      };

      // If logo is an absolute URL (common in existing org records), fetch bytes directly.
      if (/^https?:\/\//i.test(rawLogo)) {
        try {
          const axiosMod = await import('axios');
          const axios = axiosMod.default || axiosMod;
          const response = await axios.get(rawLogo, {
            responseType: 'arraybuffer',
            timeout: 12000,
            maxRedirects: 5
          });
          const bytes = Buffer.from(response.data);
          return await embedFromBytes(bytes);
        } catch {
          // Continue to storage-key fallback normalization below.
        }
      }

      const key = normalizeStorageKey(rawLogo);
      if (!key) return null;
      try {
        const StorageService = (await import('./storage.service.js')).default;
        const buffer = await StorageService.readObject(key);
        return await embedFromBytes(buffer);
      } catch (storageErr) {
        // Development fallback: if object storage is unavailable, try local backend/uploads path.
        try {
          if (String(process.env.NODE_ENV || '').toLowerCase() !== 'development') return null;
          let rel = String(key || '').replace(/^\/+/, '');
          if (rel.startsWith('uploads/')) rel = rel.substring('uploads/'.length);
          const localPath = path.resolve(__dirname, '../../uploads', rel);
          const imageBytes = await fs.readFile(localPath);
          return await embedFromBytes(imageBytes);
        } catch {
          // ignore; this remains best-effort branding only
        }
        console.warn('DocumentSigningService.convertHTMLToPDFFallback: logo read failed:', storageErr?.message || storageErr);
        return null;
      }
    };

    const [schoolLogoImage, agencyLogoImage] = await Promise.all([
      readLogoByKey(branding.schoolLogoKey),
      readLogoByKey(branding.agencyLogoKey)
    ]);

    let page = pdfDoc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - margin;

    const drawHeader = async () => {
      page.drawRectangle({
        x: margin,
        y: y - 58,
        width: maxWidth,
        height: 52,
        color: softPanel
      });
      const titleStartX = margin + 12;
      const headerSubtitle = (schoolName && agencyName)
        ? `${schoolName} · ${agencyName}`
        : schoolName || agencyName || 'Signed Document';
      page.drawText(sanitizeForPdf(headerSubtitle), {
        x: titleStartX,
        y: y - 28,
        size: 10,
        font: helvetica,
        color: rgb(0.30, 0.30, 0.30)
      });

      const logoY = y - 44;
      const logoHeight = 22;
      const logoMinWidth = 30;
      const logoMaxWidth = 78;
      const logoGap = 8;
      let logoCursorX = margin + maxWidth - 12;

      const drawHeaderLogo = (img) => {
        if (!img) return;
        const ratio = img.height ? (img.width / img.height) : 2.5;
        const logoWidth = Math.max(logoMinWidth, Math.min(logoMaxWidth, logoHeight * ratio));
        const logoX = logoCursorX - logoWidth;

        page.drawRectangle({
          x: logoX - 3,
          y: logoY - 2,
          width: logoWidth + 6,
          height: logoHeight + 4,
          color: rgb(1, 1, 1),
          borderColor: rgb(0.86, 0.88, 0.90),
          borderWidth: 0.8
        });

        page.drawImage(img, {
          x: logoX,
          y: logoY,
          width: logoWidth,
          height: logoHeight
        });

        logoCursorX = logoX - logoGap;
      };

      // Render logos in the top-right corner for cleaner layout.
      drawHeaderLogo(schoolLogoImage);
      drawHeaderLogo(agencyLogoImage);

      if (!schoolLogoImage && !agencyLogoImage) {
        page.drawText('ITSCO', {
          x: margin + maxWidth - 44,
          y: y - 28,
          size: 11,
          font: helveticaBold,
          color: brandGreen
        });
      }
      y -= 78;
      page.drawText(title, {
        x: margin,
        y,
        size: 21,
        font: helveticaBold,
        color: rgb(0.05, 0.10, 0.18)
      });
      y -= 22;
      page.drawText(`Prepared on ${new Date().toISOString().slice(0, 10)}`, {
        x: margin,
        y,
        size: 10,
        font: helvetica,
        color: rgb(0.37, 0.37, 0.37)
      });
      y -= 14;
      if (schoolName || agencyName) {
        const contextText = [
          schoolName ? `School: ${schoolName}` : '',
          agencyName ? `Agency: ${agencyName}` : ''
        ].filter(Boolean).join('   |   ');
        if (contextText) {
          page.drawText(contextText, {
            x: margin,
            y,
            size: 10,
            font: helvetica,
            color: rgb(0.25, 0.25, 0.25)
          });
          y -= 16;
        }
      } else {
        y -= 4;
      }
      page.drawLine({
        start: { x: margin, y },
        end: { x: margin + maxWidth, y },
        thickness: 1,
        color: rgb(0.84, 0.87, 0.89)
      });
      y -= 16;
    };

    const wrapLine = (text, font, size, width) => {
      const words = String(text || '').split(' ').filter(Boolean);
      const out = [];
      let current = '';
      for (const word of words) {
        const probe = current ? `${current} ${word}` : word;
        if (font.widthOfTextAtSize(probe, size) <= width) {
          current = probe;
        } else {
          if (current) out.push(current);
          current = word;
        }
      }
      if (current) out.push(current);
      return out.length ? out : [''];
    };

    const addPage = async () => {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
      await drawHeader();
    };

    await drawHeader();

    const fontSize = 11;
    const lineHeight = 15;
    for (const line of lines) {
      const isHeading = line.startsWith(HEADING_SENTINEL);
      const isBullet = line.startsWith('- ');
      const displayText = isHeading ? line.slice(HEADING_SENTINEL.length).trim() : (isBullet ? line.slice(2).trim() : line);
      const lineFont = isHeading ? helveticaBold : helvetica;
      const lineSize = isHeading ? fontSize + 1 : fontSize;
      const lineX = isBullet ? margin + 18 : margin;
      const wrapWidth = isBullet ? maxWidth - 18 : maxWidth;
      const wrapped = wrapLine(displayText, lineFont, lineSize, wrapWidth);

      if (isHeading) {
        y -= 10;
        if (y - (wrapped.length * lineHeight) - 4 < minYForContent) {
          await addPage();
        }
        page.drawLine({
          start: { x: margin, y: y + 6 },
          end: { x: margin + maxWidth, y: y + 6 },
          thickness: 0.5,
          color: rgb(0.84, 0.87, 0.89)
        });
      }

      if (y - (wrapped.length * lineHeight) < minYForContent) {
        await addPage();
      }

      if (isBullet) {
        page.drawText('-', {
          x: margin + 6,
          y,
          size: fontSize,
          font: helveticaBold,
          color: brandGreen
        });
      }

      wrapped.forEach((w, idx) => {
        page.drawText(w, {
          x: lineX,
          y: y - (idx * lineHeight),
          size: lineSize,
          font: lineFont,
          color: isHeading ? rgb(0.05, 0.10, 0.18) : rgb(0.10, 0.10, 0.10)
        });
      });
      y -= (wrapped.length * lineHeight) + (isHeading ? 6 : 5);
    }

    const sigWidth = 240;
    const sigX = (pageWidth - sigWidth) / 2;
    const sigY = 144;
    page.drawText('Signature:', {
      x: sigX - 86,
      y: sigY + 10,
      size: 10,
      font: helvetica,
      color: rgb(0.25, 0.25, 0.25)
    });
    page.drawLine({
      start: { x: sigX - 2, y: sigY - 2 },
      end: { x: sigX + sigWidth + 2, y: sigY - 2 },
      thickness: 1,
      color: rgb(0.55, 0.55, 0.55)
    });

    const pdfBytes = await pdfDoc.save();
    console.log(`DocumentSigningService.convertHTMLToPDFFallback: PDF created successfully, size: ${pdfBytes.length} bytes`);
    return pdfBytes;
  }

  /**
   * Add signature image to PDF at specified position or fixed bottom position
   * @param {PDFDocument} pdfDoc - The PDF document
   * @param {string} signatureImageBase64 - Base64 encoded signature image
   * @param {Object|null} coords - Signature coordinates {x, y, width, height, page} or null for default
   */
  static async addSignatureToPDF(pdfDoc, signatureImageBase64, coords = null, options = {}) {
    try {
      // Remove data URL prefix if present
      const base64Data = signatureImageBase64.replace(/^data:image\/\w+;base64,/, '');
      const imageBytes = Buffer.from(base64Data, 'base64');
      
      // Embed image
      let signatureImage;
      try {
        signatureImage = await pdfDoc.embedPng(imageBytes);
      } catch (e) {
        // Try as JPEG if PNG fails
        signatureImage = await pdfDoc.embedJpg(imageBytes);
      }

      const pages = pdfDoc.getPages();
      
      // Determine which page to use
      let targetPage;
      if (coords && coords.page !== null && coords.page !== undefined) {
        // Use specified page (1-indexed, convert to 0-indexed)
        const pageIndex = Math.max(0, Math.min(coords.page - 1, pages.length - 1));
        targetPage = pages[pageIndex];
      } else {
        // Default to last page
        targetPage = pages[pages.length - 1];
      }
      
      const { width, height } = targetPage.getSize();

      // Use provided coordinates or default to fixed bottom position (2 inches from bottom, centered)
      let signatureX, signatureY, signatureWidth, signatureHeight;
      
      if (coords && coords.x !== null && coords.y !== null && coords.width !== null && coords.height !== null) {
        // Use provided coordinates
        signatureX = parseFloat(coords.x) || 0;
        signatureY = parseFloat(coords.y) || 0;
        signatureWidth = parseFloat(coords.width) || 200;
        signatureHeight = parseFloat(coords.height) || 60;
        console.log(`DocumentSigningService.addSignatureToPDF: Using provided coordinates: x=${signatureX}, y=${signatureY}, width=${signatureWidth}, height=${signatureHeight}, page=${coords.page || 'last'}`);
        console.log(`DocumentSigningService.addSignatureToPDF: Page size: width=${width}, height=${height}`);
        console.log(`DocumentSigningService.addSignatureToPDF: Signature will be placed at bottom-left corner (${signatureX}, ${signatureY})`);
      } else {
        // Default position: 2 inches from bottom, centered
        signatureWidth = 200;
        signatureHeight = 60;
        signatureX = (width - signatureWidth) / 2;
        signatureY = 144; // 2 inches from bottom (72 points per inch)
        console.log(`DocumentSigningService.addSignatureToPDF: Using default position: x=${signatureX}, y=${signatureY}, width=${signatureWidth}, height=${signatureHeight}`);
      }

      targetPage.drawImage(signatureImage, {
        x: signatureX,
        y: signatureY,
        width: signatureWidth,
        height: signatureHeight
      });

      if (!options?.suppressDate) {
        // Add date near signature (default: to the right, fallback below)
        try {
          const { timeZone } = documentSigningTimeZone(options);
          const dateText = schoolRoiCalendarDates(options?.signedAt || new Date(), timeZone).effectiveDate;
          const font = await pdfDoc.embedFont('Helvetica');
          const fontSize = 10;
          const dateWidth = font.widthOfTextAtSize(dateText, fontSize);
          let dateX = signatureX + signatureWidth + 8;
          let dateY = signatureY + (signatureHeight / 2) - (fontSize / 2);

          if (dateX + dateWidth > width - 36) {
            dateX = signatureX;
            dateY = signatureY - 14;
          }
          if (dateY < 12) {
            dateY = signatureY + signatureHeight + 6;
          }

          targetPage.drawText(dateText, {
            x: dateX,
            y: dateY,
            size: fontSize,
            font,
            color: rgb(0, 0, 0)
          });
        } catch (e) {
          console.warn('Failed to render signature date:', e);
        }
      }

      // Do not auto-draw signature labels here; templates/fallback layout own this.
    } catch (error) {
      console.error('Error adding signature to PDF:', error);
      throw error;
    }
  }

  /**
   * Add a reference number to all original pages (before audit page is appended).
   */
  static async addReferenceToOriginalPages(pdfDoc, referenceNumber) {
    if (!referenceNumber) return;
    const pages = pdfDoc.getPages();
    const font = await pdfDoc.embedFont('Helvetica');
    const fontSize = 9;
    const text = `Ref: ${referenceNumber}`;

    pages.forEach((page) => {
      const { width, height } = page.getSize();
      const textWidth = font.widthOfTextAtSize(text, fontSize);
      const x = Math.max(36, width - textWidth - 36);
      const y = height - 24;
      page.drawText(text, {
        x,
        y,
        size: fontSize,
        font,
        color: rgb(0.35, 0.35, 0.35)
      });
    });
  }

  /**
   * Render custom field values onto the PDF.
   */
  static async addFieldValuesToPDF(pdfDoc, fieldDefinitions = [], fieldValues = {}, { flattenNative = true } = {}) {
    if (!Array.isArray(fieldDefinitions) || fieldDefinitions.length === 0) return;
    const pages = pdfDoc.getPages();
    const font = await pdfDoc.embedFont('Helvetica');
    let hasNativeFields = false;
    const isFieldVisible = (def) => {
      const showIf = def?.showIf;
      if (!showIf || !showIf.fieldId) return true;
      const actual = fieldValues[showIf.fieldId];
      const expected = showIf.equals;
      if (Array.isArray(expected)) {
        return expected.map(String).includes(String(actual));
      }
      if (expected === '' || expected === null || expected === undefined) {
        return Boolean(actual);
      }
      return String(actual ?? '') === String(expected ?? '');
    };

    for (const def of fieldDefinitions) {
      if (!isFieldVisible(def)) continue;
      if (!def) continue;
      if (String(def.type || '').toLowerCase() === 'signature') continue;
      if (def.type !== 'radio' && (def.x === null || def.y === null)) continue;
      const pageIndex = def.page ? Math.max(0, Math.min(def.page - 1, pages.length - 1)) : pages.length - 1;
      const page = pages[pageIndex];

      let value = fieldValues[def.id];
      if ((value === null || value === undefined || String(value).trim() === '') && def.type === 'date' && def.autoToday) {
        value = new Date().toISOString().slice(0, 10);
      }
      if (def.type === 'date' && def.autoToday && def.dateFormat === 'MM/DD/YYYY') value = new Date().toLocaleDateString('en-US', { timeZone: 'America/Denver' });
      if (def.nativeFieldName) {
        const field = pdfDoc.getForm().getField(def.nativeFieldName);
        hasNativeFields = true;
        if (def.type === 'radio') {
          if (value) field.select(String(value));
        } else if (def.type === 'checkbox') {
          if ([true, 1, '1', 'true', 'yes', 'on', 'checked'].includes(value)) field.check(); else field.uncheck();
        } else if (def.type === 'select') { if (value) field.select(String(value)); }
        else { field.setText(sanitizeForPdf(String(value ?? ''))); field.setFontSize(0); }
        continue;
      }
      if (def.type === 'checkbox') {
        const truthy = value === true || value === 'true' || value === '1' || value === 1 || value === 'yes' || value === 'on' || value === 'checked';
        if (!truthy) continue;
        const mark = 'X';
        const boxWidth = Number(def.width) || 20;
        const boxHeight = Number(def.height) || 20;
        const markSize = Math.min(14, Math.max(10, boxHeight - 4));
        const textWidth = font.widthOfTextAtSize(mark, markSize);
        const textX = Number(def.x) + (boxWidth - textWidth) / 2;
        const textY = Number(def.y) + (boxHeight - markSize) / 2 + 1;
        page.drawText(mark, {
          x: textX,
          y: textY,
          size: markSize,
          font,
          color: rgb(0, 0, 0)
        });
        continue;
      }

      if (def.type === 'radio') {
        if (value === null || value === undefined || String(value).trim() === '') continue;
        const options = Array.isArray(def.options) ? def.options : [];
        const selected = options.find(
          (opt) => String(opt.value ?? opt.label ?? '') === String(value)
        );
        if (!selected || selected.x === null || selected.y === null) continue;
        const mark = 'X';
        const boxWidth = Number(selected.width ?? def.width) || 20;
        const boxHeight = Number(selected.height ?? def.height) || 20;
        const markSize = Math.min(14, Math.max(10, boxHeight - 4));
        const textWidth = font.widthOfTextAtSize(mark, markSize);
        const textX = Number(selected.x) + (boxWidth - textWidth) / 2;
        const textY = Number(selected.y) + (boxHeight - markSize) / 2 + 1;
        const optPageIndex = selected.page
          ? Math.max(0, Math.min(selected.page - 1, pages.length - 1))
          : pageIndex;
        const targetPage = pages[optPageIndex];
        targetPage.drawText(mark, {
          x: textX,
          y: textY,
          size: markSize,
          font,
          color: rgb(0, 0, 0)
        });
        continue;
      }

      if (value === null || value === undefined || String(value).trim() === '') continue;

      let text = String(value);
      if (def.type === 'select') {
        const options = Array.isArray(def.options) ? def.options : [];
        const selected = options.find(
          (opt) => String(opt.value ?? opt.label ?? '') === String(value)
        );
        if (selected?.label) text = selected.label;
      }
      const boxWidth = Number(def.width) || 120;
      const boxHeight = Number(def.height) || 24;
      const fitted = fitPdfFieldText(sanitizeForPdf(text), font, Math.max(1, boxWidth - 4), Math.max(1, boxHeight - 4), Number(def.fontSize) || 12);
      page.drawText(fitted.text, {
        x: Number(def.x) + 2, y: Number(def.y) + boxHeight - 2 - fitted.size,
        size: fitted.size, lineHeight: fitted.lineHeight, font, color: rgb(0, 0, 0)
      });
    }
    if (flattenNative && hasNativeFields) pdfDoc.getForm().flatten();
  }

  /**
   * Add ESIGN Act compliant audit certificate page
   */
  static async addAuditCertificatePage(pdfDoc, workflowData, userData, auditTrail, options = {}) {
    const { referenceNumber = null, documentName = null, signatureImage = null, omitRawAuditTrail = false } = options || {};
    // Only server-supplied document/audit context determines the certificate zone.
    // A signer's device/preferred zone must not change the agency's signing day.
    const { timeZone, suppliedTimeZone } = documentSigningTimeZone(options, auditTrail);
    const signedTimestamp = value => schoolRoiSignedTimestamp(value, timeZone);
    const page = pdfDoc.addPage([612, 792]); // Letter size
    const { width, height } = page.getSize();

    let y = height - 72; // Start from top with 1 inch margin

    // Title
    const helveticaBold = await pdfDoc.embedFont('Helvetica-Bold');
    page.drawText('Electronic Signature Certificate', {
      x: 72,
      y,
      size: 18,
      color: rgb(0, 0, 0),
      font: helveticaBold
    });
    y -= 40;

    // ESIGN Act Compliance Statement
    page.drawText('ESIGN Act Compliance Statement', {
      x: 72,
      y,
      size: 14,
      color: rgb(0, 0, 0),
      font: helveticaBold
    });
    y -= 30;

    const complianceText = `This document was electronically signed in compliance with the Electronic Signatures in Global and National Commerce Act (ESIGN Act), 15 U.S.C. § 7001 et seq. The signer has consented to conduct this transaction electronically and has been provided with the required disclosures.`;
    
    page.drawText(complianceText, {
      x: 72,
      y,
      size: 10,
      color: rgb(0, 0, 0),
      maxWidth: width - 144,
      lineHeight: 14
    });
    y -= 80;

    // Document Details
    page.drawText('Document Details', {
      x: 72,
      y,
      size: 14,
      color: rgb(0, 0, 0),
      font: helveticaBold
    });
    y -= 30;

    if (documentName) {
      page.drawText(`Document Name: ${sanitizeForPdf(documentName)}`, {
        x: 72,
        y,
        size: 10,
        color: rgb(0, 0, 0)
      });
      y -= 20;
    }

    if (referenceNumber) {
      page.drawText(`Document Reference: ${referenceNumber}`, {
        x: 72,
        y,
        size: 10,
        color: rgb(0, 0, 0)
      });
      y -= 20;
    }

    y -= 10;

    // Signer Information
    page.drawText('Signer Information', {
      x: 72,
      y,
      size: 14,
      color: rgb(0, 0, 0),
      font: helveticaBold
    });
    y -= 30;

    const signerInfo = [
      `Name: ${sanitizeForPdf(`${userData.firstName} ${userData.lastName}`)}`,
      `Email: ${sanitizeForPdf(userData.email)}`,
      `User ID: ${userData.userId}`
    ];
    if (auditTrail?.signerRole) {
      signerInfo.push(`Signer Role: ${sanitizeForPdf(auditTrail.signerRole)}`);
    }
    if (auditTrail?.clientName) {
      signerInfo.push(`Associated Client: ${sanitizeForPdf(auditTrail.clientName)}`);
    }

    signerInfo.forEach(line => {
      page.drawText(line, {
        x: 72,
        y,
        size: 10,
        color: rgb(0, 0, 0)
      });
      y -= 20;
    });

    y -= 20;

    // Timestamps
    page.drawText('Signature Timeline', {
      x: 72,
      y,
      size: 14,
      color: rgb(0, 0, 0),
      font: helveticaBold
    });
    y -= 30;

    page.drawText(`Time Zone: ${timeZone}${suppliedTimeZone ? '' : ' (fallback; no valid agency time zone supplied)'}`, {
      x: 72,
      y,
      size: 10,
      color: rgb(0, 0, 0)
    });
    y -= 20;

    if (workflowData.consent_given_at) {
      page.drawText(`Consent Given: ${signedTimestamp(workflowData.consent_given_at)}`, {
        x: 72,
        y,
        size: 10,
        color: rgb(0, 0, 0)
      });
      y -= 20;
    }

    if (workflowData.intent_to_sign_at) {
      page.drawText(`Intent to Sign: ${signedTimestamp(workflowData.intent_to_sign_at)}`, {
        x: 72,
        y,
        size: 10,
        color: rgb(0, 0, 0)
      });
      y -= 20;
    }

    if (workflowData.identity_verified_at) {
      page.drawText(`Identity Verified: ${signedTimestamp(workflowData.identity_verified_at)}`, {
        x: 72,
        y,
        size: 10,
        color: rgb(0, 0, 0)
      });
      y -= 20;
    }

    if (workflowData.finalized_at) {
      page.drawText(`Document Finalized: ${signedTimestamp(workflowData.finalized_at)}`, {
        x: 72,
        y,
        size: 10,
        color: rgb(0, 0, 0)
      });
      y -= 20;
    }

    y -= 20;

    // IP Addresses and User Agents
    if (workflowData.consent_ip || workflowData.intent_ip) {
      page.drawText('Network Information', {
        x: 72,
        y,
        size: 14,
        color: rgb(0, 0, 0),
        font: helveticaBold
      });
      y -= 30;

      if (workflowData.consent_ip) {
        page.drawText(`Consent IP: ${workflowData.consent_ip}`, {
          x: 72,
          y,
          size: 10,
          color: rgb(0, 0, 0)
        });
        y -= 20;
      }

      if (workflowData.intent_ip) {
        page.drawText(`Intent IP: ${workflowData.intent_ip}`, {
          x: 72,
          y,
          size: 10,
          color: rgb(0, 0, 0)
        });
        y -= 20;
      }
    }

    y -= 20;

    // Audit Trail Summary. Family copies keep the certificate above; the JSON stays in stored audit data.
    if (auditTrail && !omitRawAuditTrail) {
      page.drawText('Audit Trail', {
        x: 72,
        y,
        size: 14,
        color: rgb(0, 0, 0),
        font: helveticaBold
      });
      y -= 30;

      const auditText = JSON.stringify(auditTrail, null, 2);
      const lines = auditText.split('\n');
      const lineHeight = 10;
      const minY = signatureImage ? 170 : 90;
      for (const line of lines) {
        if (y <= minY) {
          page.drawText('... (audit trail truncated)', {
            x: 72,
            y,
            size: 8,
            color: rgb(0.4, 0.4, 0.4)
          });
          break;
        }
        page.drawText(sanitizeForPdf(line), {
          x: 72,
          y,
          size: 8,
          color: rgb(0, 0, 0)
        });
        y -= lineHeight;
      }
    }

    // Signature on audit page (optional)
    if (signatureImage) {
      try {
        const base64Data = signatureImage.replace(/^data:image\/\w+;base64,/, '');
        const imageBytes = Buffer.from(base64Data, 'base64');
        let embedded;
        try {
          embedded = await pdfDoc.embedPng(imageBytes);
        } catch (e) {
          embedded = await pdfDoc.embedJpg(imageBytes);
        }
        const sigWidth = 200;
        const sigHeight = 60;
        const sigX = 72;
        const sigY = 90;
        page.drawText('Signature:', {
          x: sigX,
          y: sigY + sigHeight + 10,
          size: 10,
          color: rgb(0, 0, 0)
        });
        page.drawImage(embedded, {
          x: sigX,
          y: sigY,
          width: sigWidth,
          height: sigHeight
        });
      } catch (e) {
        console.error('Failed to render signature on audit page:', e);
      }
    }
  }

  /**
   * Add an admin countersignature to the audit page.
   */
  static async addAdminSignatureToAuditPage(pdfDoc, signatureImageBase64, adminData = {}) {
    if (!signatureImageBase64) return;
    const pages = pdfDoc.getPages();
    if (!pages.length) return;
    const page = pages[pages.length - 1];
    const { width } = page.getSize();

    const base64Data = signatureImageBase64.replace(/^data:image\/\w+;base64,/, '');
    const imageBytes = Buffer.from(base64Data, 'base64');
    let signatureImage;
    try {
      signatureImage = await pdfDoc.embedPng(imageBytes);
    } catch (e) {
      signatureImage = await pdfDoc.embedJpg(imageBytes);
    }

    const sigWidth = 180;
    const sigHeight = 50;
    const sigX = width - sigWidth - 72;
    const sigY = 90;

    const font = await pdfDoc.embedFont('Helvetica');
    page.drawText('Admin Counter-Signature', {
      x: sigX,
      y: sigY + sigHeight + 12,
      size: 10,
      font,
      color: rgb(0, 0, 0)
    });
    if (adminData?.name) {
      page.drawText(sanitizeForPdf(adminData.name), {
        x: sigX,
        y: sigY + sigHeight + 2,
        size: 9,
        font,
        color: rgb(0.2, 0.2, 0.2)
      });
    }

    page.drawImage(signatureImage, {
      x: sigX,
      y: sigY,
      width: sigWidth,
      height: sigHeight
    });
  }

  /**
   * Calculate SHA-256 hash of PDF
   */
  static calculatePDFHash(pdfBytes) {
    return crypto.createHash('sha256').update(pdfBytes).digest('hex');
  }

  /**
   * Verify PDF integrity by recalculating hash from file path
   */
  static async verifyPDFIntegrity(filePath, storedHash) {
    const fileBuffer = await fs.readFile(filePath);
    return this.verifyPDFIntegrityFromBuffer(fileBuffer, storedHash);
  }

  /**
   * Verify PDF integrity by recalculating hash from buffer
   */
  static verifyPDFIntegrityFromBuffer(fileBuffer, storedHash) {
    const calculatedHash = this.calculatePDFHash(fileBuffer);
    return {
      isValid: calculatedHash === storedHash,
      storedHash,
      calculatedHash
    };
  }

  /**
   * Sign a document task from a non-authenticated context (e.g. prehire portal).
   * Creates signed_documents + workflow records if the portal consent/intent path
   * only wrote to tasks.audit_trail (which does not create those rows).
   */
  static async signTask({
    taskId,
    userId,
    signerName,
    signatureData,
    fieldValues = {},
    documentAnnotations = [],
    context = 'prehire_portal',
    ipAddress = null,
    userAgent = null
  }) {
    if (!taskId || !userId || !signatureData) {
      const err = new Error('taskId, userId, and signatureData are required');
      err.statusCode = 400;
      throw err;
    }

    const pool = (await import('../config/database.js')).default;
    const SignedDocument = (await import('../models/SignedDocument.model.js')).default;
    const DocumentSignatureWorkflow = (await import('../models/DocumentSignatureWorkflow.model.js')).default;
    const DocumentTemplate = (await import('../models/DocumentTemplate.model.js')).default;
    const UserSpecificDocument = (await import('../models/UserSpecificDocument.model.js')).default;
    const User = (await import('../models/User.model.js')).default;
    const StorageService = (await import('./storage.service.js')).default;

    const [taskRows] = await pool.execute(
      `SELECT t.*, dt.name AS template_name, dt.html_content, dt.field_definitions,
              dt.template_type, dt.file_path, dt.version AS template_version,
              dt.signature_x, dt.signature_y, dt.signature_width, dt.signature_height, dt.signature_page
       FROM tasks t
       LEFT JOIN document_templates dt ON dt.id = t.reference_id
       WHERE t.id = ? AND t.assigned_to_user_id = ?
       LIMIT 1`,
      [taskId, userId]
    );
    if (!taskRows.length) {
      const err = new Error('Document task not found');
      err.statusCode = 404;
      throw err;
    }
    const task = taskRows[0];
    const {requireEmployeeCompensationSignatureAccess} = await import('./employeeCompensationSigning.service.js');
    await requireEmployeeCompensationSignatureAccess(task, {id:userId}, {db:pool});
    if (!task.reference_id) {
      const err = new Error('Task has no document template');
      err.statusCode = 400;
      throw err;
    }

    // Idempotent: already finalized
    let signedDoc = await SignedDocument.findByTask(taskId);
    if (signedDoc && String(signedDoc.signed_pdf_path || '').trim()) {
      return { alreadyFinalized: true, signedDocument: signedDoc };
    }

    let taskMeta = {};
    try {
      taskMeta = typeof task.metadata === 'string' ? JSON.parse(task.metadata || '{}') : (task.metadata || {});
    } catch {
      taskMeta = {};
    }

    const userSpecificDocument = await UserSpecificDocument.findByTask(taskId)
      || ((taskMeta.contractGeneration || taskMeta.autoFromSendPreHire)
        ? await UserSpecificDocument.findById(task.reference_id)
        : null);

    let template = null;
    if (!userSpecificDocument) {
      template = await DocumentTemplate.findById(task.reference_id);
      if (!template) {
        const err = new Error('Document template not found');
        err.statusCode = 404;
        throw err;
      }
    }

    if ((taskMeta.contractGeneration || taskMeta.employmentContract || taskMeta.autoFromSendPreHire)
      && findContractPlaceholders((userSpecificDocument || template)?.html_content).length) {
      throw Object.assign(new Error('People Operations needs to regenerate this employment agreement with completed details before you can sign it.'), { status: 409, statusCode: 409 });
    }

    const user = await User.findById(userId);
    if (!user) {
      const err = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }

    // Parse portal consent/intent from tasks.audit_trail if present
    let taskAudit = {};
    try {
      taskAudit = typeof task.audit_trail === 'string'
        ? JSON.parse(task.audit_trail || '{}')
        : (task.audit_trail || {});
    } catch {
      taskAudit = {};
    }

    if (!signedDoc) {
      signedDoc = await SignedDocument.create({
        documentTemplateId: template?.id || null,
        templateVersion: template?.version || task.template_version || 1,
        userId,
        taskId,
        userSpecificDocumentId: userSpecificDocument?.id || null,
        signedPdfPath: null,
        pdfHash: null,
        ipAddress,
        userAgent,
        auditTrail: {
          context,
          portalConsent: taskAudit.portalConsent || null,
          portalIntent: taskAudit.portalIntent || null,
          userSpecificDocumentId: userSpecificDocument?.id || null
        }
      });
    }

    let workflow = await DocumentSignatureWorkflow.findBySignedDocument(signedDoc.id);
    if (!workflow) {
      workflow = await DocumentSignatureWorkflow.create(signedDoc.id);
    }
    if (!workflow.consent_given_at) {
      await DocumentSignatureWorkflow.recordConsent(signedDoc.id, ipAddress, userAgent || `via:${context}`);
    }
    if (!workflow.intent_to_sign_at) {
      await DocumentSignatureWorkflow.recordIntent(signedDoc.id, ipAddress, userAgent || `via:${context}`);
    }
    await DocumentSignatureWorkflow.recordIdentityVerification(signedDoc.id);
    workflow = await DocumentSignatureWorkflow.findBySignedDocument(signedDoc.id);

    const source = userSpecificDocument || template;
    const templateType = source.template_type || (userSpecificDocument ? 'html' : null);
    const htmlContent = templateType === 'html' ? (source.html_content || null) : null;
    const templatePath = templateType === 'pdf' ? (source.file_path || null) : null;

    let fieldDefinitions = [];
    try {
      const raw = source.field_definitions;
      fieldDefinitions = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : [];
      if (!Array.isArray(fieldDefinitions)) fieldDefinitions = [];
    } catch {
      fieldDefinitions = [];
    }

    if (context === 'prehire_portal' && htmlContent && /\{\{\s*[A-Za-z0-9_]+\s*\}\}/.test(htmlContent)) {
      throw Object.assign(new Error('People Operations must regenerate this document with completed details before signing.'), { statusCode: 409 });
    }
    if (context === 'prehire_portal' && templatePath && !fieldDefinitions.length) {
      const { detectPdfFormFields } = await import('../utils/pdfFormFields.js');
      fieldDefinitions = await detectPdfFormFields(await StorageService.readObject(templatePath));
    }
    if (context === 'prehire_portal') validateHireDocumentFields(fieldDefinitions, fieldValues);
    const signatureCoords = this.resolveSignatureCoords(source, fieldDefinitions);
    const documentName = source.name || task.title || 'Document';
    const referenceNumber = `DOC-${signedDoc.id}-${Date.now().toString(36).toUpperCase()}`;
    const nameParts = String(signerName || `${user.first_name || ''} ${user.last_name || ''}`).trim().split(/\s+/);
    const signerInfo = {
      firstName: nameParts[0] || user.first_name || '',
      lastName: nameParts.slice(1).join(' ') || user.last_name || '',
      email: user.email,
      userId: user.id
    };
    const mergedAuditTrail = {
      ...(signedDoc.audit_trail || {}),
      context,
      documentReference: referenceNumber,
      documentName,
      portalConsent: taskAudit.portalConsent || null,
      portalIntent: taskAudit.portalIntent || null,
      signedAt: new Date().toISOString(),
      userSpecificDocumentId: userSpecificDocument?.id || null
    };

    const employmentContract = isEmploymentContract(taskMeta);
    const agency = employmentContract && task.assigned_to_agency_id
      ? await (await import('../models/Agency.model.js')).default.findById(task.assigned_to_agency_id) : null;
    const pdfBytes = await this.generateFinalizedPDF(
      templatePath,
      templateType,
      htmlContent,
      signatureData,
      workflow,
      signerInfo,
      mergedAuditTrail,
      signatureCoords,
      {
        employmentContract,
        contractAgencyName: agency?.official_name || agency?.name || '',
        agencyId: task.assigned_to_agency_id,
        hirePortalBranding: context === 'prehire_portal',
        referenceNumber,
        documentName,
        signatureOnAuditPage: false,
        fieldDefinitions,
        documentAnnotations: context === 'prehire_portal' ? documentAnnotations : [],
        fieldValues: fieldValues && typeof fieldValues === 'object' ? fieldValues : {}
      }
    );

    const pdfHash = this.calculatePDFHash(pdfBytes);
    const filename = `signed-${signedDoc.id}-${Date.now()}.pdf`;
    const storageResult = await StorageService.saveSignedDocument(
      userId,
      signedDoc.id,
      pdfBytes,
      filename
    );

    await pool.execute(
      `UPDATE signed_documents SET signed_pdf_path = ?, pdf_hash = ?, audit_trail = ?
       WHERE id = ? AND (signed_pdf_path IS NULL OR signed_pdf_path = '')`,
      [storageResult.relativePath, pdfHash, JSON.stringify(mergedAuditTrail), signedDoc.id]
    );

    try {
      await DocumentSignatureWorkflow.finalize(signedDoc.id);
    } catch (finalizeErr) {
      console.warn('DocumentSigningService.signTask: workflow finalize failed (continuing):', finalizeErr?.message || finalizeErr);
    }

    return {
      signedDocument: await SignedDocument.findById(signedDoc.id),
      referenceNumber,
      pdfHash
    };
  }
}

export default DocumentSigningService;
