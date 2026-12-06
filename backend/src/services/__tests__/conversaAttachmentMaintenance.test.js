import {afterEach,expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../storage.service.js',()=>({default:{getGCSBucket:vi.fn(),readObjectBuffer:vi.fn()}}));
import pool from '../../config/database.js';
import StorageService from '../storage.service.js';
import {savePrivateChatAttachment,readPrivateChatAttachment} from '../privateChatAttachment.service.js';
import {assertPublicChatAttachmentPathAllowed} from '../publicChatAttachmentGuard.service.js';
import {assertInternalChatAttachmentPath} from '../../utils/chatAttachmentPolicy.js';
import {listDueHubQueue,claimHubQueueRow,cancelHubQueuedMessage} from '../hubMessageQueue.service.js';
import {heldHubAttachmentExclusion} from '../../utils/conversaAttachmentMaintenance.js';
afterEach(()=>{vi.unstubAllEnvs();vi.clearAllMocks();});
it('contains rollback by holding ordinary uploads, reads and sends before storage or message writes',async()=>{
 vi.stubEnv('CONVERSA_ATTACHMENT_ROLLOUT_HOLD','true');
 await expect(savePrivateChatAttachment({threadId:1,userId:2,buffer:Buffer.from('fixture')})).rejects.toMatchObject({status:503});
 await expect(readPrivateChatAttachment('challenge_workouts/synthetic.png')).rejects.toMatchObject({status:503});
 expect(()=>assertInternalChatAttachmentPath(`secure-messages/internal/1/2/${'a'.repeat(48)}.bin`,1,2)).toThrow(/temporarily paused/);
 expect(StorageService.getGCSBucket).not.toHaveBeenCalled();expect(StorageService.readObjectBuffer).not.toHaveBeenCalled();
});
it('retains legacy public denial and unrelated public workout access during hold',async()=>{
 vi.stubEnv('CONVERSA_ATTACHMENT_ROLLOUT_HOLD','true');pool.execute.mockResolvedValueOnce([[{protected:1}]]).mockResolvedValueOnce([[]]);
 await expect(assertPublicChatAttachmentPathAllowed('/challenge_workouts/private.png')).rejects.toMatchObject({status:403});
 await expect(assertPublicChatAttachmentPathAllowed('/challenge_workouts/unrelated.png')).resolves.toBeUndefined();
});
it('filters held attachments before LIMIT and protects conditional claims while leaving queues intact',async()=>{
 vi.stubEnv('CONVERSA_ATTACHMENT_ROLLOUT_HOLD','true');pool.execute.mockResolvedValue([[]]);await listDueHubQueue();
 const sql=pool.execute.mock.calls[1][0];expect(sql.indexOf('JSON_CONTAINS_PATH')).toBeLessThan(sql.indexOf('LIMIT'));
 pool.execute.mockResolvedValueOnce([{affectedRows:0}]);expect(await claimHubQueueRow(8)).toBe(false);expect(pool.execute.mock.calls[2][0]).toContain(heldHubAttachmentExclusion());
 expect(pool.execute.mock.calls.every(([q])=>!/^DELETE/i.test(q))).toBe(true);
});
it('lets the owner undo a genuinely queued attachment without resending or erasing its metadata',async()=>{
 vi.stubEnv('CONVERSA_ATTACHMENT_ROLLOUT_HOLD','true');const payload={attachments:[{filePath:'challenge_workouts/original.png'}]};
 pool.execute.mockResolvedValueOnce([[{id:1,user_id:3,status:'queued',channel:'internal',body:'Preserved',subject:'Subject',payload_json:payload}]]).mockResolvedValueOnce([{affectedRows:1}]);
 const undo=await cancelHubQueuedMessage({id:1,userId:3});expect(undo).toMatchObject({body:'Preserved',subject:'Subject',payload});expect(pool.execute.mock.calls[1][0]).toContain("status = 'cancelled'");
});
it('keeps old and invalid ordinary queued uploads recoverable during normal operation',()=>{vi.stubEnv('CONVERSA_ATTACHMENT_ROLLOUT_HOLD','false');expect(heldHubAttachmentExclusion()).toContain('JSON_TABLE');expect(heldHubAttachmentExclusion()).toContain("channel <> 'internal'");});
