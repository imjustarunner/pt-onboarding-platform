import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export async function nluHealthElectionPdf({ plan, terms }) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([612, 792]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(.11, .22, .25);
  const x = 48;
  let y = 735;
  function line(text, size = 11, face = font) {
    page.drawText(text, { x, y, font: face, size, color: ink, maxWidth: 516, lineHeight: 16 });
    y -= 22;
  }
  function paragraph(text) {
    for (const section of text.split('\n')) {
      let current = '';
      for (const word of section.trim().split(/\s+/)) {
        const next = current ? current + ' ' + word : word;
        if (font.widthOfTextAtSize(next, 11) > 516 && current) { line(current); current = word; }
        else current = next;
      }
      if (current) line(current);
    }
  }
  const normalize = text => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\u00a0/g, ' ');
  line('Next Level Up, LLC', 13, bold);
  line('Health insurance election', 22, bold);
  y -= 12;
  line(`Plan: ${normalize(plan)}`, 11, bold);
  paragraph(normalize(terms));
  y -= 8;
  paragraph('I received the health insurance information from Next Level Up. My election is subject to confirmed eligibility and completion of any required enrollment with the plan.');
  if (y < 220) throw new Error('Shorten the plan and eligibility information to fit the election form.');
  const field = (id, label, type, left, bottom, width, extra = {}) =>
    ({ id, label, type, x: left, y: bottom, width, height: 22, page: 1, ...extra });
  y -= 12;
  line('Full legal name', 11, bold);
  const name = field('legal_name', 'Full legal name', 'text', x, y - 16, 516, { required: true });
  y -= 46;
  line('Coverage election', 11, bold);
  const election = field('election', 'Coverage election', 'select', x, y - 16, 516, {
    required: true, options: [{ value: 'Elect coverage', label: 'Elect coverage' }, { value: 'Decline coverage', label: 'Decline coverage' }]
  });
  y -= 46;
  line('Employee signature                                     Date signed', 11, bold);
  const signature = field('employee_signature', 'Employee signature', 'signature', x, y - 20, 250, { required: true });
  const date = field('signature_date', 'Date signed', 'date', 335, y - 20, 135, { autoToday: true, dateFormat: 'MM/DD/YYYY' });
  for (const item of [name, election, signature, date]) {
    page.drawLine({ start: { x: item.x, y: item.y }, end: { x: item.x + item.width, y: item.y }, thickness: .7, color: ink });
  }
  return { bytes: await pdf.save(), fields: [name, election, signature, date] };
}
