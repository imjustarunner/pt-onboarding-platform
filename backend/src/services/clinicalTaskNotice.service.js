import pool from '../config/database.js';
import {portalMessageHtml} from './portalEmailBranding.service.js';

// The assigner comes from the authenticated action or its persisted share event,
// never from recipient input or a client-supplied display name.
export async function clinicalTaskAssignerName(actorId) {
  if(!Number.isSafeInteger(Number(actorId))||Number(actorId)<=0)return null;
  const [[actor]]=await pool.execute('SELECT first_name,last_name FROM users WHERE id=?',[Number(actorId)]);
  return actor?[actor.first_name,actor.last_name].filter(Boolean).join(' ').trim()||null:null;
}

export function clinicalTaskNotice({agencyName,portalUrl,locale='en',assignerName,setupRequired=false,directUrl}) {
  const es=locale==='es';
  const subject=es?'Tiene una tarea asignada esperando en AuricWell':'You have an assigned task waiting in AuricWell';
  const introduction=es
    ? `${agencyName} tiene una tarea asignada para usted en AuricWell. Revise, complete o firme los elementos pendientes en su portal seguro.`
    : `${agencyName} has an assigned task waiting for you in AuricWell. Review, complete, or sign your pending items in your secure portal.`;
  const attribution=assignerName?(es?`Asignada por: ${assignerName}.`:`Assigned by: ${assignerName}.`):'';
  const instructions=setupRequired
    ? (es?'Su cuenta del portal ya está preparada. Use el botón para completar la configuración de su contraseña y abrir sus tareas.':'Your portal account is already prepared. Use the button to finish setting up your password and open your tasks.')
    : (es?'Inicie sesión para abrir sus tareas.':'Sign in to open your tasks.');
  const privacy=es?'Mantenga su información personal y clínica dentro del portal seguro.':'Please keep personal and clinical information inside the secure portal.';
  const linkLabel=directUrl?(es?'Abrir tarea segura':'Open secure task')
    :setupRequired?(es?'Configurar contraseña y abrir tareas':'Set up password & open tasks'):(es?'Abrir mis tareas':'Open my tasks');
  const linkUrl=directUrl||portalUrl;
  const text=[introduction,attribution,directUrl?'':instructions,linkUrl,privacy].filter(Boolean).join('\n\n');
  let html=portalMessageHtml({text,linkUrl,linkLabel});
  if(directUrl&&portalUrl){
    const secondaryLabel=setupRequired?(es?'Configurar contraseña del portal':'Set up portal password'):(es?'Abrir mis tareas del portal':'Open my portal tasks');
    html+=portalMessageHtml({text:instructions+'\n\n'+portalUrl,linkUrl:portalUrl,linkLabel:secondaryLabel});
  }
  return {subject,text:directUrl&&portalUrl?text+'\n\n'+instructions+'\n\n'+portalUrl:text,html,linkLabel,locale};
}
