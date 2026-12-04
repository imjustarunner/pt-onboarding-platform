import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs/promises';
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { PDFParse } from 'pdf-parse';
import DocumentSigningService from '../documentSigning.service.js';
import StorageService from '../storage.service.js';
import { hireFormDefinitions } from '../hireFormDefinitions.service.js';
import { validateHireDocumentFields, assertHireFormReady } from '../../utils/hireDocumentFields.js';
describe('employee forms', () => {
  it.each([['w4_2026.pdf', 'w4'], ['i9_2025.pdf', 'i9'], ['directdepositform.pdf', 'direct_deposit'], ['Health_Insurance_Opt_In_Out__1_.pdf', 'health_election']])('maps %s onto existing PDF pages', async (file, kind) => {
    const fields = await hireFormDefinitions(await fs.readFile(new URL(`../../assets/hireOnboarding/itsco/${file}`, import.meta.url)), kind);
    expect(fields.some(f => f.type === 'signature' && f.page === 1)).toBe(true);
    expect(fields.filter(f => f.required).length).toBeGreaterThan(2);
    for (const f of fields.filter(f => f.x != null)) { expect(f.x).toBeGreaterThanOrEqual(0); expect(f.y).toBeGreaterThanOrEqual(0); expect(f.page).toBeGreaterThan(0); }
    if (kind === 'i9') expect(fields.map(f => f.label).join(' ')).not.toMatch(/Employer|Document Title|Preparer/);
  });
  it('requires answers and rejects forged select values before accepting a signature', () => {
    const fields = [{ id: 'name', label: 'Legal name', type: 'text', required: true }, { id: 'election', label: 'Coverage election', type: 'select', required: true, options: [{ value: 'in' }, { value: 'out' }] }];
    expect(() => validateHireDocumentFields(fields, { election: 'in' })).toThrow('Legal name');
    expect(() => validateHireDocumentFields(fields, { name: 'Taylor', election: 'invalid' })).toThrow('valid option');
    expect(() => validateHireDocumentFields(fields, { name: 'Taylor', election: 'out' })).not.toThrow();
  });
  it('requires work-authorization identification only for the applicable I-9 choice', async () => {
    const fields = await hireFormDefinitions(await fs.readFile(new URL('../../assets/hireOnboarding/itsco/i9_2025.pdf', import.meta.url)), 'i9');
    const conditional = fields.filter(f => f.requiredOneOf);
    expect(() => validateHireDocumentFields(conditional, { citizenship_status: '1' })).not.toThrow();
    expect(() => validateHireDocumentFields(conditional, { citizenship_status: '4' })).toThrow('identification');
    expect(() => validateHireDocumentFields(conditional, { citizenship_status: '4', 'USCIS ANumber': '123456789' })).not.toThrow();
  });
  it('blocks legacy payroll PDFs with no employee input fields', () => {
    expect(() => assertHireFormReady({ name: 'Form W-4', document_action_type: 'signature', field_definitions: [] })).toThrow('Configure');
    expect(() => assertHireFormReady({ name: 'Employment Agreement', document_action_type: 'signature', field_definitions: [{ type: 'signature' }] })).not.toThrow();
  });
});


describe('signed onboarding PDFs', () => {
  it.each([['i9_2025.pdf', 'i9'], ['w4_2026.pdf', 'w4'], ['directdepositform.pdf', 'direct_deposit']])(
    'retains the answers and applies the signature to the mapped spot on %s', async (file, kind) => {
      const source = await fs.readFile(new URL(`../../assets/hireOnboarding/itsco/${file}`, import.meta.url));
      const fields = await hireFormDefinitions(source, kind);
      const answers = Object.fromEntries(fields.filter(field => field.required && !field.showIf && field.type !== 'signature')
        .map(field => [field.id, field.type === 'radio' || field.type === 'select' ? field.options.find(option => String(option.value).trim()).value :
          field.type === 'checkbox' ? true : field.type === 'ssn' ? '000000001' : 'Synthetic Hire']));
      validateHireDocumentFields(fields, answers);
      const template = vi.spyOn(StorageService, 'readTemplate').mockResolvedValue(source);
      const coords = DocumentSigningService.resolveSignatureCoords({}, fields);
      const signature = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
      const bytes = await DocumentSigningService.generateFinalizedPDF(`templates/${file}`, 'pdf', null, signature, {},
        { firstName: 'Synthetic', lastName: 'Hire', email: 'qa@example.invalid' }, { signedAt: '2026-12-04T18:00:00Z' }, coords,
        { fieldDefinitions: fields, fieldValues: answers, documentName: 'Synthetic onboarding form' });
      expect(template).toHaveBeenCalledWith(file);
      const signed = await PDFDocument.load(bytes);
      expect(signed.getForm().getFields()).toHaveLength(0);
      const page = signed.getPages()[coords.page - 1];
      const contents = page.node.Contents();
      const streams = contents instanceof PDFArray ? contents.asArray().map(ref => signed.context.lookup(ref)) : [contents];
      const commands = streams.filter(stream => stream instanceof PDFRawStream)
        .map(stream => Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')).join('\n');
      const translations = [...commands.matchAll(/1 0 0 1 (-?[\d.]+) (-?[\d.]+) cm/g)];
      expect(translations.some(([, x, y]) => Math.abs(Number(x) - coords.x) < .01 && Math.abs(Number(y) - coords.y) < .01)).toBe(true);

      const reader = new PDFParse({ data: Uint8Array.from(bytes) });
      try {
        const { pages } = await reader.getText({ partial: [1] });
        expect(pages[0].text).toContain('Synthetic Hire');
      } finally { await reader.destroy(); }
    }
  );
});
