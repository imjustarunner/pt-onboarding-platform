import { expect, it } from 'vitest';
import { isPaperPacketClient } from '../paperPacketClient.js';

it('honors a supporting-document correction over legacy source and cached packet flags',()=>{
  expect(isPaperPacketClient({source:'SCHOOL_UPLOAD',is_paper_packet:true,document_status:'PACKET',
    onboarding_docs_json:{paperPacketSource:{documentId:40,draftId:30,classification:'supporting_document'}}})).toBe(false);
});
it('recognizes a replacement packet after the source is changed',()=>{
  expect(isPaperPacketClient({source:'SCHOOL_UPLOAD',onboarding_docs_json:{paperPacketSource:{documentId:41,draftId:31}}})).toBe(true);
});
