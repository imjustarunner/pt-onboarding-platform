import { describe, it, expect, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { PDFParse } from 'pdf-parse';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { detectPdfFormFields, fitPdfFieldText } from '../pdfFormFields.js';
import { hireFormDefinitions } from '../../services/hireFormDefinitions.service.js';
import DocumentSigningService from '../../services/documentSigning.service.js';

const storage = vi.hoisted(() => ({ readTemplate: vi.fn() }));
vi.mock('../../services/storage.service.js', () => ({ default: storage }));

async function expectRetainedAnswer(output, expected) {
  expect((await PDFDocument.load(output)).getForm().getFields()).toHaveLength(0);
  const reader = new PDFParse({ data: output });
  try { expect((await reader.getText()).text).toContain(expected); }
  finally { await reader.destroy(); }
}

describe('reusable PDF input fields', () => {
  it('imports native text and checkbox fields with their actual page and bounds', async () => {
    const doc = await PDFDocument.create(); doc.addPage(); const page = doc.addPage();
    const name = doc.getForm().createTextField('Legal_name'); name.enableRequired(); name.addToPage(page, { x: 40, y: 80, width: 180, height: 24 });
    const consent = doc.getForm().createCheckBox('Acknowledged'); consent.addToPage(page, { x: 40, y: 40, width: 16, height: 16 });
    const fields = await detectPdfFormFields(await doc.save());
    expect(fields).toHaveLength(2); expect(fields[0]).toMatchObject({ type: 'text', nativeFieldName: 'Legal_name', page: 2, required: true });
    expect(fields[1]).toMatchObject({ type: 'checkbox', page: 2 });
    await DocumentSigningService.addFieldValuesToPDF(doc, fields, { [fields[0].id]: 'A long candidate legal name', [fields[1].id]: true });
    expect(doc.getForm().getFields()).toHaveLength(0); // retained PDF cannot have its answers edited
    expect((await doc.save()).length).toBeGreaterThan(100);
  });
  it('persists native text and radio answers through final PDF generation', async () => {
    const template = await PDFDocument.create();
    const page = template.addPage();
    const form = template.getForm();
    form.createTextField('Candidate').addToPage(page, { x: 20, y: 80, width: 200, height: 22 });
    const filing = form.createRadioGroup('Filing_status');
    filing.addOptionToPage('Individual', page, { x: 20, y: 40, width: 14, height: 14 });
    filing.addOptionToPage('Joint', page, { x: 45, y: 40, width: 14, height: 14 });
    const source = await template.save();
    const fields = await detectPdfFormFields(source);
    expect(fields[1]).toMatchObject({ type: 'radio', options: [
      { value: 'Individual', page: 1 }, { value: 'Joint', page: 1 }
    ] });
    storage.readTemplate.mockResolvedValue(source);
    const output = await DocumentSigningService.generateFinalizedPDF('templates/fixture.pdf', 'pdf', null, null, {},
      { firstName: 'Fictional', lastName: 'Employee' }, {}, null, {
        fieldDefinitions: fields, fieldValues: { [fields[0].id]: 'Fictional PDF response', [fields[1].id]: 'Joint' }
      });
    await expectRetainedAnswer(output, 'Fictional PDF response');
  });

  it.each([
    ['w4_2026.pdf', 'w4', 'f1_01[0]'],
    ['directdepositform.pdf', 'direct_deposit', 'Legal Name']
  ])('keeps mapped answers in the retained %s PDF', async (filename, kind, field) => {
    const bytes = await readFile(new URL(`../../assets/hireOnboarding/itsco/${filename}`, import.meta.url));
    storage.readTemplate.mockResolvedValue(bytes);
    const definitions = await hireFormDefinitions(bytes, kind);
    const output = await DocumentSigningService.generateFinalizedPDF(`templates/${filename}`, 'pdf', null, null, {},
      { firstName: 'Fictional', lastName: 'Employee' }, {}, null, {
        fieldDefinitions: definitions, fieldValues: { [field]: 'Sample Employee' }
      });
    await expectRetainedAnswer(output, 'Sample Employee');
  });
  it('does not invent fields on a scanned or flat document', async () => {
    const doc = await PDFDocument.create(); doc.addPage(); expect(await detectPdfFormFields(await doc.save())).toEqual([]);
  });
  it('fits text within the field and rejects an answer that cannot fit legibly', async () => {
    const doc = await PDFDocument.create(); const font = await doc.embedFont(StandardFonts.Helvetica);
    const result = fitPdfFieldText('A longer candidate name with several words', font, 100, 30);
    expect(result.text.split('\n').every(line => font.widthOfTextAtSize(line, result.size) <= 100)).toBe(true);
    expect(result.text.split('\n').length * result.lineHeight).toBeLessThanOrEqual(30);
    expect(() => fitPdfFieldText('very long '.repeat(100), font, 40, 10)).toThrow('does not fit');
  });
});
