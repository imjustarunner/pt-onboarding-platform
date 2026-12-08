// Native internal root-draft synchronization. No localStorage/sessionStorage.
// A server-side review fence is persisted BEFORE dispatch so a lost response,
// reload or second tab cannot silently turn a prior send into an ordinary draft.
// It is not proof of delivery, nor a transport idempotency implementation.
export function createConversaNativeDraftSync({ api, canUse, onChange, debounceMs = 350 }) {
  const entries = new Map();
  let active = null, generation = 0;
  const key = scope => JSON.stringify([scope.actorId, scope.agencyId, scope.threadId]);
  const current = e => entries.get(e.key)===e && e.generation===generation && canUse(e.scope);
  const config = e => ({params:{agencyId:e.scope.agencyId,expectedActorId:e.scope.actorId},skipStoredAgency:true,skipGlobalLoading:true,skipAuthRedirect:true});
  const path = e => `/chat/threads/${e.scope.threadId}/draft`;
  const evidenceConfig = e => ({...config(e),params:{...config(e).params,reviewEvidence:'1'}});
  const evidence = data => data?.sendEvidence && data.sendEvidence.revision===data.revision && data.sendEvidence.kind==='recorded' && Number.isSafeInteger(data.sendEvidence.messageId) && data.sendEvidence.messageId>0
    ? {kind:'recorded',messageId:data.sendEvidence.messageId,revision:data.revision}
    : {kind:data?.sendEvidence&&data.sendEvidence.revision===data.revision&&data.sendEvidence.kind==='unknown'?'unknown':'unavailable'};
  const notify = e => {if(active===e&&current(e))onChange({state:e.state,body:e.body,revision:e.revision,reviewRequired:e.reviewRequired,receiptCheck:e.receiptCheck===true,sendEvidence:e.sendEvidence||null});};
  const dirty = e => e.body!==e.saved || e.reviewRequired!==e.savedReview;
  const schedule = e => {clearTimeout(e.timer);if(!e.reviewRequired&&e.state!=='conflict'&&e.revision!=null)e.timer=setTimeout(()=>void flushEntry(e),debounceMs);};
  function edit(body){const e=active;if(!e||!current(e)||e.reviewRequired||typeof body!=='string'||e.body===body)return;e.body=body;e.edits++;if(e.state==='unsupported')return;if(e.state!=='conflict'&&e.revision!=null)e.state='dirty';notify(e);schedule(e);}
  async function load(e,{choice}={}){
    if(!current(e))return false;
    const initial=e.body, edits=e.edits, activation=e.activation, previousSaved=e.saved, previouslyLoaded=e.loaded, previousRevision=e.knownRevision;
    const isLatest=()=>current(e)&&e.activation===activation&&active===e;
    try{
      const {data}=await api.get(path(e),config(e));
      if(!isLatest())return false;
      if(!Number.isSafeInteger(data?.revision)||data.revision<0||typeof data.body!=='string'||typeof data.reviewRequired!=='boolean')throw Error('Invalid draft receipt');
      const typedDuringRead=e.body!==initial||e.edits!==edits;
      const localChanges=typedDuringRead||(previouslyLoaded?e.body!==previousSaved:!!e.body);
      const remoteChanged=previouslyLoaded?data.revision!==previousRevision:data.revision>0;
      e.revision=data.revision;e.knownRevision=data.revision;e.loaded=true;e.dispatchFence=data.dispatchFence===true;
      e.saved=data.body;e.savedReview=data.reviewRequired;e.reviewRequired=data.reviewRequired;e.receiptCheck=data.receiptCheck===true;e.sendEvidence=null;
      // A tombstone is a revision, not an absent draft. Reopening a clean
      // cached draft must honor a later clear from another surface. Divergent
      // unsaved local writing is retained as an explicit conflict, even if
      // the remote body is empty. A review latch is never silently replaced.
      if(!choice&&localChanges&&remoteChanged&&e.body!==data.body){
        e.state=data.reviewRequired?'review':'conflict';notify(e);return false;
      }
      if(choice==='remote'||(!choice&&!localChanges))e.body=data.body;
      e.state=e.reviewRequired?'review':dirty(e)?'dirty':'saved';notify(e);
      if(e.state==='dirty')schedule(e);return !e.reviewRequired;
    }catch(error){if(isLatest()){
      if ([401,403,404].includes(error?.response?.status)) {e.body='';e.saved='';e.revision=null;e.knownRevision=null;e.loaded=false;e.dispatchFence=false;e.reviewRequired=false;e.savedReview=false;}
      e.state=error?.response?.data?.error?.code==='DRAFT_NOT_SUPPORTED'?'unsupported':'error';notify(e);
    }return false;}
  }
  async function flushEntry(e,{resolveReview=false}={}){
    clearTimeout(e.timer);
    if(!current(e))return false;
    if(e.loading)await e.loading;
    if(!current(e)||['conflict','unsupported'].includes(e.state)||e.revision==null)return false;
    if(e.inFlight){const ok=await e.inFlight;return ok&&current(e)?flushEntry(e,{resolveReview}):false;}
    if(!dirty(e)){e.state=e.reviewRequired?'review':'saved';notify(e);return true;}
    if(e.savedReview&&!resolveReview)return false;
    const body=e.body,revision=e.revision,reviewRequired=e.reviewRequired;
    e.state='saving';notify(e);
    const operation=(async()=>{
      try{
        const {data}=await api.put(path(e),{revision,body,reviewRequired,resolveReview},config(e));
        if(!current(e))return false;
        if(data?.revision!==revision+1||data.reviewRequired!==reviewRequired)throw Error('Invalid save receipt');
        e.revision=data.revision;e.knownRevision=data.revision;e.loaded=true;e.saved=body;e.savedReview=reviewRequired;e.sendEvidence=null;e.state=e.reviewRequired?'review':dirty(e)?'dirty':'saved';notify(e);return true;
      }catch(error){if(current(e)){if([401,403,404].includes(error?.response?.status)){e.body='';e.saved='';e.revision=null;e.knownRevision=null;e.loaded=false;e.dispatchFence=false;e.reviewRequired=false;e.savedReview=false;}e.state=error?.response?.status===409?'conflict':'error';notify(e);}return false;}
    })();
    e.inFlight=operation;const ok=await operation;if(e.inFlight===operation)e.inFlight=null;
    if(ok&&current(e)&&dirty(e)&&!e.reviewRequired)return flushEntry(e,{resolveReview});return ok;
  }
  function deactivate(){
    const e=active;active=null;
    if(!e)return;
    e.activation++;clearTimeout(e.timer);
    if(current(e)&&!e.loading&&e.revision!=null&&dirty(e)&&!e.reviewRequired)e.leaving=flushEntry(e);
  }
  function open(scope,body=''){
    const k=key(scope);
    if(active?.key===k&&current(active))return active.loading||Promise.resolve(true);
    deactivate();if(!canUse(scope))return Promise.resolve(false);
    let e=entries.get(k);
    if(!e){e={scope:{...scope},key:k,generation,edits:0,activation:0,body,revision:null,knownRevision:null,loaded:false,dispatchFence:false,receiptCheck:false,sendEvidence:null,saved:'',reviewRequired:false,savedReview:false,state:'loading',timer:null,inFlight:null,loading:null};entries.set(k,e);}
    active=e;
    const activation=++e.activation;
    const previous=e.leaving||e.inFlight;
    const start=()=>{
      if(active!==e||!current(e)||e.activation!==activation)return false;
      e.leaving=null;
      // An existing clean entry is authoritative only after a fresh read;
      // do not import a stale component-local cache over its saved baseline.
      if(!e.loaded&&!dirty(e))e.body=body;
      e.revision=null;
      e.state='loading';
      // Do not display a cached server body before fresh draft authorization.
      onChange({state:'loading',body,revision:null,reviewRequired:false});
      return load(e);
    };
    const p=previous?Promise.resolve(previous).then(start):Promise.resolve(start());
    e.loading=p;
    p.finally(()=>{if(e.loading===p)e.loading=null;});
    return p;
  }
  async function resolve(choice){const e=active;if(!e||!current(e)||!['local','remote'].includes(choice)||e.inFlight||e.loading)return false;const ok=await load(e,{choice});return ok&&(choice==='remote'||await flushEntry(e));}
  async function retry(){const e=active;if(!e||!current(e)||e.inFlight||e.loading||e.reviewRequired)return false;if(e.revision==null){const ok=await load(e);if(!ok)return false;}return flushEntry(e);}
  async function prepareSend(){
    const e=active;if(!e)return null;
    if(e.loading)await e.loading;
    if(!current(e)||active!==e)return false;
    if(e.state==='unsupported')return null;
    if(e.reviewRequired||!await flushEntry(e)||!current(e)||active!==e||e.reviewRequired)return false;
    e.reviewRequired=true;
    if(!await flushEntry(e)||!current(e)||active!==e){if(current(e)&&e.revision!=null){e.state='review';notify(e);}return false;}
    return {entry:e,body:e.body,revision:e.revision,dispatch:e.dispatchFence?{
      expectedActorId:e.scope.actorId,agencyId:e.scope.agencyId,threadId:e.scope.threadId,revision:e.revision
    }:null};
  }
  async function finishPrepared(ticket, discard){
    const e=ticket?.entry;if(!e||!current(e)||e.body!==ticket.body||e.revision!==ticket.revision||!e.savedReview)return false;
    const previous=e.body;if(discard)e.body='';e.reviewRequired=false;e.state='dirty';notify(e);
    const ok=await flushEntry(e,{resolveReview:true});
    if(!ok&&current(e)&&e.revision!=null){e.body=previous;e.reviewRequired=true;e.state='review';notify(e);}return ok;
  }
  async function resolveReview(discard=false){
    const e=active;if(!e||!current(e)||e.inFlight||e.loading)return false;
    const local=e.body, activation=e.activation, revision=e.revision;
    const valid=()=>current(e)&&e.body===local&&active===e&&e.activation===activation;
    try{
      const {data}=await api.get(path(e),e.receiptCheck?evidenceConfig(e):config(e));
      if(!valid())return false;
      if(!Number.isSafeInteger(data?.revision)||data.revision<0||typeof data.body!=='string'||typeof data.reviewRequired!=='boolean')throw Error('Invalid draft receipt');
      if(e.receiptCheck&&revision!=null&&data.revision!==revision){e.sendEvidence={kind:'changed'};e.state='review';notify(e);return false;}
      e.revision=data.revision;e.knownRevision=data.revision;e.loaded=true;e.dispatchFence=data.dispatchFence===true;e.saved=data.body;e.savedReview=data.reviewRequired;e.reviewRequired=data.reviewRequired;
      e.receiptCheck=data.receiptCheck===true;
      e.sendEvidence=e.receiptCheck&&data.reviewRequired?evidence(data):null;
      if(!discard&&e.sendEvidence?.kind==='recorded'){e.state='review';notify(e);return false;}
      if(data.body!==local&&!(discard&&!data.body&&!data.reviewRequired)){
        e.state='conflict';notify(e);return false;
      }
      if(discard)e.body='';e.reviewRequired=false;e.state='dirty';notify(e);
      const ok=await flushEntry(e,{resolveReview:true});
      if(!ok&&current(e)&&e.revision!=null){e.body=local;e.reviewRequired=true;e.state='review';notify(e);}return ok;
    }catch(error){if(valid()){
      if([401,403,404].includes(error?.response?.status)){e.body='';e.saved='';e.revision=null;e.knownRevision=null;e.loaded=false;e.dispatchFence=false;e.receiptCheck=false;e.reviewRequired=false;e.savedReview=false;e.state='error';e.sendEvidence=null;}
      else e.state='review';notify(e);
    }return false;}
  }
  // Explicit, scoped evidence request only. Do not block normal reads or
  // alter a saved revision merely because an acceptance receipt is absent.
  async function checkReviewEvidence(){
    const e=active;if(!e||!current(e)||!e.reviewRequired||!e.receiptCheck||e.loading||e.inFlight||e.checkingReceipt)return false;
    const revision=e.revision,activation=e.activation,body=e.body;
    const valid=()=>current(e)&&active===e&&e.activation===activation&&e.revision===revision&&e.body===body&&e.reviewRequired;
    e.checkingReceipt=true;e.sendEvidence={kind:'checking'};notify(e);
    try{
      const {data}=await api.get(path(e),evidenceConfig(e));
      if(!valid())return false;
      if(data?.revision!==revision||data.reviewRequired!==true||data.body!==e.saved){e.sendEvidence={kind:'changed'};notify(e);return false;}
      e.sendEvidence=evidence(data);notify(e);return e.sendEvidence.kind==='recorded';
    }catch(error){if(valid()){
      if([401,403,404].includes(error?.response?.status)){e.body='';e.saved='';e.revision=null;e.knownRevision=null;e.loaded=false;e.dispatchFence=false;e.receiptCheck=false;e.reviewRequired=false;e.savedReview=false;e.state='error';e.sendEvidence=null;}
      else e.sendEvidence={kind:'unavailable'};
      notify(e);
    }return false;}finally{e.checkingReceipt=false;}
  }
  function reset(){generation++;for(const e of entries.values())clearTimeout(e.timer);entries.clear();active=null;}
  return {open,edit,deactivate,prepareSend,clearSent:ticket=>finishPrepared(ticket,true),cancelPrepared:ticket=>finishPrepared(ticket,false),resolve,resolveReview,checkReviewEvidence,retry,reset,
    flush:()=>active?flushEntry(active):Promise.resolve(true),hasUnsaved:()=>[...entries.values()].some(e=>e.state!=='unsupported'&&(dirty(e)||e.inFlight)),active:()=>!!active&&current(active)};
}
