import { expect, it, vi } from 'vitest';
const read=vi.hoisted(()=>vi.fn(async()=>Buffer.from('%PDF')));
vi.mock('../storage.service.js',()=>({default:{readObject:read}}));
vi.mock('../hirePortalWorkflow.service.js',()=>({portalPacket:vi.fn()}));
import { readHirePackageArtifact } from '../hirePackageWorkspace.service.js';
const input={userId:8,agencyId:2,kind:'assigned',id:12};
it('reads the retained version on the authorized assignment',async()=>{
  const db={execute:vi.fn(async()=>[[{title:'Issued notice',snapshot_id:10,snapshot_type:'pdf',snapshot_file:'retained.pdf',file_path:'newer.pdf'}]])};
  const receipt=await readHirePackageArtifact(input,db);
  expect(db.execute.mock.calls[0][1]).toEqual([12,8,2]);
  expect(receipt.bytes).toEqual(Buffer.from('%PDF'));expect(read).toHaveBeenCalledWith('retained.pdf');
});
it('keeps a broken retained copy visible as unavailable without using a newer template',async()=>{
  read.mockClear();
  const db={execute:async()=>[[{snapshot_id:10,snapshot_type:'pdf',file_path:'newer.pdf',template_type:'pdf'}]]};
  await expect(readHirePackageArtifact(input,db)).resolves.toBeNull();expect(read).not.toHaveBeenCalled();
});
