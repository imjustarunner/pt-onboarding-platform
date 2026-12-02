import {GoogleAuth} from 'google-auth-library';
import {referralUuid} from './secureReferralPolicy.js';
export async function queueSecureReferralScan({id,marker},{jobName=process.env.PRIVATE_PACKET_SCAN_JOB,request=async(url,data)=>{
 const client=await new GoogleAuth({scopes:['https://www.googleapis.com/auth/cloud-platform']}).getClient();return client.request({url,method:'POST',data,timeout:20000});
}}={}){
 if(!referralUuid(id)||!/^secure_roi_scan:\d+:[a-f0-9-]+$/.test(marker))throw Error('Invalid private referral scan request.');
 if(!/^projects\/[^/]+\/locations\/[^/]+\/jobs\/[^/]+$/.test(jobName||''))return {queued:false};
 try{await request(`https://run.googleapis.com/v2/${jobName}:run`,{overrides:{taskCount:1,timeout:'300s',containerOverrides:[{name:'scanner',env:[{name:'PACKET_SCAN_KIND',value:'referral_permission'},{name:'SECURE_REFERRAL_REQUEST_ID',value:id},{name:'PACKET_SCAN_MARKER',value:marker}]}]}});return {queued:true};}catch{return {queued:false,uncertain:true};}
}
