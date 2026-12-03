import {expect,it,vi} from 'vitest';
import {queueSecureReferralScan} from '../secureReferralScanJob.service.js';
const id='00000000-0000-4000-8000-000000000001',marker='secure_roi_scan:1234:00000000-0000-4000-8000-000000000002';
it('sends only the referral ID, scan kind and marker to the existing private scanner job',async()=>{
 const request=vi.fn();expect(await queueSecureReferralScan({id,marker},{jobName:'projects/synthetic/locations/us-west3/jobs/private-scanner',request})).toEqual({queued:true});
 expect(request.mock.calls[0][0]).toBe('https://run.googleapis.com/v2/projects/synthetic/locations/us-west3/jobs/private-scanner:run');
 const values=request.mock.calls[0][1].overrides.containerOverrides[0].env;expect(values).toEqual([{name:'PACKET_SCAN_KIND',value:'referral_permission'},{name:'SECURE_REFERRAL_REQUEST_ID',value:id},{name:'PACKET_SCAN_MARKER',value:marker}]);
});
it('fails closed without a configured private scanner job and retains an ambiguous dispatch as uncertain',async()=>{
 const request=vi.fn();expect(await queueSecureReferralScan({id,marker},{jobName:'',request})).toEqual({queued:false});expect(request).not.toHaveBeenCalled();
 request.mockRejectedValue(Error('Synthetic timeout'));expect(await queueSecureReferralScan({id,marker},{jobName:'projects/synthetic/locations/us-west3/jobs/private-scanner',request})).toEqual({queued:false,uncertain:true});expect(request).toHaveBeenCalledOnce();
});
