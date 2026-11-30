import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),client:vi.fn(),location:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute},onTableWrite:vi.fn()}));
vi.mock('../../models/Client.model.js',()=>({default:{findById:m.client}}));
vi.mock('../../models/AgencyServiceLocation.model.js',()=>({default:{findById:m.location}}));
import {assertAppointmentClients} from '../appointmentClinicalLink.service.js';
import {withTransitionSchedulingContext} from '../transitionSchedulingContext.service.js';
const actor={id:7,role:'super_admin'},row={agencyId:2,providerId:19,clientId:41,schoolId:70,serviceLocationId:8,tenantServiceId:37,serviceCode:'90837'};
const request=()=>assertAppointmentClients(2,[{clientId:41}],{providerUserId:19,serviceLocationId:8});
beforeEach(()=>{vi.clearAllMocks();m.execute.mockResolvedValue([[]]);m.client.mockImplementation(async id=>({id,agency_id:2,provider_id:19,status:'ACTIVE'}));m.location.mockResolvedValue({agency_id:2,school_organization_id:70,place_of_service:'03'});});
it('permits only the exact reviewed client-school placement inside a staff import, retaining normal school assignment checks',async()=>{
 await expect(request()).rejects.toThrow('not assigned to this school');
 await expect(withTransitionSchedulingContext({actor,row,transitionImport:true},request)).resolves.toHaveLength(1);
 await expect(request()).rejects.toThrow('not assigned to this school');
 for(const patch of [{clientId:42},{schoolId:71},{serviceLocationId:9},{agencyId:6},{providerId:20}])
  await expect(withTransitionSchedulingContext({actor,row:{...row,...patch},transitionImport:true},request)).rejects.toThrow('not assigned to this school');
});
it('accepts the existing primary-school affiliation through canonical booking without an import exception',async()=>{
 m.client.mockResolvedValue({id:41,agency_id:2,provider_id:19,status:'ACTIVE',organization_id:70});
 await expect(request()).resolves.toHaveLength(1);
});
it('does not treat a different primary school as the requested school affiliation',async()=>{
 m.client.mockResolvedValue({id:41,agency_id:2,provider_id:19,status:'ACTIVE',organization_id:71});
 await expect(request()).rejects.toThrow('not assigned to this school');
});
