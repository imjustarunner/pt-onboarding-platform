import {beforeEach,it,expect,vi} from 'vitest';
vi.mock('../../models/Client.model.js',()=>({default:{findById:vi.fn()}}));
vi.mock('../../models/Agency.model.js',()=>({default:{findById:vi.fn()}}));
vi.mock('../clientChartTypes.service.js',()=>({readChartTypes:vi.fn()}));
vi.mock('../clientServiceEnrollment.service.js',()=>({clientAgencyMembership:vi.fn(async()=>false)}));
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
import Client from '../../models/Client.model.js';import Agency from '../../models/Agency.model.js';
import {readChartTypes} from '../clientChartTypes.service.js';
import {clientFamilyPortalUrl} from '../clientPortalContext.service.js';
beforeEach(()=>{vi.clearAllMocks();Client.findById.mockResolvedValue({id:22,agency_id:2,client_type:'clinical'});Agency.findById.mockResolvedValue({id:2,slug:'itsco',organization_type:'agency'});readChartTypes.mockResolvedValue({portalSetup:{portal:'auricwell'},types:['clinical']});});
it('builds clinical family appointment links from chart context on AuricWell',async()=>{
 const path='guardian?panel=appointments&clientId=22&appointmentId=44&serviceId=7';
 expect(await clientFamilyPortalUrl({agencyId:2,clientId:22,path})).toBe('https://auricwell.com/itsco/'+path);
 expect(Client.findById).toHaveBeenCalledWith(22);expect(readChartTypes).toHaveBeenCalledWith(22,2,undefined,{checkContact:false});
});
it('preserves the learning portal when the client has no clinical portal',async()=>{
 Agency.findById.mockResolvedValue({id:6,slug:'nextlevelup',organization_type:'agency'});Client.findById.mockResolvedValue({id:22,agency_id:6,client_type:'learning'});readChartTypes.mockResolvedValue({portalSetup:{portal:'learning'},types:['learning']});
 expect(await clientFamilyPortalUrl({agencyId:6,clientId:22})).toBe('https://app.nextleveluplcc.com/guardian');
});
it('does not invent a portal or transfer a client to an unaffiliated tenant',async()=>{
 await expect(clientFamilyPortalUrl({agencyId:9,clientId:22})).rejects.toThrow('not affiliated');
 Client.findById.mockResolvedValue(null);await expect(clientFamilyPortalUrl({agencyId:2,clientId:99})).rejects.toThrow('unavailable');
});
