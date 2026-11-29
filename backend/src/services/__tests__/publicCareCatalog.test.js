import {beforeEach,expect,it,vi} from 'vitest';
const query=vi.hoisted(()=>vi.fn());
vi.mock('../../config/database.js',()=>({default:{execute:query},onTableWrite:vi.fn()}));
import {getPublicCareEnrollmentCatalog} from '../adaptiveIntake.service.js';
beforeEach(()=>query.mockReset());
it('reuses enabled enrollment services without provisioning masters or reading people',async()=>{
 query.mockResolvedValueOnce([[{id:450,name:'Synthetic Practice',slug:'itsco',organization_type:'agency'}]]).mockResolvedValueOnce([[{service_type:'counseling',display_name:'Counseling'},{service_type:'tutoring',display_name:'Tutoring'}]]);
 const catalog=await getPublicCareEnrollmentCatalog('itsco');expect(catalog.intakeServices.map(s=>s.serviceType)).toEqual(['counseling','tutoring']);expect(query).toHaveBeenCalledTimes(2);expect(query.mock.calls[0][1]).toEqual(['itsco','itsco']);expect(query.mock.calls.map(([sql])=>sql).join(' ')).not.toMatch(/INSERT|UPDATE|users|clients|intake_links|masters/i);
});
it('does not fall back to a different agency when the site has not been configured',async()=>{query.mockResolvedValueOnce([[]]);expect(await getPublicCareEnrollmentCatalog('rise')).toBeNull();expect(query).toHaveBeenCalledOnce();});
