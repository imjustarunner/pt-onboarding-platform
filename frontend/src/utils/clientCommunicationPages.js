export const CLIENT_COMMUNICATION_PAGES = [
  {id:'communications',label:'Overview'},
  {id:'secure-messages',label:'Secure messages'},
  {id:'email',label:'Email'},
  {id:'sms',label:'SMS'},
  {id:'school-communications',label:'School communications'},
  {id:'session-comments',label:'Session comments'},
  {id:'team-communications',label:'About this client'},
  {id:'messages',label:'Staff notes & alerts'},
  {id:'communication-audit',label:'Delivery audit'}
];
const normalizedEmail=value=>String(value || '').trim().toLowerCase();
const phone=value=>String(value || '').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
export function communicationPage(item, {guardians=[],clientEmail='',clientPhone=''}={}) {
  if(item.communicationPage)return item.communicationPage;
  const channel=String(item.channel || '').toLowerCase();
  if(['in_app','portal','audit'].includes(channel) || item.deliveryStatus==='skipped')return 'communication-audit';
  const role=String(item.recipientUserRole || '').toLowerCase();
  if(role && !['client','client_guardian','guardian'].includes(role))return 'team-communications';
  if(item.source==='notification' && !item.linkedChartRecipient)return 'team-communications';
  const emailSet=new Set([clientEmail,...guardians.map(g=>g.email)].map(normalizedEmail).filter(Boolean));
  const phoneSet=new Set([clientPhone,...guardians.map(g=>g.phone)].map(phone).filter(Boolean));
  if(channel==='sms'){
    const destination=String(item.direction).toLowerCase()==='inbound'?item.fromNumber:item.toNumber;
    return item.linkedChartRecipient || item.recipientIsGuardian || ['client','client_guardian','guardian'].includes(role) || phoneSet.has(phone(destination)) ? 'sms':'team-communications';
  }
  return item.recipientIsGuardian || ['client','client_guardian','guardian'].includes(role) || emailSet.has(normalizedEmail(item.recipientAddress)) ? 'email':'team-communications';
}
/** Older internal events stay intact. Without an operation reference, group by
 * recorded minute and label that grouping explicitly, never invent a batch.
 */
export function groupCommunicationAudit(items=[]) {
  const groups=new Map();
  for(const item of items){
    const reference=item.operationId || item.scheduleNoticeBatchId;
    const key=reference ? `operation:${item.agencyId}:${reference}` : `recorded:${item.agencyId}:${item.actorId || item.generatedByName || ''}:${String(item.sentAt || '').slice(0,16)}:${item.templateType || ''}`;
    if(!groups.has(key))groups.set(key,{...item,id:key,grouping:reference?'operation':'recorded_minute',members:[],recordCount:0});
    const group=groups.get(key);group.members.push(item);group.recordCount++;
  }
  return [...groups.values()];
}
