import { describe, expect, it, vi } from 'vitest';
import { renderDocumentPages } from '../chartDocumentOcr.service.js';
vi.mock('@google-cloud/vision', () => ({ImageAnnotatorClient:class {}}));
vi.mock('dommatrix', () => ({default:class {}}));
vi.mock('../storage.service.js', () => ({default:{}}));
import OCR from '../referralOcr.service.js';

const page = (n,text) => ({context:{pageNumber:n},fullTextAnnotation:{text}});
describe('whole chart documents',()=>{
  it('retains printed text, late pages and the position of a blank page in physical order',()=>{
    const source = renderDocumentPages([page(3,'Assessment Date: December 1'),page(1,'Printed instructions'),page(2,'')],3);
    expect(source).toBe('[Page 1]\nPrinted instructions\n\n[Page 2]\n\n[Page 3]\nAssessment Date: December 1');
  });
  it.each([
    [[page(2,'Last')],2], [[page(1,'A'),page(1,'B')],2], [[{...page(1,'A'),error:{code:13}}],1],
    [[{...page(1,'A'),error:{message:'unreadable'}}],1], [[page(3,'A')],1], [[page(1,'')],1], [[{fullTextAnnotation:{text:'Unknown page'}}],1]
  ])('withholds an incomplete or unreadable result', (responses,count)=>expect(()=>renderDocumentPages(responses,count)).toThrow());
  it('uses all pages for chart PDF extraction and retains the existing referral-packet reader',async()=>{
    const strategy={getPdfPageCount:vi.fn(async()=>8),getPdfPageSelection:vi.fn(async()=>({pagesToScan:[2,3],printedLines:new Set()})),
      extractPdfWithVision:vi.fn(async opts=>opts.expectedPageCount?'Full report':'Packet excerpt'),filterHandwrittenText:vi.fn(x=>x)};
    const opts={mimeType:'application/pdf',buffer:Buffer.from('fixture')};
    expect(await OCR.extractText.call(strategy,{...opts,wholeDocument:true})).toBe('Full report');
    expect(strategy.extractPdfWithVision.mock.calls[0][0]).toMatchObject({expectedPageCount:8});
    expect(strategy.getPdfPageSelection).not.toHaveBeenCalled();
    expect(await OCR.extractText.call(strategy,opts)).toBe('Packet excerpt');
    expect(strategy.filterHandwrittenText).toHaveBeenCalledOnce();
  });
});

it('keeps the OCR worker alive when native Vision initialization fails and allows retry', async () => {
  const { promisify } = await import('node:util');
  const { execFile } = await import('node:child_process');
  const moduleUrl = new URL('../referralOcr.service.js', import.meta.url).href;
  const script = `
    import assert from 'node:assert/strict';
    const {default: ocr} = await import(process.argv[1]);
    const call = () => ocr.extractText({mimeType:'image/png',buffer:Buffer.from('synthetic'),wholeDocument:true});
    const unavailable = {status:503,code:'DOCUMENT_OCR_UNAVAILABLE'};
    await Promise.all([assert.rejects(call(),unavailable),assert.rejects(call(),unavailable)]);
    await assert.rejects(call(),unavailable);
    await new Promise(resolve=>setImmediate(resolve));
    console.log('worker ready');
    process.exit(0);
  `;
  const { stdout } = await promisify(execFile)(process.execPath, ['--unhandled-rejections=strict','--input-type=module','-e',script,moduleUrl], {
    env:{...process.env,GOOGLE_APPLICATION_CREDENTIALS:'/dev/null/missing-synthetic-credential.json'},timeout:20000
  });
  expect(stdout).toContain('worker ready');
},25000);
