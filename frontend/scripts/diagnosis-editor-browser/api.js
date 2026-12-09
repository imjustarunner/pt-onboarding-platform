// Fixture transport. No application requests or credentials are used.
const date='2026-12-09T16:00:00.000Z';
const rows=['F43.22','F41.1','Z63.4'].map((icd10_code,i)=>({id:i+11,icd10_code,is_primary:i===0?1:0,description:['Adjustment disorder with anxiety','Generalized anxiety disorder','Family circumstance'][i],justification:'Synthetic justification for diagnosis '+(i+1)}));
const event={source:'signed_intake:20',at:date,actorUserId:5};
const set={key:'example-3',id:3,source:'chart',actorUserId:5,recordedAt:date,changes:{event,lineage:Object.fromEntries(rows.map(row=>[row.icd10_code,{added:event,changed:event}]))},diagnoses:rows.map(row=>({icd10Code:row.icd10_code,isPrimary:!!row.is_primary,description:row.description,justification:row.justification}))};
const approval={eventMonths:[{code:'F43.22',description:rows[0].description,month:''}],contentHash:'synthetic-revision',providerApproved:false,supervisorUserId:6,supervisorRequired:true};
export default {
  async get(path) {
    if(path.endsWith('/approval'))return {data:{approval,planStatus:'draft',canProviderSign:true}};
    if(path.endsWith('/clinical-context'))return {data:{diagnoses:rows,diagnosisSets:[set],diagnosisSource:{kind:'chart',setId:3,documentedAt:'2026-12-09',reference:event.source},revision:3,baseFingerprint:'fixture',canSetCurrent:true}};
    throw Error('Unexpected fixture read '+path);
  },
  async post(path,body) {
    if(path.endsWith('/provider-review')){
      window.fixtureSignature=body;
      return {data:{approval:{...approval,providerApproved:true},planStatus:'draft'}};
    }
    if(path.endsWith('/diagnosis-search'))return {data:{results:[]}};
    throw Error('Unexpected fixture write '+path);
  }
};
