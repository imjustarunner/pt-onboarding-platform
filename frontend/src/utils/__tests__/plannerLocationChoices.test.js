import {describe,it,expect} from 'vitest';
import {plannerLocationChoices} from '../plannerLocationChoices.js';
const office={id:1,name:'Office',placeOfService:'11',officeId:5,billingOfficeId:8,billing_office_name:'Windchime',city:'Colorado Springs'};
describe('bulk location choices',()=>{
 it('collapses equivalent duplicates and preserves the saved ID',()=>{
  const options=[office,{...office,id:2}];
  expect(plannerLocationChoices(options,{preferredId:2})).toMatchObject([{id:2,label:'Windchime'}]);
  expect(plannerLocationChoices(options,{selectedId:1,preferredId:2})[0].id).toBe(1);
  expect(options).toHaveLength(2);
 });
 it('keeps distinct office, address and billing configuration selectable',()=>{
  for(const difference of [{billingOfficeId:9},{officeId:7},{street_address:'Second address'},{requiresCredentialing:true},{defaultModifiers:'GT'}]){
   const choices=plannerLocationChoices([office,{...office,id:2,...difference}]);
   expect(choices).toHaveLength(2);expect(new Set(choices.map(x=>x.label)).size).toBe(2);
  }
 });
 it('combines equivalent remote aliases, preserving home vs away and offices',()=>{
  const remote={...office,name:'Telehealth',placeOfService:'10'};
  const options=plannerLocationChoices([remote,{...remote,id:2,name:'Telehealth home'},{...remote,id:3,placeOfService:'02'},{...remote,id:4,billingOfficeId:99}]);
  expect(options).toHaveLength(3);
  expect(options.some(x=>x.label.startsWith('Online — client at home'))).toBe(true);
  expect(options.some(x=>x.label==='Online — client away from home')).toBe(true);
 });
});
