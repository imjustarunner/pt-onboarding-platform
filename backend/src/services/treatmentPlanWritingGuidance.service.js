import Agency from '../models/Agency.model.js';
import {readStaffCareEligibility} from './staffCareEligibility.service.js';
import {treatmentPlanPathway} from '../../../frontend/src/utils/treatmentPlanPathway.js';
import {getNoteAidToolById} from '../config/noteAidTools.js';
import {applyNarrivaWritingGuidance} from './narrivaPlatformSettings.service.js';
import {getKnowledgeBaseContext} from './clinicalKnowledgeBase.service.js';
export async function treatmentPlanWritingGuidance({agencyId,userId,planAidId}) {
 const care=await readStaffCareEligibility(userId,agencyId),agency=await Agency.findById(agencyId);
 const pathway=treatmentPlanPathway({selected:planAidId||'',credentialTier:care.credentialTier,organizationSlug:agency?.slug});
 const tool=getNoteAidToolById(pathway.toolId);
 const [guidance,examples]=await Promise.all([
  applyNarrivaWritingGuidance({prompt:tool.systemPrompt,toolId:tool.id}),
  getKnowledgeBaseContext({query:'treatment plan goals measurable objectives baseline target interventions discharge criteria',folders:tool.kbFolders,prioritizeStyleDocs:true,maxChars:6000}).catch(()=> '')
 ]);
 return [guidance.prompt,examples?'Plan-writing reference examples for style and structure only:':'',examples].filter(Boolean).join('\n\n');
}
