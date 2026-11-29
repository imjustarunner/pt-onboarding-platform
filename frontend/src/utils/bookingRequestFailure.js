export function bookingReviewCanceled() {
  return Object.assign(new Error('Booking canceled. Choose another time to continue.'), {code:'BOOKING_REVIEW_CANCELED'});
}

export function bookingResultIsUncertain(error) {
  return error?.code !== 'BOOKING_REVIEW_CANCELED'
    && (!error?.response || Number(error.response.status) >= 500);
}
