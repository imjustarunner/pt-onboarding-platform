export default { test: { environment: 'node', env: { SKIP_DB_CONNECT: '1' },
  restoreMocks: true, fileParallelism: false, maxWorkers: 1,
  include: ['src/services/__tests__/conversaUnreadSnapshot.test.js', 'src/services/__tests__/conversaPersonalUnread.test.js',
    'src/controllers/__tests__/conversaUnread.test.js', 'src/services/__tests__/conversaMessageRead.test.js'] } };
