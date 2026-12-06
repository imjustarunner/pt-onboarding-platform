import reader from './vitest.conversa-reader.config.mjs';
import attachments from './vitest.conversa-attachments.config.mjs';
import emailWork from './vitest.conversa-email-work.config.mjs';

export default {
  ...reader,
  test: {
    ...reader.test,
    include: [...new Set([reader, attachments, emailWork].flatMap(config => config.test.include))]
  }
};
