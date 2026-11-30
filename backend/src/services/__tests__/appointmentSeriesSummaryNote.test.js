import {it,expect,vi} from 'vitest';
vi.mock('../../config/clinicalDatabase.js',()=>({default:{}}));
import {seriesSummaryDocumentation,seriesCancellationSummary} from '../appointmentSeriesSummaryNote.service.js';
const actor={actorUserId:7,seriesSummaryOperationId:'operation-1'};
const appointment={id:2,agencyId:3,clinicalSessionId:22};
const review={documentationMode:'series_summary',summaryNarrative:'All future recurring visits canceled.',items:[{id:1},{id:2}]};
const operation={id:'operation-1',client_id:11,review_json:review};
function fixtures(){return {db:{execute:vi.fn(async(sql)=>{
 if(sql.includes('guardian_service_cancellations'))return [[operation]];
 if(sql.includes('appointment_participants'))return [[{client_id:11}]];
 if(sql.includes('appointment_change_workflows'))return [[{result_json:{noteId:99}}]];
 throw Error(sql);
})},clinical:{execute:vi.fn(async(sql)=>sql.includes('FROM clinical_notes')?[[{id:99}]]:[[{id:22,client_id:11}]])}};}
it('leaves individual cancellations and legacy jobs on their original documentation path',async()=>{
 const {db}=fixtures();expect(await seriesSummaryDocumentation(appointment,{}, {actorUserId:7},db)).toBeNull();expect(db.execute).not.toHaveBeenCalled();
});
it('writes the one reviewed summary only at the first canceled appointment',async()=>{
 const {db,clinical}=fixtures();expect(await seriesSummaryDocumentation({...appointment,id:1},{staffSeriesOperationId:'operation-1'},actor,db,{clinical})).toEqual({narrative:review.summaryNarrative,operationId:'operation-1'});expect(clinical.execute).not.toHaveBeenCalled();
});
it('references the signed anchor note and credits the current canceled session rather than the anchor session',async()=>{
 const {db,clinical}=fixtures();expect(await seriesSummaryDocumentation(appointment,{staffSeriesOperationId:'operation-1'},actor,db,{clinical})).toEqual({reference:{appointmentId:1,noteId:99,operationId:'operation-1'},attendanceNotes:[{id:99,clientId:11,clinicalSessionId:22}]});
 expect(clinical.execute).toHaveBeenCalledWith(expect.stringContaining('seriesCancellationOperationId'),[99,3,11,7,'1','operation-1']);
});
it('does not let a request-body flag suppress a note',async()=>{
 const {db}=fixtures();expect(await seriesSummaryDocumentation(appointment,{seriesSummaryOperationId:'operation-1'}, {actorUserId:7},db)).toBeNull();
});
it.each(['wrong operation','another client','missing anchor','unsigned or deleted anchor'])('fails closed for %s',async scenario=>{
 const {db,clinical}=fixtures();const execute=db.execute.getMockImplementation();
 if(scenario==='another client')db.execute.mockImplementation((sql,args)=>sql.includes('appointment_participants')?[[{client_id:12}]]:execute(sql,args));
 if(scenario==='missing anchor')db.execute.mockImplementation((sql,args)=>sql.includes('appointment_change_workflows')?[[]]:execute(sql,args));
 if(scenario==='unsigned or deleted anchor')clinical.execute.mockResolvedValue([[]]);
 await expect(seriesSummaryDocumentation(appointment,{staffSeriesOperationId:scenario==='wrong operation'?'other':'operation-1'},actor,db,{clinical})).rejects.toHaveProperty('status',409);
});
it('lists every affected date in the single reviewable summary',()=>expect(seriesCancellationSummary([{when:'December 7'},{when:'December 14'}])).toContain('All 2 future recurring scheduled sessions listed below are canceled.'));
