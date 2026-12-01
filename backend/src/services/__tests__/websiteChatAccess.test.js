import {expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
import {createWebsiteChatService} from '../publicWebsiteChat.service.js';
it('returns a denied capability without reading conversations for a demo or clinical actor',async()=>{
 const execute=vi.fn().mockResolvedValue([[{id:8,role:'provider'}]]),service=createWebsiteChatService({execute},undefined,null,{agencyAccess:async()=>null});
 expect(await service.staffAccess({id:8,demoMode:true})).toEqual({canUseDesk:false});expect(execute).not.toHaveBeenCalled();
 expect(await service.staffAccess({id:8})).toEqual({canUseDesk:false});expect(execute.mock.calls.some(([sql])=>sql.includes('public_website_chat_sessions'))).toBe(false);
});
it('requires a website support agency grant and keeps conversation authorization enforced',async()=>{
 const execute=vi.fn(async(sql)=>sql.includes('FROM users')?[[{id:8,role:'admin'}]]:sql.includes('public_website_support_sites')?[[{support_agency_id:2}]]:[[]]);
 const denied=createWebsiteChatService({execute},undefined,null,{agencyAccess:async()=>null});
 expect(await denied.staffAccess({id:8})).toEqual({canUseDesk:false});
 const allowed=createWebsiteChatService({execute},undefined,null,{agencyAccess:async()=>({role:'support',is_active:1})});
 expect(await allowed.staffAccess({id:8})).toEqual({canUseDesk:true});
});
