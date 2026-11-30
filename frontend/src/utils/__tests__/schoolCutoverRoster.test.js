import { expect, it } from 'vitest';
import { schoolCutoverNames,schoolCutoverDate,matchSchoolCutoverProviders } from '../schoolCutoverRoster.js';
it('retains all 24 named providers, including the confirmed Monday dates for Jade and Destiny',()=>{
 expect(schoolCutoverNames).toHaveLength(24);expect(schoolCutoverDate).toBe('2026-11-30');
 for(const label of ['Jade','Destiny','Kimi','Jessica Archuleta-Trujillo','Giovanni Franco-Diaz'])expect(schoolCutoverNames).toContain(label);
});
it('matches full names and surname initials only when unique and never guesses between Megan accounts',()=>{
 const results=matchSchoolCutoverProviders([{id:1,first_name:'Paige',last_name:'Test'},{id:2,first_name:'Paige',last_name:'West'},
  {id:3,first_name:'Megan',last_name:'Test'},{id:4,first_name:'Megan',last_name:'Other'},{id:5,first_name:'Jessica',last_name:'Archuleta Trujillo'}]);
 expect(results.find(row=>row.label==='Paige T').providerId).toBe(1);
 expect(results.find(row=>row.label==='Paige W').providerId).toBe(2);
 expect(results.find(row=>row.label==='Megan')).toMatchObject({providerId:null,status:'ambiguous'});
 expect(results.find(row=>row.label==='Jessica Archuleta-Trujillo').providerId).toBe(5);
 expect(results.find(row=>row.label==='Tatainya').providerId).toBeNull();
});
