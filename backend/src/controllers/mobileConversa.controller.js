import { requireBodyReceiptEpoch } from '../services/conversaReadEpoch.service.js';
import { resolveConversationEmailTicket } from '../services/conversationTicketAssociation.service.js';
import { markSupportTicketReadOrdered } from '../services/supportTicketRead.service.js';
import { clinicalClientAssignmentSql } from '../utils/clinicalClientAssignmentSql.js';
import { recordPersonalMessageReads } from '../services/conversaMessageRead.service.js';
import { describeFamilySecureThread, familyMessageVisibilitySql } from '../services/familySecureMessageAccess.service.js';
import {mobileAgencyIcon} from '../services/mobile/agencyBrand.service.js';
import pool from '../config/database.js';
import User from '../models/User.model.js';
import {assertThreadAccess,markRead,markUnread} from './chat.controller.js';
import Conversation from '../models/CommunicationConversation.model.js';
import {qvListChatThreads,qvListChatChannels,qvListThreadsInbox,qvListMentions,qvListFiles} from './quickViewSurfaces.controller.js';
import {requireConversationAccess} from '../services/communicationAccess.service.js';
import {mobileConversaStore,mobileThreadItem,hasMobileThreadActivity} from '../services/mobile/conversa.service.js';
import {publicUploadsUrlFromStoredPath} from '../utils/uploads.js';
import {downloadChatAttachment} from './chatAttachments.controller.js';
import {getMobileDocumentationQueue} from '../services/mobile/documentationQueue.service.js';
import {getWorkspaceCounts} from '../services/mobile/workspaceCounts.service.js';
import {mobileQaAgencyId,mobileQaScopeError,assertMobileQaThread,assertMobileQaConversation} from '../services/mobile/qaConversaScope.service.js';

const fail=(status,message)=>Object.assign(new Error(message),{status});
const mobile=fn=>async(req,res,next)=>{
  res.set('Cache-Control','no-store');
  try{if(!req.quickView.mobileDeviceSessionId)throw fail(403,'Sign into Auricwell mobile to use this feature.');await fn(req,res,next);}
  catch(error){if(error.status)return res.status(error.status).json({error:{message:error.message}});next(error);}
};
// Reuse the existing role, membership, secure-audience and deleted-message checks.
function invoke(handler,request,query={}) {
  const req=Object.assign(Object.create(request),{query:{...request.query,...query},params:{...request.params},headers:{...request.headers}});
  return new Promise((resolve,reject)=>{
    let status=200;const res={set(){return this;},status(value){status=value;return this;},json(body){if(status>=400)reject(fail(status,body?.error?.message || 'This view is unavailable.'));else resolve(body);return this;}};
    Promise.resolve(handler(req,res,reject)).catch(reject);
  });
}
function parseCursor(value) {
  if(!value)return null;
  try{const c=JSON.parse(Buffer.from(String(value),'base64url').toString());if(!Number.isFinite(new Date(c.at).getTime()) || !/^(chat|email|sms|threads|mentions|files):\d+$/.test(c.key))throw 0;return c;}catch{throw fail(400,'Invalid inbox cursor.');}
}
function countsFor(items) {return {total:items.length,unread:items.filter(i=>i.unread).length,needs:items.filter(i=>i.needsReply).length,sent:items.filter(i=>i.hasSent).length};}
const sortKey=item=>{const [kind,id]=String(item.key).split(':');return `${kind}:${String(id).padStart(20,'0')}`;};
const matches=(item,filter)=>filter==='unread'?item.unread:filter==='needs'?item.needsReply:filter==='sent'?item.hasSent:true;
export const getMobileInbox=mobile(async(req,res)=>{
  const userId=req.quickView.userId,includeArchived=req.query.includeArchived==='1',cursor=parseCursor(req.query.cursor);
  const suite=String(req.query.suite || 'all'),filter=String(req.query.filter || 'all');
  const qaAgencyId=mobileQaAgencyId(req),countsOnly=req.query.countsOnly==='1',includeCounts=countsOnly || req.query.includeCounts!=='0';
  // Unsent drafts never need received mail, chat history or attachment counts.
  // Recheck each agency and use the existing owner-scoped draft reader.
  if(suite==='drafts' && !countsOnly){
    const {listMobileAgencies}=await import('../services/mobile/agencyScope.service.js');const {listEmailDrafts}=await import('../services/emailDraft.service.js');
    const {agencies}=await listMobileAgencies(await User.findById(userId,{raw:true}));const items=[],allowed=agencies.filter(agency=>!qaAgencyId || Number(agency.id)===qaAgencyId);
    for(let offset=0;offset<allowed.length;offset+=4){const batch=await Promise.all(allowed.slice(offset,offset+4).map(async agency=>(await listEmailDrafts({id:userId,role:'provider',mobileDevice:true},agency.id)).map(draft=>({key:`draft:${draft.id}`,id:draft.id,kind:'draft',category:'drafts',agencyId:Number(agency.id),title:draft.subject || 'Untitled email',sender:draft.recipient || 'No recipient yet',preview:draft.preview,at:draft.updated_at,agencyName:agency.name}))));items.push(...batch.flat());}
    items.sort((a,b)=>new Date(b.at)-new Date(a.at));return res.json({items,counts:{drafts:countsFor(items)},nextCursor:null});
  }
  const needsChatRows=['all','direct','groups','channels','secure','threads','mentions','files'].includes(suite),needsEmailRows=['all','email','sms','groups','notices','unknown','spam'].includes(suite);
  const [rawThreads,[emails,emailCounts],archives]=await Promise.all([
    includeCounts || needsChatRows?invoke(qvListChatThreads,req,{agencyId:qaAgencyId || 'all',archive:includeArchived?'all':'active'}):[],
    !countsOnly && needsEmailRows?mobileConversaStore.emailInbox(userId,{includeArchived,beforeAt:cursor?.at,beforeKey:cursor?.key,suite,filter,agencyId:qaAgencyId,includeCounts}):includeCounts?mobileConversaStore.emailCounts(userId,includeArchived,qaAgencyId).then(counts=>[[],counts]):[[],[]],
    includeCounts || needsChatRows?mobileConversaStore.archives(userId):new Map()
  ]);
  let chats=(Array.isArray(rawThreads)?rawThreads:rawThreads.threads || []).filter(thread=>(!qaAgencyId||Number(thread.agency_id)===qaAgencyId)&&hasMobileThreadActivity(thread)).map(thread=>({...mobileThreadItem(thread,userId),archived:archives.has(`chat:${thread.thread_id}`)}));
  if(!includeArchived)chats=chats.filter(item=>!item.archived);
  const counts=countsOnly || !includeCounts?{}:await mobileConversaStore.extraCounts(userId,chats.filter(item=>!item.secure).map(item=>item.id));
  if(includeCounts){
  for(const category of ['direct','groups','channels','secure'])counts[category]=countsFor(chats.filter(i=>i.category===category || (category==='direct' && i.isGroupDirect)));
  for(const category of ['email','sms','unknown','spam','notices'])counts[category]={total:0,unread:0,needs:0,sent:0};
  for(const row of emailCounts){const key=row.category==='spam'?'spam':row.unknown && row.category!=='notices'?'unknown':row.category;for(const field of ['total','unread','needs','sent'])counts[key][field]+=(row[field]||0);}
  counts.all=['direct','groups','channels','secure','email','sms'].map(key=>counts[key]).reduce((sum,c)=>({total:sum.total+c.total,unread:sum.unread+c.unread,needs:sum.needs+c.needs,sent:sum.sent+(c.sent||0)}),{total:0,unread:0,needs:0,sent:0});
  }
  if(includeCounts) { const overlap=countsFor(chats.filter(i=>i.isGroupDirect)); for(const field of ['total','unread','needs','sent']) counts.all[field]-=overlap[field] || 0; }
  if(countsOnly)return res.json({counts});
  // Channel discovery belongs in Channels. Inbox contains conversations with activity.
  let availableChannels=[];
  if(suite==='channels' && (filter==='all' || includeCounts) && !qaAgencyId){
    const {listMobileAgencies}=await import('../services/mobile/agencyScope.service.js');const {agencies}=await listMobileAgencies(await User.findById(userId,{raw:true}));
    const data={channels:[]};
    for(let offset=0;offset<agencies.length;offset+=4){
      const batch=await Promise.all(agencies.slice(offset,offset+4).map(async agency=>{const result=await invoke(qvListChatChannels,req,{agencyId:String(agency.id)});return (result.channels || []).map(channel=>({...channel,agency_id:Number(agency.id),agency_name:agency.name,agency_logo_path:mobileAgencyIcon(agency)}));}));
      data.channels.push(...batch.flat());
    }
    availableChannels=(data.channels || []).filter(channel=>!chats.some(item=>item.id===Number(channel.thread_id || channel.id)) && (includeArchived || !archives.has(`chat:${channel.thread_id || channel.id}`))).map(channel=>({...mobileThreadItem({...channel,thread_id:channel.thread_id || channel.id,thread_type:'channel',channel_name:channel.name || channel.channel_name},userId),at:channel.updated_at || channel.created_at || null,preview:channel.description || 'Open this channel',join:!(channel.is_member===true || Number(channel.is_member)===1 || channel.isMember===true)}));
    if(includeCounts)counts.channels.total+=availableChannels.length;
  }
  let items=[...emails,...chats,...availableChannels].filter(item=>suite==='all'?!item.unknown && !['spam','notices'].includes(item.category):suite==='unknown'?item.unknown:(item.category===suite || (suite==='direct' && item.isGroupDirect)) && !item.unknown).filter(i=>matches(i,filter));
  if(['threads','mentions','files'].includes(suite)){
    const body=await invoke(suite==='threads'?qvListThreadsInbox:suite==='mentions'?qvListMentions:qvListFiles,req,{agencyId:'all',beforeAt:cursor?.at,beforeId:cursor?Number(cursor.key.split(':')[1]):undefined,limit:'100'});
    const byThread=new Map(chats.map(i=>[i.id,i]));
    const source=body.items || body.files || [];const ids=source.map(item=>Number(item.message_id)).filter(Number.isSafeInteger);const [views]=ids.length?await pool.execute(`SELECT message_id FROM chat_message_views WHERE user_id=? AND message_id IN(${ids.map(()=>'?').join(',')})`,[userId,...ids]):[[]];const viewed=new Set(views.map(row=>Number(row.message_id)));
    items=source.filter(i=>byThread.has(Number(i.thread_id))).map(item=>{
      const thread=byThread.get(Number(item.thread_id));
      const name=suite==='files'?item.original_filename:thread.title;
      return {...thread,...item,id:item.id || item.root_message_id || item.message_id,key:`${suite}:${item.id || item.root_message_id || item.message_id}`,threadId:Number(item.thread_id),kind:suite,title:name || thread.title,hasSent:suite==='threads'?!!item.has_sent:Number(item.sender?.id)===Number(userId),
        sender:suite==='files'?[item.sender?.first_name,item.sender?.last_name].filter(Boolean).join(' '):thread.title,
        preview:suite==='threads'?item.latest_reply?.body || item.root_body:suite==='files'?item.body_preview:item.body,
        at:item.latest_reply?.created_at || item.mentioned_at || item.created_at || thread.at,unread:suite==='threads'?Number(item.unread_reply_count)>0:(thread.forcedUnread || !viewed.has(Number(item.message_id))) && !item.is_read && Number(item.message_id)>thread.lastReadMessageId && Number(item.sender?.id)!==Number(userId),needsReply:suite==='files'?false:suite==='threads'?Number(item.latest_reply?.sender?.id)!==Number(userId):(thread.forcedUnread || !viewed.has(Number(item.message_id))) && !item.is_read && Number(item.message_id)>thread.lastReadMessageId};
    });
    items=items.filter(i=>matches(i,filter));
  }
  items.sort((a,b)=>new Date(b.at)-new Date(a.at) || sortKey(b).localeCompare(sortKey(a)));
  if(cursor)items=items.filter(i=>new Date(i.at)<new Date(cursor.at) || new Date(i.at).getTime()===new Date(cursor.at).getTime() && sortKey(i).localeCompare(cursor.key)<0);
  const page=items.slice(0,50),last=page.at(-1);
  res.json({items:page,counts,nextCursor:items.length>50 && last?Buffer.from(JSON.stringify({at:last.at,key:sortKey(last)})).toString('base64url'):null});
});
export const getMobileChannels=mobile(async(req,res)=>{
 if(mobileQaAgencyId(req))return res.json({channels:[]});
 const {listMobileAgencies}=await import('../services/mobile/agencyScope.service.js');
 const {agencies}=await listMobileAgencies(await User.findById(req.quickView.userId,{raw:true}));const channels=[];
 for(const agency of agencies){const result=await invoke(qvListChatChannels,req,{agencyId:String(agency.id)});channels.push(...(result.channels || []).map(channel=>({...channel,agencyId:Number(agency.id),agencyName:agency.name,agencyLogoUrl:mobileAgencyIcon(agency)})));}
 res.json({channels});
});
export const getMobilePreferences=mobile(async(req,res)=>res.json({preferences:await mobileConversaStore.preferences(req.quickView.userId)}));
export const patchMobilePreferences=mobile(async(req,res)=>res.json({preferences:await mobileConversaStore.savePreferences(req.quickView.userId,req.body || {})}));
export const patchMobileArchive=mobile(async(req,res)=>{
  const id=Number(req.params.id),kind=req.params.kind;if(!Number.isSafeInteger(id)||id<=0 || !['chat','email','sms'].includes(kind))throw fail(400,'Invalid conversation.');
  if(kind==='chat'){await assertMobileQaThread(req,id);await assertThreadAccess(req.quickView.userId,id,{requireActiveAgency:true});}
  else {const conversation=assertMobileQaConversation(req,await requireConversationAccess({id:req.quickView.userId,role:'provider',mobileDevice:true},id,{restrictBroadMailboxRole:true}));if(conversation.channel!==kind)throw fail(400,'Conversation does not match this category.');}
  await mobileConversaStore.archive(req.quickView.userId,kind,id,req.body.archived!==false);res.json({ok:true});
});
export const getMobileChatContext=mobile(async(req,res)=>{
  const id=Number(req.params.threadId);if(!Number.isSafeInteger(id)||id<=0)throw fail(400,'Invalid conversation.');
  await assertMobileQaThread(req,id);
  await assertThreadAccess(req.quickView.userId,id,{requireActiveAgency:true});
  const [[thread]]=await pool.execute(`SELECT t.id,t.name,t.agency_id,t.thread_type,t.message_channel,r.last_read_message_id,a.name AS agency_name,a.slug AS agency_slug,a.logo_path AS agency_logo_path FROM chat_threads t JOIN agencies a ON a.id=t.agency_id LEFT JOIN chat_thread_reads r ON r.thread_id=t.id AND r.user_id=? WHERE t.id=?`,[req.quickView.userId,id]);
  const family=await describeFamilySecureThread(req.quickView.userId,id);
  if(family)return res.json({...thread,...family,title:family.readOnly?'Previous secure conversation':'Shared secure messages',agencyLogoUrl:mobileAgencyIcon({name:thread.agency_name,slug:thread.agency_slug,logo_path:thread.agency_logo_path})});
  const [participants]=await pool.execute(`SELECT u.id,u.first_name,u.last_name,u.work_email,u.email,u.profile_photo_path FROM chat_thread_participants p JOIN users u ON u.id=p.user_id WHERE p.thread_id=?`,[id]);
  const others=participants.filter(p=>Number(p.id)!==Number(req.quickView.userId));
  res.json({...thread,agencyLogoUrl:mobileAgencyIcon({name:thread.agency_name,slug:thread.agency_slug,logo_path:thread.agency_logo_path}),title:thread.name || others.map(p=>[p.first_name,p.last_name].filter(Boolean).join(' ')).join(', ') || 'Conversation',participants:participants.map(p=>({...p,profile_photo_url:publicUploadsUrlFromStoredPath(p.profile_photo_path)}))});
});
export const getMobileFile=mobile(async(req,res,next)=>{
  const [[file]]=await pool.execute(`SELECT a.*,m.thread_id,t.message_channel FROM chat_message_attachments a JOIN chat_messages m ON m.id=a.message_id JOIN chat_threads t ON t.id=m.thread_id WHERE a.id=? AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=m.id AND d.user_id=?)`,[req.params.attachmentId,req.quickView.userId]);
  if(!file)throw fail(404,'File unavailable.');
  await assertMobileQaThread(req,file.thread_id);
  await assertThreadAccess(req.quickView.userId,file.thread_id,{requireActiveAgency:true});
  const user=await User.findById(req.quickView.userId);
  req.user={id:req.quickView.userId,role:user.role};
  return downloadChatAttachment(req,res,next);
});

export const patchMobileMessageState=mobile(async(req,res,next)=>{
  const id=Number(req.params.id),kind=req.params.kind;if(!Number.isSafeInteger(id)||id<=0 || !['chat','email','sms'].includes(kind))throw fail(400,'Invalid conversation.');
  if(req.body.read!==false)requireBodyReceiptEpoch(req.body,['lastReadMessageId','messageId','ticketMessageId','smsMessageLogId']);
  if(kind==='chat'){
    await assertMobileQaThread(req,id);
    await assertThreadAccess(req.quickView.userId,id,{requireActiveAgency:true});req.params.threadId=String(id);req.user={id:req.quickView.userId};
    return (req.body.read===false?markUnread:markRead)(req,res,next);
  }
  const conversation=assertMobileQaConversation(req,await requireConversationAccess({id:req.quickView.userId,role:'provider',mobileDevice:true},id,{restrictBroadMailboxRole:true}));
  if(conversation.channel!==kind)throw fail(400,'Conversation does not match this category.');
  // The canonical email owns personal receipts, independently of its work status.
  const ticket=await resolveConversationEmailTicket(conversation,pool);
  let receipt;
  if(ticket)receipt=await markSupportTicketReadOrdered({ticketId:ticket.id,userId:req.quickView.userId,
    unread:req.body.read===false,messageId:req.body.ticketMessageId,observedReadEpoch:req.body.observedReadEpoch});
  else if(req.body.read===false)receipt=await Conversation.markUnread(id,req.quickView.userId);
  else if(kind==='sms' && req.body.smsMessageLogId!=null)receipt=await Conversation.markSmsReadThrough(id,req.quickView.userId,req.body.smsMessageLogId,{observedReadEpoch:req.body.observedReadEpoch});
  else receipt=await Conversation.markRead(id,req.quickView.userId,{messageId:req.body.messageId,observedReadEpoch:req.body.observedReadEpoch});
  res.json({ok:true,readAcknowledged:receipt.applied,readEpoch:receipt.readEpoch});
});
export const postMobileViewed=mobile(async(req,res)=>{
  const threadId=Number(req.params.threadId),ids=req.body.messageIds;
  if(!Number.isSafeInteger(threadId)||threadId<=0 || !Array.isArray(ids)||ids.length>200 || !ids.length || ids.some(id=>!Number.isSafeInteger(id)||id<=0))throw fail(400,'Valid message IDs are required.');
  await assertMobileQaThread(req,threadId);
  await assertThreadAccess(req.quickView.userId,threadId,{requireActiveAgency:true});
  res.json(await recordPersonalMessageReads({ userId:req.quickView.userId,threadId,messageIds:ids,
    observedReadEpoch:req.body.observedReadEpoch,requireActiveAgency:true,strictAgencyId:mobileQaAgencyId(req) }));
});

export const getMobileMyWork=mobile(async(req,res)=>res.json(await getMobileDocumentationQueue(req)));
export const getMobileWorkspaceCounts=mobile(async(req,res)=>res.json(await getWorkspaceCounts(req)));

// Client composers use care assignments, never the staff directory or supplied addresses.
async function clinicalContactRequest(request,agencyId,clientId){
 const {listMobileAgencies}=await import('../services/mobile/agencyScope.service.js');
 const user=await User.findById(request.quickView.userId,{raw:true}),{agencies}=await listMobileAgencies(user);
 if(!agencies.some(agency=>Number(agency.id)===Number(agencyId)))throw fail(403,'This workspace is unavailable.');
 return Object.assign(Object.create(request),{user,quickView:{...request.quickView,agencyId:Number(agencyId)},mobileClinical:undefined,
  query:{agencyId:Number(agencyId)},body:{...request.body,agencyId:Number(agencyId)},params:{clientId:String(clientId)},headers:{...request.headers,'x-agency-id':String(agencyId)}});
}
async function listMobileSmsLines(req) {
  if (mobileQaAgencyId(req)) throw mobileQaScopeError();
  const { listMobileAgencies } = await import('../services/mobile/agencyScope.service.js');
  const { listClinicalSmsLines } = await import('../services/clinicalSmsDirectory.service.js');
  const userId = req.quickView.userId;
  const user = await User.findById(userId, { raw: true });
  if (!user) throw fail(403, 'This workspace is unavailable.');
  const { agencies } = await listMobileAgencies(user);
  const agencyIds = new Set(agencies.map(agency => Number(agency.id)));
  return (await listClinicalSmsLines(userId)).filter(line => agencyIds.has(Number(line.agencyId)));
}

export const getMobileSmsLines = mobile(async (req, res) => {
  res.json({ lines: await listMobileSmsLines(req) });
});

export const getMobileSmsRecipients = mobile(async (req, res) => {
  const agencyId = Number(req.query.agencyId);
  const numberId = Number(req.query.numberId);
  const lines = await listMobileSmsLines(req);
  if (!lines.some(line => Number(line.agencyId) === agencyId && Number(line.numberId) === numberId)) {
    throw fail(403, 'Choose an available provider line for this organization.');
  }
  const { findConfirmedSmsRecipients, browseConfirmedSmsRecipients } = await import('../services/clinicalSmsDirectory.service.js');
  if (req.query.browse === '1') {
    return res.json(await browseConfirmedSmsRecipients({
      userId: req.quickView.userId, agencyId, numberId, query: req.query.q, cursor: req.query.cursor
    }));
  }
  res.json({ recipients: await findConfirmedSmsRecipients({
    userId: req.quickView.userId, agencyId, numberId, query: req.query.q
  }) });
});

export const getMobileSubmissionStatus = mobile(async (req, res, next) => {
  const lines = await listMobileSmsLines(req);
  const { readSubmissionStatus } = await import('./conversaSubmissionStatus.controller.js');
  const scoped = Object.assign(Object.create(req), { user: { id: req.quickView.userId, role: 'quick_view' },
    conversaMobileLineIds: new Set(lines.map(line => Number(line.numberId))),
    conversaMobileAgencyIds: new Set(lines.map(line => Number(line.agencyId))) });
  return readSubmissionStatus(scoped, res, next);
});

export const postMobileSms = mobile(async (req, res, next) => {
  const { clientId, guardianUserId, body } = req.body || {};
  const numberId = Number(req.body?.numberId);
  const lines = await listMobileSmsLines(req);
  if (!lines.some(line => Number(line.numberId) === numberId)) {
    throw fail(403, 'Choose an available provider line for this organization.');
  }
  const { sendMessage } = await import('./message.controller.js');
  const scoped = Object.assign(Object.create(req), {
    user: { id: req.quickView.userId },
    body: { clientId, guardianUserId, body, numberId, startNewConversation: true,
      ...(req.body?.conversaIntentId != null ? { conversaIntentId:req.body.conversaIntentId } : {}) }
  });
  return sendMessage(scoped, res, next);
});

export const getMobileClientRecipients=mobile(async(req,res)=>{
 const channel=String(req.query.channel || 'secure');if(!['secure','sms'].includes(channel))throw fail(400,'Choose Secure messages or Texts.');
 const query=String(req.query.q || '').trim().slice(0,100),user=await User.findById(req.quickView.userId,{raw:true});
 const {listMobileAgencies}=await import('../services/mobile/agencyScope.service.js');const {agencies}=await listMobileAgencies(user);
 const {requireNarrivaAgency}=await import('../services/narrivaAccess.service.js');
 const {getMobileClientSummary}=await import('./mobileClinical.controller.js');const contacts=[];
 const page=Math.max(0,Math.min(1000,Number(req.query.page)||0));if(!Number.isInteger(page))throw fail(400,'Invalid client page.');let more=false;
 for(const agency of agencies){
  try{await requireNarrivaAgency({...user},agency.id);}catch(error){if([403,404].includes(error.status))continue;throw error;}
  const assignment=clinicalClientAssignmentSql({providerId:user.id,agencyId:agency.id});
  const [clients]=await pool.execute(`SELECT c.id FROM clients c WHERE c.client_type IN('clinical','school')
   AND (c.agency_id=? OR EXISTS(SELECT 1 FROM client_agency_assignments ca WHERE ca.client_id=c.id AND ca.agency_id=? AND ca.is_active=1))
   AND ${assignment.sql}
   AND (?='' OR LOCATE(?,c.full_name)>0) ORDER BY c.id DESC LIMIT 21 OFFSET ${page*20}`,[agency.id,agency.id,...assignment.params,query,query]);
  if(clients.length>20)more=true;
  for(const client of clients.slice(0,20)){
   try{const summary=await invoke(getMobileClientSummary,await clinicalContactRequest(req,agency.id,client.id));
    const choices=(summary.contacts || []).filter(person=>person.channels?.[channel]);
    if(channel==='secure'&&!choices.length)choices.push({key:'review',relationship:'Portal access needs review',secureReason:summary.secureMessaging?.reason});
    for(const person of choices)contacts.push({id:`${agency.id}:${client.id}:${person.key}`,clientId:client.id,agencyId:Number(agency.id),agencyName:agency.name,agencyLogoUrl:mobileAgencyIcon(agency),recipientKey:person.key,displayName:summary.client.maskedName,age:summary.client.age,relationship:person.relationship,contactName:person.maskedName,requiresInvitation:person.secureInvitation===true,unavailable:person.key==='review',reason:person.secureReason || null});
   }catch(error){if(![403,404].includes(error.status))throw error;}
  }
 }
 res.json({contacts,limit:20,nextPage:more?page+1:null});
});
export const postMobileClientContact=mobile(async(req,res,next)=>{
 const {resolveMobileClientContact,sendMobileClientContact}=await import('./mobileClinical.controller.js');
 const scoped=await clinicalContactRequest(req,req.body.agencyId,req.params.clientId);
 return (req.params.action==='send'?sendMobileClientContact:resolveMobileClientContact)(scoped,res,next);
});

export const postMobileKnownSender=mobile(async(req,res)=>{
 const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<=0)throw fail(400,'Choose an email conversation.');
 const conversation=assertMobileQaConversation(req,await requireConversationAccess({id:req.quickView.userId,role:'provider',mobileDevice:true},id,{restrictBroadMailboxRole:true}));
 if(conversation.channel!=='email')throw fail(400,'Choose an email sender.');
 const [[sender]]=await pool.execute('SELECT email,display_name FROM communication_participants WHERE conversation_id=? ORDER BY is_primary DESC,id LIMIT 1',[id]);
 if(!sender?.email)throw fail(422,'This email has no sender address to save.');
 const {default:Contact}=await import('../models/UserCommunicationContact.model.js');
 const contact=await Contact.upsertSafe({agencyId:conversation.agency_id,ownerUserId:req.quickView.userId,email:sender.email,displayName:sender.display_name || null,source:'mark_known'});
 if(contact?.trust_status==='blocked')throw fail(409,'This sender is blocked. Review the blocked-contact setting before making them known.');
 res.json({ok:true,contact:{id:contact.id,email:contact.email,displayName:contact.display_name}});
});

// A personal sender preference: never block an address for an entire agency,
// change a shared ticket, or classify mail from its subject/body.
export const postMobileSpam=mobile(async(req,res)=>{
 const id=Number(req.params.id),userId=Number(req.quickView.userId);
 if(!Number.isSafeInteger(id)||id<=0 || req.body?.confirmed!==true)throw fail(400,'Confirm the email sender to mark as spam.');
 const conversation=assertMobileQaConversation(req,await requireConversationAccess({id:userId,role:'provider',mobileDevice:true},id,{restrictBroadMailboxRole:true}));
 if(conversation.channel!=='email' || !Number(conversation.is_unknown_sender))throw fail(409,'Only an unknown email sender can be marked as spam here.');
 const [[sender]]=await pool.execute('SELECT email,display_name FROM communication_participants WHERE conversation_id=? ORDER BY is_primary DESC,id LIMIT 1',[id]);
 if(!sender?.email)throw fail(422,'This email has no sender address.');
 const [[internal]]=await pool.execute(`SELECT id FROM users WHERE CONVERT(LOWER(TRIM(?)) USING utf8mb4) COLLATE utf8mb4_unicode_ci IN(CONVERT(LOWER(TRIM(email)) USING utf8mb4) COLLATE utf8mb4_unicode_ci,CONVERT(LOWER(TRIM(work_email)) USING utf8mb4) COLLATE utf8mb4_unicode_ci,CONVERT(LOWER(TRIM(personal_email)) USING utf8mb4) COLLATE utf8mb4_unicode_ci) LIMIT 1`,[sender.email]);
 const {default:Contact}=await import('../models/UserCommunicationContact.model.js');
 const existing=await Contact.findByEmail({agencyId:conversation.agency_id,ownerUserId:userId,email:sender.email});
 if(internal || existing?.trust_status==='safe')throw fail(409,'This sender is known. Review their contact settings instead.');
 await Contact.block({agencyId:conversation.agency_id,ownerUserId:userId,email:sender.email,displayName:sender.display_name,reason:'Marked as spam by the recipient',blockedByUserId:userId});
 res.json({ok:true});
});
