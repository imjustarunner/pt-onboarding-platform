// The existing board protocol already transports small raster worksheet excerpts.
// Limit inline diagram images more tightly because each tool action stores a state
// snapshot. Use the application's authorized media storage for larger images later.
export const DIAGRAM_IMAGE_LIMIT=180000;
export const diagramTemplates = Object.freeze({
 geometry:{title:'Triangle',pins:[[50,19],[66,49],[50,77]],labels:['Vertex','Side','Base']},
 plant:{title:'Plant parts',pins:[[50,23],[33,43],[50,61],[50,87]],labels:['Flower','Leaf','Stem','Roots']},
 circuit:{title:'Simple circuit',pins:[[24,50],[50,22],[77,50],[50,78]],labels:['Battery','Wire','Bulb','Switch']},
 blank:{title:'Custom diagram',pins:[],labels:[]}
});
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const text=(v,max)=>{if(typeof v!=='string'||!v.trim()||v.length>max)fail('Enter text within the displayed limit.');return v.trim();};
export function jpegDimensions(image){
 if(typeof image!=='string'||image.length>DIAGRAM_IMAGE_LIMIT||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(image))return null;
 try{const b=atob(image.slice(image.indexOf(',')+1));const byte=i=>b.charCodeAt(i);const u16=i=>byte(i)*256+byte(i+1);if(byte(0)!==255||byte(1)!==216||byte(b.length-2)!==255||byte(b.length-1)!==217)return null;
 let p=2;while(p+4<b.length){if(byte(p++)!==255)return null;while(byte(p)===255)p++;const marker=byte(p++);if(marker===218||marker===217)return null;const len=u16(p);if(len<2||p+len>b.length)return null;
 if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){if(len<8)return null;const height=u16(p+3),width=u16(p+5);return width>0&&height>0&&width<=1600&&height<=1600?{width,height}:null;}p+=len;}
 }catch{}return null;
}
export function validDiagramImage(image){return jpegDimensions(image)!==null;}
function point(c){if(![c.x,c.y].every(n=>Number.isInteger(n)&&n>=5&&n<=95))fail('Place the pin inside the diagram.');return {x:c.x,y:c.y};}
export function templateDiagram(s,template){
 const d=diagramTemplates[template];if(!d||!Object.hasOwn(diagramTemplates,template))fail('Choose a diagram template.');
 Object.assign(s,{template,diagramImage:null,diagramAlt:d.title,diagramRatio:1.5,targets:d.pins.map(([x,y],i)=>({id:i+1,x,y,text:String.fromCharCode(65+i)})),labels:d.labels.map((label,i)=>({id:100+i,text:label,targetId:null})),nextId:200,onePerTarget:true});return s;
}
export function diagramAction(s,a,c,host){
 if(!host&&!['attach','detachLabel'].includes(a))fail('Only the tutor can configure the diagram.',403);
 if(a==='diagramTemplate')templateDiagram(s,c.template);
 else if(a==='diagramImage'){
  const dims=jpegDimensions(c.image);if(!dims||!Number.isFinite(c.ratio)||c.ratio<0.25||c.ratio>4||Math.abs(c.ratio-dims.width/dims.height)>0.005)fail('Choose a compressed JPEG diagram, under 180 KB encoded, with a supported aspect ratio.');
  s.diagramImage=c.image;s.diagramRatio=c.ratio;s.diagramAlt=text(c.alt,160);s.template='custom';s.targets=[];s.labels=[];s.nextId=200;s.onePerTarget=true;
 }else if(a==='diagramAddPin'){
  if(s.targets.length>=24||s.labels.length>=24)fail('Use up to 24 target-label pairs.');
  const name=text(c.label,60),p=point(c);const targetId=s.nextId++;s.targets.push({id:targetId,text:String(s.targets.length+1),...p});s.labels.push({id:s.nextId++,text:name,targetId:null});
 }else if(a==='diagramDeleteTarget'){
  if(!s.targets.some(t=>t.id===c.target))fail('Choose a target.');s.targets=s.targets.filter(t=>t.id!==c.target);s.labels=s.labels.map(l=>l.targetId===c.target?{...l,targetId:null}:l);
 }else if(a==='diagramDeleteLabel'){
  if(!s.labels.some(l=>l.id===c.label))fail('Choose a label.');s.labels=s.labels.filter(l=>l.id!==c.label);
 }else if(a==='diagramSettings'){s.onePerTarget=c.onePerTarget===true; if(s.onePerTarget){const seen=new Set();s.labels.forEach(l=>{if(l.targetId!==null){if(seen.has(l.targetId))l.targetId=null;else seen.add(l.targetId);}});}}
 else if(a==='diagramReset'){s.labels.forEach(l=>l.targetId=null);}
 else return false;
 return true;
}
