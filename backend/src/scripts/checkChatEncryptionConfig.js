import { isChatEncryptionConfigured } from '../services/chatEncryption.service.js';

try {
  const ready = isChatEncryptionConfigured();
  console.log(ready ? 'Chat encryption configuration valid' : 'Chat encryption active key unavailable');
  if (!ready) process.exitCode = 1;
} catch {
  console.error('Chat encryption configuration invalid');
  process.exitCode = 1;
}
