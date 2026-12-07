// Execute only on an approved protected reporting source, or on the isolated synthetic stage.
// Writes internal record references only. Never prints clinical text or changes chart data.
import { open } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import mainPool from '../src/config/database.js';
import clinicalPool from '../src/config/clinicalDatabase.js';
import { intakeDraftContext, intakeDiagnoses, isImportedIntake } from '../src/services/intakeDraftReview.service.js';
import { importedDiagnosisFindings } from '../src/services/importedDiagnosisAudit.service.js';

const {values}=parseArgs({options:{agency:{type:'string'},output:{type:'string'}}});
const agency=Number(values.agency);
if (!Number.isSafeInteger(agency) || agency<=0 || !values.output) throw Error('Supply --agency ID and --output NEW_PROTECTED_FILE.');
const file=await open(values.output,'wx',0o600);
const record=data=>file.writeFile(JSON.stringify(data)+'\n');
const importedClients=new Set();
let findings=0, imports=0, unreadable=0;
async function inspect(row,kind,rows,options={}) {
  const flags=importedDiagnosisFindings(rows,options);
  if (!rows.length) flags.push('no_structured_diagnoses');
  if (flags.length) findings++;
  await record({agencyId:agency,clientId:row.client_id,source:kind,recordId:row.id,status:row.status || null,findings:flags});
}
let main, clinical;
try {
  main=await mainPool.getConnection(); clinical=await clinicalPool.getConnection();
  for (const db of [main,clinical]) await db.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
  const [marked]=await main.execute("SELECT id FROM clients WHERE agency_id=? AND JSON_CONTAINS_PATH(onboarding_docs_json,'one','$.recordsImport')",[agency]);
  for(const row of marked) importedClients.add(Number(row.id));
  let cursor=0;
  for (;;) {
    const [batch]=await main.execute(`SELECT id,client_id,service_code,status,session_context_enc,suggested_dx_json,confirmed_dx_json
      FROM client_intake_note_drafts WHERE agency_id=? AND id>? ORDER BY id LIMIT 100`,[agency,cursor]);
    if (!batch.length) break;
    for (const row of batch) {
      cursor=row.id;
      let context;
      try { context=intakeDraftContext(row); }
      catch { unreadable++;await record({agencyId:agency,clientId:row.client_id,source:'intake_provenance_unreadable',recordId:row.id});continue; }
      if (!isImportedIntake(context) && context.source!=='ehr_transition_import') continue;
      importedClients.add(Number(row.client_id));imports++;
      const options={serviceCode:row.service_code,sourceText:context.historicalImport?.sourceText || context.sourceReview?.sourceText || ''};
      for(const [field,label] of [['suggested_dx_json','suggested'],['confirmed_dx_json','confirmed']]){
        if(!row[field] && label==='confirmed') continue;
        if(row[field]) { try{JSON.parse(row[field]);}catch{unreadable++;await record({agencyId:agency,clientId:row.client_id,source:'malformed_'+label,recordId:row.id});continue;} }
        await inspect(row,'intake_'+label,intakeDiagnoses(row[field]),options);
      }
    }
  }
  const [plans]=await clinical.execute(`SELECT id,client_id,status FROM clinical_treatment_plans WHERE agency_id=?
    AND (LEFT(source_tool_id,22)='ehr_transition_import:' OR LEFT(source_tool_id,22)='client_records_import:') ORDER BY id`,[agency]);
  for(const row of plans) {
    imports++;importedClients.add(Number(row.client_id));
    const [dx]=await clinical.execute(`SELECT d.icd10_code,d.description,pd.justification FROM clinical_treatment_plan_diagnoses pd
      JOIN clinical_diagnoses d ON d.id=pd.diagnosis_id AND d.agency_id=? AND d.client_id=? WHERE pd.treatment_plan_id=?`,[agency,row.client_id,row.id]);
    await inspect(row,'imported_plan',dx);
  }
  for(const clientId of importedClients) {
    const [dx]=await clinical.execute('SELECT id,icd10_code,description,justification,is_active FROM clinical_diagnoses WHERE agency_id=? AND client_id=?',[agency,clientId]);
    for(const row of dx) await inspect({client_id:clientId,id:row.id}, Number(row.is_active)?'active_chart_row':'historical_chart_row',[row]);
    if (!dx.length) await record({agencyId:agency,clientId,source:'chart_has_no_diagnosis_rows'});
  }
  await record({summary:true,agencyId:agency,importSources:imports,importedCharts:importedClients.size,flaggedRecordSections:findings,unreadable,
    coverage:'Import markers, intake suggestions/confirmations, imported plan links and chart diagnosis rows. Compare original chart evidence before correction.'});
  console.log(JSON.stringify({importSources:imports,importedCharts:importedClients.size,flaggedRecordSections:findings,unreadable}));
} finally {
  for (const db of [main,clinical]) if(db){await db.rollback();db.release();}
  await file.close();await Promise.all([mainPool.end(),clinicalPool.end()]);
}
