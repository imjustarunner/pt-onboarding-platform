import {expect,it} from 'vitest';
import {expectedRequestRejection,publicErrorMessage} from '../publicErrorMessage.js';
it.each([
 {message:"Unknown column 'metadata_json' in 'field list'"},
 {message:'A query failed',code:'ER_BAD_FIELD_ERROR'},
 {message:'Invalid request',sqlMessage:'SQLSTATE 42S22'},
 {message:'Failure at worker.js:52'}
])('keeps internal database and stack errors out of responses: %j',error=>{
 expect(publicErrorMessage(error)).toBe('We could not complete this request. Please try again. If it continues, contact support.');
});
it('retains an actionable authorization or validation message',()=>{
 expect(publicErrorMessage({status:409,message:'Review the student roster before opening this session.'})).toBe('Review the student roster before opening this session.');
});

it.each([
 {status:403,code:'UNEXPECTED_FORBIDDEN'},
 {status:503,code:'SCHOOL_EMAIL_GROUP_MEMBERSHIP_REQUIRED'},
 {status:409,code:'SCHOOL_EMAIL_GROUP_NOT_CONFIGURED',sqlState:'HY000'},
 {status:500,code:'ER_QUERY_TIMEOUT',errno:3024}
])('keeps unrelated, SQL and server failures in error logging: %j', error => {
 expect(expectedRequestRejection(error)).toBeNull();
});
