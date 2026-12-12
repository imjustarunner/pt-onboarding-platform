import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../config/database.js', () => ({ onTableWrite: vi.fn(), default: { execute: vi.fn() } }));
vi.mock('../familyBillingPolicy.service.js', async original => ({
  ...await original(),
  requireBillingLink:vi.fn(),
  requirePaymentAuthorizationLink:vi.fn()
}));
vi.mock('../familyBillingEncryption.service.js', () => ({ decryptFamilyBilling:vi.fn(), encryptFamilyBilling:vi.fn() }));
vi.mock('../documentSigning.service.js', () => ({ default: { convertHTMLToPDF:vi.fn() } }));

import pool from '../../config/database.js';
import { requirePaymentAuthorizationLink } from '../familyBillingPolicy.service.js';
import { decryptFamilyBilling } from '../familyBillingEncryption.service.js';
import DocumentSigningService from '../documentSigning.service.js';
import { renderSignedPaymentTask } from '../familyLedger/tasks.js';

const input = { userId:11, agencyId:2, taskId:6 };
const task = {
  id:6, agency_id:2, status:'completed', require_card:0, client_ids_json:'[41]',
  terms_version:'fixture-v1', signed_evidence_encrypted:'sealed-fixture'
};

beforeEach(() => {
  vi.resetAllMocks();
  pool.execute.mockImplementation(async sql => [sql.includes('family_billing_tasks') ? [task] : [{name:'Renamed agency'}]]);
});

it('prints the language, terms, and names stored at signature time', async () => {
  decryptFamilyBilling.mockReturnValue({
    waiver:{locale:'es', terms:'Autorizo el pago acordado.', additionalTerms:'Condiciones <aprobadas>'},
    signatureName:'Synthetic signer', signedAt:'2026-12-11T01:00:00.000Z',
    clients:[{id:41,name:'Synthetic client'}], clientIds:[41], agencyName:'Original agency'
  });
  const bytes = Buffer.from('synthetic PDF');
  DocumentSigningService.convertHTMLToPDF.mockResolvedValue(bytes);
  await expect(renderSignedPaymentTask(input)).resolves.toBe(bytes);
  const [html, renderOptions] = DocumentSigningService.convertHTMLToPDF.mock.calls[0];
  expect(html).toContain('<html lang="es">');
  expect(html).toContain('Autorizo el pago acordado.');
  expect(html).toContain('Condiciones &lt;aprobadas&gt;');
  expect(html).toContain('Synthetic client');
  expect(html).toContain('Original agency');
  expect(html).not.toContain('Renamed agency');
  expect(renderOptions).toMatchObject({disableFallback:true});
  expect(requirePaymentAuthorizationLink).toHaveBeenCalledWith(11,41,2,pool);
  expect(pool.execute.mock.calls[0][1]).toEqual([6,2,11]);
});

it('checks the current recipient relationship before opening evidence', async () => {
  requirePaymentAuthorizationLink.mockRejectedValueOnce(Object.assign(new Error('Denied'),{status:403}));
  await expect(renderSignedPaymentTask(input)).rejects.toMatchObject({status:403});
  expect(decryptFamilyBilling).not.toHaveBeenCalled();
  expect(DocumentSigningService.convertHTMLToPDF).not.toHaveBeenCalled();
});

it('only prints when a signature is saved', async () => {
  pool.execute.mockResolvedValueOnce([[{...task,status:'pending',expires_at:'2099-01-01'}]]);
  await expect(renderSignedPaymentTask(input)).rejects.toMatchObject({status:409});
  expect(DocumentSigningService.convertHTMLToPDF).not.toHaveBeenCalled();
});
