import {secureReferralPages} from '../src/utils/secureReferrals.js';
import { tenantLegalProfiles } from '../src/content/tenantLegalProfiles.js';
import { legalRouteEntries } from '../src/utils/tenantLegalRoutes.js';
import { renderItscoLegalHtml } from '../src/utils/itscoLegalHtml.js';
import {readFileSync, writeFileSync, mkdirSync, appendFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {renderWebsite, pages as auricwellPages} from '../src/auricwell/website/render.mjs';
import { agencyPortalTransitionUrl, renderAgencyPortalTransition } from '../src/content/agencyPortalTransition.js';
import {pages as michaelPages, renderSite} from '../src/michael/site.mjs';
import {plotlinePages} from '../src/content/plotlineWebsite.js';
import {plotlineLegalPages} from '../src/content/plotlineLegal.js';
import {fundthredPages} from '../src/content/fundthredWebsite.js';
import {injectPublicFavicon} from '../src/utils/publicBrowserBranding.js';
import {buildShareMeta, injectShareMetaIntoHtml, AURICWELL_OFFICE_META} from '../src/utils/sharePreview.js';
const dist=fileURLToPath(new URL('../dist',import.meta.url));
const shell=readFileSync(`${dist}/index.html`,'utf8');
const config=`${dist}/itsco-public.nginx.conf`;
const page=(slug,name,html)=>{mkdirSync(`${dist}/_public-sites/${slug}`,{recursive:true});writeFileSync(`${dist}/_public-sites/${slug}/${name}.html`,html);return `/_public-sites/${slug}/${name}.html`;};
const location=(path,file)=>`location = ${path} { add_header Cache-Control "no-cache"; try_files ${file} =404; }`;
const shared=`root /usr/share/nginx/html;
 location = /version.json { add_header Cache-Control "no-store, no-cache, must-revalidate" always; try_files $uri =404; }
 add_header X-Content-Type-Options nosniff always;
 location = /api { return 404; }
 location ^~ /api/ { return 404; }
 location ^~ /uploads/ { return 404; }
 location ^~ /_public-sites/ { return 404; }
 location ^~ /auricwell/session-comments/ { add_header Cache-Control "no-cache" always; add_header X-Content-Type-Options "nosniff" always; try_files $uri =404; }
 location ^~ /auricwell/provider-training/ { add_header Cache-Control "no-cache" always; add_header X-Content-Type-Options "nosniff" always; try_files $uri =404; }
 location ~ \\.conf$ { return 404; }
 location ~* \\.(js|mjs|css|png|jpg|jpeg|svg|webp|ico|woff2?|json|webmanifest)$ { try_files $uri =404; }
 location = /robots.txt { default_type text/plain; return 200 "User-agent: *\\nAllow: /\\nDisallow: /app\\nDisallow: /login\\nDisallow: /family\\nDisallow: /api/\\n"; }`;
function server(host,body,fallback='/index.html') {appendFileSync(config,`\nserver { listen 8080; server_name ${host};\n ${shared}\n ${body}\n location / { add_header Cache-Control "no-store" always; add_header X-Robots-Tag "noindex" always; try_files $uri ${fallback} =404; }\n}\n`);}
function redirect(host,origin,extra=''){appendFileSync(config,`\nserver { listen 8080; server_name ${host}; ${extra} location / { return 302 ${origin}$request_uri; } }\n`);}

server('fundthred.com',Object.keys(fundthredPages).map(key=>location(key==='home'?'/':`/${key}`,`/_public-sites/fundthred/${key}.html`)).join('\n')+`
 location = /sitemap.xml { default_type application/xml; try_files /_public-sites/fundthred/sitemap.xml =404; }
 location = /fundthred { return 302 https://fundthred.com/$is_args$args; }
 location ~ ^/fundthred/(.*)$ { return 302 https://fundthred.com/$1$is_args$args; }`);
redirect('www.fundthred.com','https://fundthred.com');
server('plotlinepo.com',Object.keys({...plotlinePages, ...plotlineLegalPages}).map(key=>location(key==='home'?'/':`/${key}`,`/_public-sites/plotline${key==='home'?'':'/'+key}/index.html`)).join('\n')+`
 location = /sitemap.xml { default_type application/xml; try_files /_public-sites/plotline/sitemap.xml =404; }
 ${Object.keys(plotlineLegalPages).map(key=>`location = /${key}/ { return 301 https://plotlinepo.com/${key}$is_args$args; }`).join('\n ')}
 location = /privacypolicy { return 301 https://plotlinepo.com/privacy$is_args$args; }
 location = /privacypolicy/ { return 301 https://plotlinepo.com/privacy$is_args$args; }
 location = /sms-consent.txt { default_type text/plain; charset utf-8; add_header Cache-Control "no-cache"; try_files /_public-sites/plotline/sms-consent.txt =404; }
 location ^~ /plottline/assets/ { try_files $uri =404; }
 location = /plottline { return 302 https://plotlinepo.com/$is_args$args; }
 location = /plotline { return 302 https://plotlinepo.com/$is_args$args; }
 location ~ ^/plott?line/(.*)$ { return 302 https://plotlinepo.com/$1$is_args$args; }`);
redirect('www.plotlinepo.com','https://plotlinepo.com');
server('schoolcarebridge.org',`
 location ^~ /school-onboarding/ { add_header Cache-Control no-store; add_header X-Robots-Tag noindex always; try_files /index.html =404; }
 ${location('/', '/_public-sites/schoolcarebridge/home.html')}
 location = /demo/ { return 302 https://schoolcarebridge.org/demo$is_args$args; }
 location = /demo { add_header Cache-Control no-store; add_header X-Robots-Tag noindex always; try_files /schoolcarebridge-demo.html =404; }
 ${['terms','privacypolicy','platformhipaa','messaging'].map(type=>location('/'+type,'/_public-sites/schoolcarebridge/legal-'+type+'.html')).join('\n')}
 location = /schoolcarebridge { return 302 https://schoolcarebridge.org/$is_args$args; }
 location ~ ^/schoolcarebridge/(.*)$ { return 302 https://schoolcarebridge.org/$1$is_args$args; }`,'/_public-sites/schoolcarebridge/home.html');
redirect('www.schoolcarebridge.org','https://schoolcarebridge.org');
redirect('app.schoolcarebridge.org','https://schoolcarebridge.org', 'location = / { return 302 https://schoolcarebridge.org/app$is_args$args; }');
// QV retains its PIN-only surface and existing authorization, separate from the school app.
server('qv.app.schoolcarebridge.org','');
const family=page('family','home',injectPublicFavicon(injectShareMetaIntoHtml(shell,buildShareMeta({host:'familycommandcenterhub.com',path:'/'})), 'familycommandcenterhub.com'));
server('familycommandcenterhub.com',location('/',family),family);
redirect('www.familycommandcenterhub.com','https://familycommandcenterhub.com');

const michaelLocations=Object.keys(michaelPages).map(section=>{
 let html=renderSite(section,{siteOrigin:'https://michaelvmendez.com',canonicalBase:''}).replaceAll('https://plottwisthq.com/michael','https://michaelvmendez.com');
 // Keep scripts, styles and media at their existing paths; clean only page links.
 html=html.replace(/href="\/michael(?=\/?(?:[?#][^"]*)?")/g,'href="');
 for(const name of Object.keys(michaelPages).filter(Boolean)) html=html.replaceAll(`href="/michael/${name}"`,`href="/${name}"`).replaceAll(`href="/michael/${name}?`,`href="/${name}?`).replaceAll(`href="/michael/${name}#`,`href="/${name}#`);
 html=html.replaceAll('href=""','href="/"');
 const file=page('michael-domain',section||'home',html);
 return location(section?`/${section}`:'/',file)+`\n location = /michael${section?'/'+section:''} { return 302 https://michaelvmendez.com${section?'/'+section:'/'}$is_args$args; }`;
}).join('\n');
server('michaelvmendez.com',michaelLocations);
redirect('www.michaelvmendez.com','https://michaelvmendez.com');
const auricwellLocations=Object.keys(auricwellPages).map(section=>location(section?`/${section}`:'/',page('auricwell-domain',section||'home',renderWebsite(section,{base:'',email:'support@auricwell.com',origin:'https://auricwell.com',canonicalBase:''})))).join('\n');
const familyTransitionLocations = ['itsco', 'nlu'].map(slug => {
 const url = agencyPortalTransitionUrl(slug);
 const { pathname } = new URL(url);
 return location(pathname, page('auricwell-domain', `${slug}-transition`, renderAgencyPortalTransition(slug)))
   + `\n location = ${pathname}/ { return 301 ${url}$is_args$args; }`;
}).join('\n');
// Static SPA entry: crawlers do not execute Vue. No shared og:url/canonical:
// each private office retains its requested URL, without identifiers in metadata.
page('tenant-office','index',injectShareMetaIntoHtml(shell,buildShareMeta({host:'plottwisthq.com',path:'/join/my-room/office'})));
const conversaShell=page('conversa-events','index',injectPublicFavicon(injectShareMetaIntoHtml(shell,buildShareMeta({host:'auricwell.com',path:'/conversa/events/'})),'auricwell.com','/conversa/events/'));
const officeShell=page('auricwell-office','index',injectPublicFavicon(injectShareMetaIntoHtml(shell,AURICWELL_OFFICE_META),'auricwell.com'));
const auricwellLegalLocations = legalRouteEntries(tenantLegalProfiles.auricwell).map(entry => {
 const canonical = `https://auricwell.com${entry.canonical}`;
 const file = page('auricwell-domain', `legal-${entry.type}`, renderItscoLegalHtml(entry.type, tenantLegalProfiles.auricwell));
 return (entry.path === entry.canonical ? location(entry.path, file) : `location = ${entry.path} { return 301 ${canonical}$is_args$args; }`)
   + `\n location = ${entry.path}/ { return 301 ${canonical}$is_args$args; }`;
}).join('\n');
server('auricwell.com',`${auricwellLocations}
 ${familyTransitionLocations}
 ${[...Object.values(secureReferralPages).map(site=>site.path),'/tisireferrals','/referrals/review'].map(path=>`location = ${path} { add_header Cache-Control \"no-store\" always; add_header Referrer-Policy \"no-referrer\" always; add_header X-Robots-Tag \"noindex, nofollow\" always; try_files ${officeShell} =404; }\nlocation = ${path}/ { return 302 ${path}; }`).join('\n')}
 location ^~ /conversa/ { add_header Cache-Control "no-store" always; add_header X-Robots-Tag "noindex, nofollow" always; try_files ${conversaShell} =404; }
 location = /mobile { add_header Cache-Control "no-store" always; add_header X-Robots-Tag "noindex" always; try_files /mobile.html =404; }
 location ^~ /mobile/ { add_header Cache-Control "no-store" always; add_header X-Robots-Tag "noindex" always; try_files /mobile.html =404; }
 location = /mobile.html { add_header Cache-Control "no-store" always; add_header X-Robots-Tag "noindex" always; try_files $uri =404; }
 location = /mobile-sw.js { add_header Cache-Control "no-cache" always; add_header Service-Worker-Allowed "/mobile/" always; try_files $uri =404; }
 ${auricwellLegalLocations}
 location = /account/text-verification { add_header Cache-Control "no-store" always; return 302 https://auricwell-65v3jdyqba-wm.a.run.app/account/text-verification$is_args$args; }
 location = /account/text-verification/ { return 302 /account/text-verification$is_args$args; }
 location ^~ /join/my-room/ { add_header Cache-Control "no-store" always; add_header X-Robots-Tag "noindex, nofollow" always; try_files ${officeShell} =404; }
 location = /app { add_header Cache-Control "no-store"; add_header X-Robots-Tag "noindex" always; try_files /auricwell.html =404; }
 location ^~ /app/ { add_header Cache-Control "no-store"; add_header X-Robots-Tag "noindex" always; try_files /auricwell.html =404; }
 location = /demo { add_header Cache-Control "no-store"; add_header X-Robots-Tag "noindex" always; try_files /auricwell-demo.html =404; }
 location = /auricwell { return 302 https://auricwell.com/$is_args$args; }
 location = /auricwell/app { return 302 https://auricwell.com/app$is_args$args; }
 location ^~ /auricwell/app/ { rewrite ^/auricwell/app/(.*)$ https://auricwell.com/app/$1 redirect; }`);
redirect('www.auricwell.com','https://auricwell.com');
// The kiosk hostname itself is generated by build-office-sites; only its old alias redirects.
console.log('Prepared dedicated product websites and app entry points.');
