import {escapePortalHtml as e,renderPortalEmail} from './portalEmailBranding.service.js';
import {transitionPractice} from './portalTransitionCampaignPolicy.js';

const button = (label,url,branded=false) => `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:20px 0"><tr><td style="background:#163e70;border-radius:8px"><a href="${e(url)}" style="display:inline-block;padding:14px 20px;color:#fff;text-decoration:none;font-weight:700">${branded?'<img src="https://auricwell.com/auricwell/mark.png" alt="" width="26" height="26" style="vertical-align:middle;margin-right:9px;border:0">':''}${e(label)}</a></td></tr></table>`;

export function buildTransitionCampaignEmail({firstName,brand,slug,setupUrl,textsUrl,reminderNumber,locale='en'}) {
  const practice=transitionPractice(slug);
  if (!practice || !setupUrl || !textsUrl || !reminderNumber) throw new Error('Transition email context is incomplete.');
  const es=locale==='es';
  const heading=es?'Su cuenta de AuricWell está lista':'Your AuricWell account is ready';
  const intro=es
    ? `${brand.name} está cambiando de TherapyPortal a AuricWell en auricwell.com. Su cuenta ya existe; solo necesita crear su contraseña. Su equipo de atención sigue siendo el mismo.`
    : `${brand.name} is moving from TherapyPortal to AuricWell at auricwell.com. Your account already exists—you just need to set your password. Your care team remains the same.`;
  const features=es ? [
    'Una cuenta familiar para usted y todos los dependientes vinculados a quienes tenga autorización para acceder.',
    'Consulte sus citas, confirme su asistencia, cancele o solicite otro horario desde el portal.',
    'Use mensajes familiares y comentarios de sesiones seguros; invite a otro padre o tutor con el acceso correspondiente.',
    'Revise y firme los documentos compartidos, y confirme su plan de tratamiento cuando esté disponible.',
    'Consulte saldos y recibos, pague con Stripe y actualice su método de pago cuando corresponda.',
    'Solicite expedientes médicos directamente en su portal. Los expedientes anteriores están disponibles a petición; recuperarlos puede tardar más.'
  ] : [
    'One family account for you and all linked dependents you are authorized to access.',
    'View appointments, confirm attendance, cancel a session or request a different time in the portal.',
    'Use secure family messaging and session comments, and invite a second parent or guardian with appropriate access.',
    'Review and sign shared documents, and acknowledge your treatment plan when your provider makes it available.',
    'View balances and receipts, pay securely through Stripe, and update your payment method when applicable.',
    'Request medical records directly in your portal. Earlier medical files remain available on request; retrieving them may take longer.'
  ];
  const privacy=es
    ? 'AuricWell utiliza controles de acceso y protecciones diseñadas para apoyar la atención conforme a HIPAA. Active la verificación en dos pasos en su cuenta. Use el portal para información sensible; el correo y los SMS comunes no ofrecen las mismas protecciones.'
    : 'AuricWell uses access controls and safeguards designed to support HIPAA-protected care. Enable two-step verification in your account. Use the secure portal for sensitive information; ordinary email and SMS do not offer the same protections.';
  const texts=es
    ? `Los textos son opcionales. Puede inscribirse antes de crear su contraseña: use el botón para revisar y aceptar recordatorios de citas y mensajes con su proveedor, o envíe START al ${reminderNumber}. La inscripción cubre ambos servicios y sus dependientes autorizados en esta campaña. Responda NOREMIND para detener recordatorios, NOPROVIDER para detener mensajes del proveedor o STOP para detener todos los textos. Las respuestas a recordatorios llegan a nuestro equipo de apoyo. La frecuencia varía y pueden aplicarse tarifas de mensajes y datos.`
    : `Texts are optional. You can enroll before setting your password: use the button to review and agree to appointment reminders and provider texting, or text START to ${reminderNumber}. Enrollment covers both services and your authorized dependents in this campaign. Reply NOREMIND to stop reminders, NOPROVIDER to stop provider texts, or STOP to stop all texts. Replies to appointment reminders reach our support team. Message frequency varies; message and data rates may apply.`;
  const beta=es
    ? 'AuricWell está en beta mientras seguimos mejorando sus funciones. Su información aparecerá a medida que actualicemos su expediente. Gracias por su paciencia y sus comentarios.'
    : 'AuricWell is in beta as we continue improving the platform. Your information will appear as your record is brought up to date. Thank you for your patience and feedback.';
  const passwordLabel=es?'Cree su contraseña de AuricWell':'Set your AuricWell password';
  const textsLabel=es?'Active recordatorios y textos del proveedor':'Opt in to appointment and provider texts';
  const guideLabel=es?'Conozca su nuevo portal':'What to know about your new portal';
  const websiteLabel=es?'Visite AuricWell':'Visit AuricWell';
  const expiry=es?'El enlace para crear su contraseña vence por seguridad. Si vence, use Recuperar contraseña en el inicio de sesión del portal.':'Password setup links expire for your security. If yours expires, use Password recovery on the portal sign-in page.';
  const greeting=`${es?'Hola':'Hi'} ${firstName|| (es?'':'there')},`;
  return {
    subject:es?`${brand.name}: su nuevo portal AuricWell está listo`:`${brand.name}: your new AuricWell portal is ready`,
    text:[greeting,heading,intro,`${passwordLabel}: ${setupUrl}`,expiry,features.map(s=>`• ${s}`).join('\n'),privacy,texts,
      `${textsLabel}: ${textsUrl}`,`${guideLabel}: ${practice.guide}`,beta,`${websiteLabel}: https://auricwell.com`].join('\n\n'),
    html:renderPortalEmail({brand,locale,html:`<p>${e(greeting)}</p><h2 style="color:#163e70">${e(heading)}</h2><p>${e(intro)}</p>
      ${button(passwordLabel,setupUrl)}<p style="font-size:12px;color:#627187">${e(expiry)}</p>
      <h3>${es?'Su atención, conectada':'Your care, connected'}</h3><ul>${features.map(s=>`<li style="margin:10px 0">${e(s)}</li>`).join('')}</ul>
      <p>${e(privacy)}</p><div style="padding:18px;background:#eef4fa;border-radius:10px;margin:22px 0"><h3 style="margin-top:0">${es?'Elija sus textos':'Choose your texts'}</h3><p>${e(texts)}</p>${button(textsLabel,textsUrl)}</div>
      ${button(guideLabel,practice.guide)}<p><strong>AuricWell · Beta</strong></p><p>${e(beta)}</p>${button(websiteLabel,'https://auricwell.com',true)}`})
  };
}
