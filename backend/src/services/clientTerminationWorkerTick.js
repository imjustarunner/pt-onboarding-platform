// Retired/preview binaries must never poll provider-scoped termination work.
export function createClientTerminationWorkerTick({canRun,processPending,warn=console.warn}){
 let running=false;
 return async()=>{
  if(running)return false;running=true;
  try{if(!await canRun())return false;await processPending();return true;}
  catch(error){warn('[client termination schedule] Worker failed',error?.code||'CLEANUP_FAILED');return false;}
  finally{running=false;}
 };
}
