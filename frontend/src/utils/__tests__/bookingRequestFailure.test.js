import {expect,it} from 'vitest';
import {bookingReviewCanceled,bookingResultIsUncertain} from '../bookingRequestFailure.js';
it('does not claim a possibly saved booking when the user goes back from conflict review',()=>{
 expect(bookingResultIsUncertain(bookingReviewCanceled())).toBe(false);
 expect(bookingResultIsUncertain(new Error('Connection closed'))).toBe(true);
 expect(bookingResultIsUncertain({response:{status:500}})).toBe(true);
 expect(bookingResultIsUncertain({response:{status:409}})).toBe(false);
});
