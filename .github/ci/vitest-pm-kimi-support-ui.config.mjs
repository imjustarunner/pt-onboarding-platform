export default {
  root: new URL('../../frontend', import.meta.url).pathname,
  test: { environment: 'jsdom', restoreMocks: true, include: [
    'src/utils/__tests__/independentBusinessAccess.test.js',
    'src/utils/__tests__/ticketAccess.test.js'
  ] }
};
