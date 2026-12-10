import { billingWorklistExport, billingWorkspace, billingWorkspaceTransactions, billingDashboardSummary } from '../services/claimMdWorkspace.service.js';

export async function getBillingDashboardSummary(req,res,next) {
  try { res.json(await billingDashboardSummary(req.user,req.query)); }
  catch(error) { next(error); }
}

export async function getBillingWorkspace(req, res, next) {
  try { res.json(await billingWorkspace(req.auricwellPreview ? { ...req.user, auricwellPreviewAgencyId: req.auricwellPreview.agencyId } : req.user, req.query)); }
  catch (error) { next(error); }
}

export async function getBillingWorkspaceTransactions(req,res,next) {
  try { res.json(await billingWorkspaceTransactions(req.auricwellPreview ? { ...req.user, auricwellPreviewAgencyId: req.auricwellPreview.agencyId } : req.user,req.query)); }
  catch(error) { next(error); }
}


export async function downloadBillingWorklist(req,res,next) {
  try {
    const user=req.auricwellPreview ? {...req.user,auricwellPreviewAgencyId:req.auricwellPreview.agencyId} : req.user;
    const csv=await billingWorklistExport(user,req.query);
    res.set('Cache-Control','private, no-store');
    res.attachment('auricwell-billing-worklist.csv').type('text/csv; charset=utf-8').send(csv);
  } catch(error) { next(error); }
}
