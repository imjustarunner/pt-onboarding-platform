import {escapePortalHtml as e} from './portalEmailBranding.service.js';
import {portalActionHtml,clientEmailLabel} from './clientPortalEmailContent.js';
import {hasMedicaidCoverage,policyIsMedicaid} from '../utils/insurancePaymentPolicy.js';

export function migrationChecklist({insurance,coverageKnown=false,paymentReady=false,authorizationReady=false,insuranceCardMissing=false,demographicsConfirmed=false,planAvailable=false,planAcknowledged=false,notificationsConfirmed=false,self=false}={}) {
  const medicaid=hasMedicaidCoverage(insurance);
  const items=[{key:'information',title:self?'Verify your information':"Verify your dependent’s information",panel:'child',complete:demographicsConfirmed,detail:'Review your contact and client information. Submit any corrections for your care team to review.'},
    {key:'notifications',title:'Verify your notification settings',panel:'notifications',complete:notificationsConfirmed,detail:'Review email updates and choose any optional texts for this profile. Your choices stay scoped to your account, this client and their agency.'},
    {key:'plan',title:'Review your treatment plan',panel:'plan',complete:planAcknowledged,waiting:!planAvailable,detail:planAvailable?'Review the plan shared by your provider and acknowledge it when a signature is available.':'Your provider will share the current plan as your record moves into AuricWell.'}];
  if(insuranceCardMissing && [insurance?.primary,insurance?.secondary].some(p=>p?.insurerName&&!policyIsMedicaid(p)))items.push({key:'insurance',title:'Upload your insurance card',panel:'payment_methods',complete:false,detail:'Upload the front and back of your commercial insurance card securely. Medicaid cards are not needed.'});
  if(coverageKnown&&!medicaid){items.push({key:'authorization',title:'Review your payment authorization',panel:'billing',complete:authorizationReady,detail:'Review and sign any payment setup task assigned by billing. Saving a card does not by itself authorize automatic payments.'});items.push({key:'payment',title:'Set up your payment method',panel:'payment_methods',complete:paymentReady,detail:'Payment cards from the previous system are not transferred. Use a card already saved to your account with this agency, or add one securely. Select which clients you are responsible for and authorize their eligible payments; you do not need a new card for each dependent.'});}
  return items;
}
const transitionGuides = new Map([
  ['itsco', 'https://auricwell.com/itscotransition'],
  ['nlu', 'https://auricwell.com/nlutransition'],
  ['nextlevelup', 'https://auricwell.com/nlutransition'],
  ['nextleveluplcc', 'https://auricwell.com/nlutransition'],
  ['next-level-up', 'https://auricwell.com/nlutransition']
]);

// Inline styles and a presentation table keep the public CTAs readable in email clients.
function publicEmailButton(label, url, { branded = false } = {}) {
  const mark = branded ? '<img src="https://auricwell.com/auricwell/mark.png" width="28" height="28" alt="" style="display:inline-block;vertical-align:middle;margin-right:9px;background:#ffffff;border-radius:5px;border:0">' : '';
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:20px 0;max-width:100%"><tr><td bgcolor="${branded ? '#153b72' : '#edf3fa'}" style="border-radius:8px;border:1px solid ${branded ? '#153b72' : '#b9cbe0'};text-align:center"><a href="${e(url)}" style="display:inline-block;padding:14px 20px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;font-weight:700;color:${branded ? '#ffffff' : '#16457c'};text-decoration:none">${mark}${e(label)}</a></td></tr></table>`;
}

function auricwellWebsiteBlock(locale) {
  const spanish = locale === 'es';
  const label = spanish ? 'Visite el sitio web de AuricWell' : 'Visit the AuricWell website';
  return {
    text: `\n\n${label}: https://auricwell.com/`,
    html: `<div style="border-top:1px solid #d6e3ef;margin-top:28px;padding-top:20px"><p style="font-size:13px;color:#526581">${spanish ? 'Conozca la plataforma de su portal.' : 'Get to know the platform behind your portal.'}</p>${publicEmailButton(label, 'https://auricwell.com/', { branded: true })}</div>`
  };
}

function transitionGuideBlock(agencySlug, locale) {
  const url = transitionGuides.get(String(agencySlug || '').trim().toLowerCase());
  if (!url) return { text: '', html: '' };
  const label = locale === 'es' ? 'Guía de transición a AuricWell (en inglés)' : 'Read your guide to the AuricWell transition';
  return {
    text: `\n\n${label}: ${url}`,
    html: publicEmailButton(label, url)
  };
}

export function buildPortalMigrationEmail({firstName,agencyName,agencySlug,clients=[],url,portalUrl,existingAccount=false,school=false,username=null,resetPassword=false,locale='en',documents=[]}) {
  const guide = transitionGuideBlock(agencySlug, locale);
  const website = auricwellWebsiteBlock(locale);
  if(locale==='es')return buildSpanishPortalMigrationEmail({firstName,agencyName,clients,url,portalUrl,existingAccount,username,resetPassword,documents,guide,website});
  const subject=`${agencyName}: welcome to your new AuricWell portal`;
  const intro=`${agencyName} is moving from TherapyPortal to AuricWell at auricwell.com. Use your new portal for care information, appointments, documents and billing.`;
  const appreciation='Thank you for taking a few minutes to make this move with us. We know learning a new portal takes time. We are building a simpler, more connected experience for you and your family, and we appreciate your patience and feedback.';
  const detail='Your agency and care team remain the same. We are moving accounts in small groups with our providers, so more information will appear as your record is updated. You can use one login for your own care and your authorized dependents, switching between their profiles.';
  const steps='Once you sign in, verify each profile’s information, choose your notifications and review the treatment plan your provider has shared. We will show only the setup tasks that apply: a missing commercial insurance card, payment authorization or payment method. Medicaid cards and routine payment cards are not requested for Medicaid-covered care.';
  const history='Saved payment cards and past billing history do not move automatically from TherapyNotes. Download available receipts in Billing, or request earlier receipts and balances there.';
  const beta='AuricWell was established in 2026 and is currently in Beta. You may notice something that needs improvement as we develop the portal. Use “Report a portal issue” in the portal to describe a problem and upload a screenshot for our technology team.';
  const privacy='Your portal requires sign-in, and access is limited to the profiles and information you are authorized to see. Use the portal for sensitive documents and care messages. Learn more inside about your information, access and notification choices.';
  const learnUrl=new URL(portalUrl);learnUrl.searchParams.set('welcome','learn-more');
  const action=existingAccount?'Sign in to your portal':resetPassword?'Set your portal password':'Create your portal password';
  const nextTime=existingAccount?'':'After saving your password, you will be signed in automatically. On your own device, you can save it when your browser offers. Next time, use your email and password from the Portal login button on our website.';
  const labels=clients.map(clientEmailLabel).join(', ');
  const pendingForms=documents.length?`\n\nForms and documents in your portal:\n${documents.map(item=>`• ${item.title}`).join('\n')}\nPlease complete the forms and signatures shown after signing in.`:'';
  const formsHtml=documents.length?`<h3>Forms and documents in your portal</h3><ul>${documents.map(item=>`<li>${e(item.title)}</li>`).join('')}</ul><p>Please complete the forms and signatures shown after signing in.</p>`:'';
  const badge=school?'<div style="padding:16px;background:#eff7f3;border:1px solid #d9e9e2;border-radius:10px;margin-top:24px"><img src="https://mh4kidz.org/assets/schoolcarebridge/logo.png" alt="SchoolCareBridge" width="140" style="max-width:100%;height:auto"><p style="font-size:13px">School coordination through SchoolCareBridge. Your clinical care and documents remain in AuricWell.</p></div>':'';
  return {subject,linkUrl:url,text:`Hi ${firstName||'there'},\n\n${intro}\n\n${appreciation}\n\n${labels?`Your profiles with ${agencyName}: ${labels}.\n\n`:''}${detail}\n\n${username?`Your sign-in email (username): ${username}\n\n`:''}${action}: ${url}${guide.text}\n\n${nextTime?`${nextTime}\n\n`:''}${steps}${pendingForms}\n\n${history}\n\n${privacy}\n\nLearn about your AuricWell portal (sign-in required): ${learnUrl}\n\n${beta}\n\nAlready have a password? Sign in: ${portalUrl}${website.text}`,html:`<div lang="en"><p>Hi ${e(firstName||'there')},</p><h2>A new home for your care</h2><p>${e(intro)}</p><p>${e(appreciation)}</p>${labels?`<p>Your profiles with ${e(agencyName)}: <strong>${e(labels)}</strong></p>`:''}<p>${e(detail)}</p>${username?`<p>Your sign-in email (username): <strong>${e(username)}</strong></p>`:''}${portalActionHtml(action,url)}${guide.html}${nextTime?`<p>${e(nextTime)}</p>`:''}<h3>A few steps, tailored to you</h3><p>${e(steps)}</p>${formsHtml}<p>${e(history)}</p><div style="padding:18px;border:1px solid #d6e3ef;border-radius:10px;margin:24px 0"><h3 style="margin-top:0">Your information and your choices</h3><p>${e(privacy)}</p><a href="${e(learnUrl.toString())}">Learn about your AuricWell portal</a><span style="font-size:12px"> · Sign-in required</span></div><p><strong style="padding:4px 9px;border-radius:12px;background:#edf4fc;color:#24567d">AuricWell · Beta</strong></p><p>${e(beta)}</p><p>Already have a password? <a href="${e(portalUrl)}">Sign in to AuricWell</a>.</p>${badge}${website.html}</div>`};
}

function buildSpanishPortalMigrationEmail({firstName,agencyName,clients,url,portalUrl,existingAccount,username,resetPassword,documents,guide,website}) {
  const action=existingAccount?'Inicie sesión en su portal':resetPassword?'Restablezca la contraseña de su portal':'Cree la contraseña de su portal';
  const paragraphs=[`Hola ${firstName||''},`,`${agencyName} está cambiando de TherapyPortal a AuricWell en auricwell.com. Use su nuevo portal para la atención, las citas, los documentos y la facturación.`,
    'Gracias por dedicar unos minutos a este cambio. Su agencia y su equipo de atención siguen siendo los mismos. Estamos actualizando las cuentas por grupos; aparecerá más información a medida que se actualice su expediente.',
    clients.length?`Sus perfiles con ${agencyName}: ${clients.map(clientEmailLabel).join(', ')}.`:'',username?`Su correo para iniciar sesión es: ${username}`:'',
    `${action}: ${url}`,existingAccount?'':'Después de guardar su contraseña, iniciará sesión automáticamente. La próxima vez, use su correo y contraseña en el botón Portal de nuestro sitio web.',
    'Revise la información de cada perfil, elija sus preferencias de comunicación y complete los formularios y las firmas que se le indiquen. Solo se muestran las tareas que corresponden a su acceso.',
    documents.length?`Formularios y documentos en su portal:\n${documents.map(item=>`• ${spanishFormTitle(item)}`).join('\n')}\nComplete los formularios y las firmas después de iniciar sesión.`:'',
    'Si corresponde, agregue una tarjeta y firme la autorización de pago. Guardar una tarjeta no autoriza por sí solo cobros automáticos. No se pide una tarjeta de pago para servicios cubiertos por Medicaid.',
    'Las tarjetas guardadas y el historial de facturación no se transfieren automáticamente de TherapyNotes. En Facturación puede descargar recibos disponibles o solicitar recibos y saldos anteriores.',
    'Si tiene tareas pendientes y sus preferencias permiten correos, recibirá recordatorios como máximo cada 48 horas. Los documentos y la información clínica solo están disponibles para las cuentas autorizadas.',
    'AuricWell se estableció en 2026 y actualmente está en Beta. Use «Informar un problema del portal» si necesita ayuda o desea adjuntar una captura de pantalla.',
    `¿Ya tiene contraseña? Inicie sesión: ${portalUrl}`].filter(Boolean);
  return {subject:`${agencyName}: bienvenido a su nuevo portal AuricWell`,linkUrl:url,text:paragraphs.join('\n\n')+guide.text+website.text,html:`<div lang="es">${paragraphs.map(paragraph=>`<p>${e(paragraph).replaceAll('\n','<br>')}</p>`).join('')}${portalActionHtml(action,url)}${guide.html}${website.html}</div>`};
}
export function spanishFormTitle(item) {return ({notifications:'Preferencias de comunicación',payment_authorization:'Autorización de pago y tarjeta',school_roi:'Autorización para compartir información con la escuela',disclosure:'Declaración de divulgación actualizada'})[item.kind]||item.title;}
