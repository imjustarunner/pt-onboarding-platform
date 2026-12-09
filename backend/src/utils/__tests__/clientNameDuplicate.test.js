import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseFullName,
  nameMatchKey,
  fullNameMatchKey,
  looksLikeInitialsOnly,
  groupClientsByFirstLastName,
  requireMatchingClientIdentities,
  flaggedClientIdsFromGroups,schoolReconciliationIdentity
} from '../clientNameDuplicate.js';

describe('parseFullName', () => {
  it('parses First Last and Last, First', () => {
    assert.deepEqual(parseFullName('Elliott Kieu'), { first: 'elliott', last: 'kieu' });
    assert.deepEqual(parseFullName('Kieu, Elliott'), { first: 'elliott', last: 'kieu' });
  });

  it('uses the last token as last name and strips suffixes', () => {
    assert.deepEqual(parseFullName('Mary Ann Smith-Jones Jr'), { first: 'mary', last: 'smith-jones' });
  });

  it('returns null without both parts', () => {
    assert.equal(parseFullName('Elliott'), null);
    assert.equal(parseFullName(''), null);
  });
});

describe('nameMatchKey', () => {
  it('matches accent and punctuation variants', () => {
    assert.equal(nameMatchKey('José O’Neil'), nameMatchKey('Jose ONeil'));
  });
});

describe('looksLikeInitialsOnly', () => {
  it('treats initials-only labels as unmatchable', () => {
    assert.equal(looksLikeInitialsOnly('ABCDEF', 'ABCDEF'), true);
    assert.equal(looksLikeInitialsOnly('Elliott Kieu', 'ELKIEU'), false);
  });
});

describe('groupClientsByFirstLastName', () => {
  it('includes all three complete-name and middle-initial office variants in one reviewed candidate group', () => {
    const rows = ['Alex Morgan Rivera', 'Rivera, Alex M.', 'Alex Morgan Rivera'].map((full_name, i) => ({
      id: i + 1, agency_id: 2, client_type: 'clinical', full_name, date_of_birth: '2014-04-01', status: i === 2 ? 'ARCHIVED' : 'ACTIVE'
    }));
    const groups = groupClientsByFirstLastName(rows);
    assert.equal(groups.length, 1);
    assert.deepEqual(groups[0].members.map(row => row.id).sort(), [1, 2, 3]);
    assert.doesNotThrow(() => requireMatchingClientIdentities(rows));
  });

  it('requires every pair to match so an initial cannot bridge two different full middle names', () => {
    const rows = ['Alex M. Rivera', 'Alex Morgan Rivera', 'Alex Michael Rivera'].map((full_name, i) => ({
      id: i + 1, full_name, date_of_birth: '2014-04-01'
    }));
    assert.throws(() => requireMatchingClientIdentities(rows), { status: 409 });
    assert.throws(() => requireMatchingClientIdentities([rows[0], { ...rows[1], date_of_birth: '2014-04-02' }]), { status: 409 });
    assert.throws(() => requireMatchingClientIdentities([rows[0], { ...rows[1], full_name: 'Alex Morgan Rivera Jr' }]), { status: 409 });
    assert.throws(() => requireMatchingClientIdentities([rows[0], { ...rows[1], date_of_birth: null }]), { status: 409 });
  });
  it('keeps distinct middle names and suffixes out of duplicate groups', () => {
    const names = ['DEMO QA Adult Exchange', 'DEMO QA Manual Exchange',
      'Cancel Day School Email QA', 'Cancel Day School Two Guardians QA',
      'Alex Rivera Jr', 'Alex Rivera Sr', 'Alex Morgan Rivera', 'Alex Taylor Rivera'];
    assert.deepEqual(groupClientsByFirstLastName(names.map((full_name, i) => ({ id: i + 1, full_name }))), []);
  });

  it('matches complete names in surname-first and ordinary order', () => {
    assert.equal(fullNameMatchKey('Rivera, Alex Morgan, Jr.'), fullNameMatchKey('Alex Morgan Rivera, Jr.'));
    assert.equal(fullNameMatchKey('Alex Morgan Rivera'), fullNameMatchKey('Rivera, Alex Morgan'));
    assert.notEqual(fullNameMatchKey('Alex Rivera'), fullNameMatchKey('Alex Morgan Rivera'));
  });
  it('groups the same first and last name and flags both ids', () => {
    const groups = groupClientsByFirstLastName([
      { id: 1, full_name: 'Alex Rivera', initials: 'ALXRIV', organization_id: 10, date_of_birth: '2014-04-01' },
      { id: 2, full_name: 'Rivera, Alex', initials: 'ALXRIV', organization_id: 10, date_of_birth: '2014-04-01' },
      { id: 3, full_name: 'Sam Lee', initials: 'SAMLEE', organization_id: 10 }
    ]);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].confidence, 'high');
    assert.equal(groups[0].memberCount, 2);
    assert.deepEqual([...flaggedClientIdsFromGroups(groups)].sort(), [1, 2]);
  });

  it('skips initials-only rows without a verified birth date', () => {
    const groups = groupClientsByFirstLastName([
      { id: 1, full_name: 'ABCDEF', initials: 'ABCDEF', organization_id: 10 },
      { id: 2, full_name: 'ABCDEF', initials: 'ABCDEF', organization_id: 10 }
    ]);
    assert.equal(groups.length, 0);
  });
});

it('flags legacy variants with matching initials and birth dates, leaving legal identity verification intact', () => {
  const charts = [
    { id: 1, full_name: 'Jor Rí', initials: 'Jor Rí', date_of_birth: '2014-04-01', organization_id: 10 },
    { id: 2, full_name: null, initials: 'JOR-RI', date_of_birth: '2014-04-01', organization_id: 12 },
    { id: 3, full_name: 'Jordan Rivera', initials: 'JorRi', date_of_birth: '2014-04-02' },
    { id: 4, initials: 'JORRI', date_of_birth: '2014-02-30' }
  ];
  const [group] = groupClientsByFirstLastName(charts);
  assert.equal(group.evidence, 'initials_and_birth_date');
  assert.deepEqual([...flaggedClientIdsFromGroups([group])], [1, 2]);
  assert.throws(() => requireMatchingClientIdentities(group.members), { status: 409 });
});

const schoolLegacy={id:11,agency_id:5,organization_id:9,client_type:'school',full_name:'SamRiv',initials:'SamRiv'};
const schoolFull={id:22,agency_id:5,organization_id:9,client_type:'school',full_name:'Samuel Rivera',initials:'Sam Riv',date_of_birth:'2016-07-16'};
it('flags a legacy school chart with missing DOB beside the full chart, without weakening generic identity rules',()=>{
 const groups=groupClientsByFirstLastName([schoolLegacy,schoolFull]);assert.equal(groups.length,1);
 assert.equal(groups[0].evidence,'school_initials_missing_birth_date');assert.equal(groups[0].confidence,'low');
 assert.deepEqual([...flaggedClientIdsFromGroups(groups)],[11,22]);assert.throws(()=>requireMatchingClientIdentities(groups[0].members),{status:409});
 assert.deepEqual(schoolReconciliationIdentity(groups[0].members),{kind:'initials_and_school',initials:'samriv',birthDate:'2016-07-16',missingBirthDate:true,requiresSourceVerification:true});
});
it('finds legacy school charts from standard name prefixes when the imported chart has no stored initials',()=>{
 const groups=groupClientsByFirstLastName([schoolLegacy,{...schoolFull,initials:null}]);assert.equal(groups.length,1);
});
it('labels and sorts derived-initial groups when the full chart appears first and has no initials',()=>{
 const groups=groupClientsByFirstLastName([
  {...schoolFull,initials:null},schoolLegacy,
  {...schoolFull,id:33,initials:null,full_name:'Jordan Smith'},
  {...schoolLegacy,id:44,full_name:'JorSmi',initials:'JorSmi'}
 ]);
 assert.equal(groups.length,2);assert.deepEqual(groups.map(group=>group.firstName),['jorsmi','samriv']);
});
it('recognizes punctuation/case variants when both birth dates match',()=>{
 const pair=[{...schoolLegacy,date_of_birth:'2016-07-16'}, {...schoolFull,initials:'SAM-RIV'}];
 assert.equal(schoolReconciliationIdentity(pair).kind,'initials_and_birth_date');
 assert.equal(groupClientsByFirstLastName(pair)[0].evidence,'initials_and_birth_date');
});
it('does not use initials to reconcile conflicting birth dates or different complete legal names',()=>{
 assert.equal(schoolReconciliationIdentity([{...schoolLegacy,date_of_birth:'2016-07-17'},schoolFull]),null);
 assert.equal(schoolReconciliationIdentity([{...schoolFull,id:11,full_name:'Samira Rivers'},schoolFull]),null);
 assert.equal(groupClientsByFirstLastName([{...schoolLegacy,date_of_birth:'2016-07-17'},schoolFull]).length,0);
});
it('allows an explicitly reviewed same-name school pair with one missing birth date',()=>{
 const pair=[{...schoolFull,id:11,date_of_birth:null},schoolFull];
 assert.equal(schoolReconciliationIdentity(pair).kind,'legal_name_and_school');
 assert.equal(schoolReconciliationIdentity(pair).requiresSourceVerification,true);
 assert.equal(schoolReconciliationIdentity([{...pair[0],date_of_birth:'2016-07-17'},schoolFull]),null);
 assert.equal(schoolReconciliationIdentity([pair[0],{...schoolFull,organization_id:99}]),null);
});
it('recognizes database-confirmed school affiliations without a school client type',()=>{
 const pair=[schoolLegacy,schoolFull].map(row=>({...row,client_type:null,organization_type:null,has_school_assignment:1,school_organization_ids:'9'}));
 assert.equal(schoolReconciliationIdentity(pair).kind,'initials_and_school');
 assert.equal(schoolReconciliationIdentity(pair.map(row=>({...row,has_school_assignment:0,school_organization_ids:null}))),null);
});
it('does not connect a missing-DOB school chart to another agency or another school',()=>{
 assert.equal(groupClientsByFirstLastName([schoolLegacy,{...schoolFull,agency_id:6}]).length,0);
 assert.equal(groupClientsByFirstLastName([schoolLegacy,{...schoolFull,organization_id:10}]).length,0);
});
it('keeps ambiguous missing-DOB matches pairwise rather than merging a connected group of children',()=>{
 const groups=groupClientsByFirstLastName([schoolLegacy,schoolFull,{...schoolFull,id:33,full_name:'Samira Rivers',date_of_birth:'2017-03-12'}]);
 assert.equal(groups.length,2);assert.equal(groups.every(group=>group.memberCount===2),true);
});
