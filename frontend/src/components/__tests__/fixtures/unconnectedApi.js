// Isolated-test transport only. Never an application authentication replacement.
export default { post: () => Promise.reject(new Error('No connected API in isolated tests.')) };
