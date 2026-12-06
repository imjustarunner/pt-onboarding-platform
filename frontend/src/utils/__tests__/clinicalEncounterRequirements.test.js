import { expect, it } from 'vitest';
import { clinicalClientPresent, mentalStatusOmissionReason } from '../clinicalEncounterRequirements.js';
it('explains the absence of an MSE independently from the service having occurred',()=>{
 const present=clinicalClientPresent({structuredChart:{participantsMode:'Others (client not present)',participantsDetail:'Mother'}});
 expect(present).toBe(false);
 expect(mentalStatusOmissionReason({serviceCode:'90791',clientPresent:present,reason:'90791'})).toContain('Client was not present');
 expect(mentalStatusOmissionReason({serviceCode:'90791',clientPresent:true})).toBeNull();
 expect(mentalStatusOmissionReason({serviceCode:'90791',reason:'90791'})).toContain('reason was not recorded');
 expect(mentalStatusOmissionReason({serviceCode:'H0031',clientPresent:true})).toBe('Not performed for H0031.');
});
