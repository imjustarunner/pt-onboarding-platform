const reject = () => Promise.reject(new Error('No live API is connected to this downloadable review.'));
export default {get:reject,post:reject,put:reject,delete:reject};
