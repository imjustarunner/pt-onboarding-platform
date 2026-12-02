import { expect, it, vi } from 'vitest';
import { operationalClientDocuments } from '../operationalClientDocuments.js';
it('offers a corrected upload as a viewable school document without a processing action',async()=>{
  const api={get:vi.fn(async url=>({data:url.endsWith('/enrollment-receipts')?{items:[]}
    : url.endsWith('/school-roi-access')?{}:url.endsWith('/paper-packet-documents')?{documents:[]}
    :[{id:40,document_type:'school_supporting_document',original_name:'Class schedule.pdf',scan_status:'clean'}]}))};
  const cards=await operationalClientDocuments(api,5,{school:true});
  expect(cards).toContainEqual(expect.objectContaining({id:'school-file-40',kind:'school_attachment',title:'Class schedule.pdf',viewKey:'school-file-40',available:true}));
  expect(cards.some(card=>card.id==='paper-40')).toBe(false);
});
