import { isClinicalIntern } from './credentialNormalization.js';

// Clinical interns may have the platform role "provider" and a BA credential.
// Do not classify all bachelor's-level staff or prelicensed clinicians as interns.
export function isStudentIntern(user = {}) {
  return isClinicalIntern(user);
}
