import {ids} from './catalog.js';
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const hostOnly=h=>{if(!h)fail('Only the tutor can configure this activity.',403);};
const int=(n,min,max)=>{if(!Number.isInteger(n)||n<min||n>max)fail('Choose a value in the displayed range.');return n;};
const choose=(v,options)=>{if(!options.includes(v))fail('Choose an available option.');return v;};
const point=(x,y)=>({x:int(x,0,100),y:int(y,0,100)});
export const advancedMathIds=[ids.algebra,ids.balance,ids.coordinates,ids.placeValue];
export const tileKinds=['one','x','x2'];
export function createAdvancedMath(base){switch(base.toolId){
 case ids.algebra:return {...base,pieces:[{id:1,kind:'x',sign:1,x:20,y:20},{id:2,kind:'one',sign:1,x:65,y:20},{id:3,kind:'one',sign:-1,x:65,y:45}],nextId:4,showExpression:true};
 case ids.balance:return {...base,left:{x:2,one:1},right:{x:0,one:7},showSolution:false};
 case ids.coordinates:return {...base,range:5,points:[{id:1,x:-2,y:-1},{id:2,x:2,y:3}],nextId:3,connect:true,showSlope:true,showLabels:true};
 case ids.placeValue:return {...base,minPower:0,maxPower:3,digits:{0:2,1:4,2:3,3:null},showValue:true};
 default:fail('Unknown mathematics activity.');}}
export function algebraCoefficients(pieces){return Object.fromEntries(tileKinds.map(kind=>[kind,pieces.filter(p=>p.kind===kind).reduce((n,p)=>n+p.sign,0)]));}
export function expressionText(c){const terms=[['x2','x²'],['x','x'],['one','']].filter(([k])=>c[k]);return terms.map(([k,v],i)=>{const n=c[k],abs=Math.abs(n);return `${n<0?(i?' − ':'−'):(i?' + ':'')}${v&&abs===1?'':abs}${v}`;}).join('')||'0';}
export function balanceSolution(s){const coefficient=s.left.x-s.right.x,constant=s.right.one-s.left.one;return coefficient?{type:'one',value:constant/coefficient}:constant?{type:'none'}:{type:'all'};}
export function graphSlope(points){if(points.length!==2)return null;const [a,b]=points,dx=b.x-a.x,dy=b.y-a.y;if(dx===0)return {dx,dy,label:dy===0?'Same point':'Undefined'};let n=dy,d=dx;if(d<0){d=-d;n=-n;}const gcd=(a,b)=>b?gcd(b,a%b):a;const g=gcd(Math.abs(n),d);n/=g;d/=g;return {dx,dy,label:d===1?String(n):`${n}/${d}`};}
export function placeValueTotal(s){let n=0;for(let p=s.minPower;p<=s.maxPower;p++)n+=(s.digits[p]||0)*10**p;return Number(n.toFixed(Math.max(0,-s.minPower)));}
export function placeName(p){return ({4:'Ten thousands',3:'Thousands',2:'Hundreds',1:'Tens',0:'Ones','-1':'Tenths','-2':'Hundredths'})[p];}
export function advancedMathAction(s,a,c,host){
 if(s.toolId===ids.algebra){
  if(a==='algebraAdd'){if(s.pieces.length>=80)fail('Use up to 80 algebra tiles.');s.pieces.push({id:s.nextId++,kind:choose(c.kind,tileKinds),sign:choose(c.sign,[-1,1]),...point(c.x,c.y)});}
  else if(a==='algebraMove'){const p=s.pieces.find(p=>p.id===c.id);if(!p)fail('Choose a tile.');Object.assign(p,point(c.x,c.y));}
  else if(a==='algebraCancel'){const p=s.pieces.find(p=>p.id===c.first),q=s.pieces.find(p=>p.id===c.second);if(!p||!q||p===q||p.kind!==q.kind||p.sign!==-q.sign)fail('Choose equal-size tiles of opposite signs.');s.pieces=s.pieces.filter(x=>x!==p&&x!==q);}
  else if(a==='algebraRemove'){hostOnly(host);s.pieces=s.pieces.filter(p=>p.id!==c.id);}
  else if(a==='algebraSettings'){hostOnly(host);s.showExpression=c.showExpression===true;}
  else fail('Unknown algebra tile action.');
 }else if(s.toolId===ids.balance){
  if(a==='balanceSettings'){hostOnly(host);for(const side of ['left','right'])s[side]={x:int(c[side]?.x,0,12),one:int(c[side]?.one,0,30)};s.showSolution=c.showSolution===true;}
  else if(a==='balanceBoth'){const k=choose(c.kind,['x','one']),delta=choose(c.delta,[-1,1]);for(const side of ['left','right'])int(s[side][k]+delta,0,k==='x'?12:30);s.left[k]+=delta;s.right[k]+=delta;}
  else if(a==='balanceDivide'){const divisor=int(c.divisor,2,12);if(['left','right'].some(side=>['x','one'].some(k=>s[side][k]%divisor!==0)))fail('Choose a divisor that makes whole tiles on both sides.');for(const side of ['left','right'])for(const k of ['x','one'])s[side][k]/=divisor;}
  else fail('Apply the same operation on both sides.');
 }else if(s.toolId===ids.coordinates){
  const pos=()=>({x:int(c.x,-s.range,s.range),y:int(c.y,-s.range,s.range)});
  if(a==='graphAdd'){if(s.points.length>=24)fail('Use up to 24 points.');s.points.push({id:s.nextId++,...pos()});}
  else if(a==='graphMove'){const p=s.points.find(p=>p.id===c.id);if(!p)fail('Choose a point.');Object.assign(p,pos());}
  else if(a==='graphRemove'){hostOnly(host);s.points=s.points.filter(p=>p.id!==c.id);}
  else if(a==='graphSettings'){hostOnly(host);const range=int(c.range,2,10);if(s.points.some(p=>Math.abs(p.x)>range||Math.abs(p.y)>range))fail('Move or remove points outside the new range first.');s.range=range;s.connect=c.connect===true;s.showSlope=c.showSlope===true;s.showLabels=c.showLabels===true;}
  else fail('Unknown graph action.');
 }else if(s.toolId===ids.placeValue){
  if(a==='placeDigit'){const p=int(c.power,s.minPower,s.maxPower);s.digits[p]=c.digit===null?null:int(c.digit,0,9);}
  else if(a==='moveDigit'){const from=int(c.from,s.minPower,s.maxPower),to=int(c.to,s.minPower,s.maxPower);[s.digits[from],s.digits[to]]=[s.digits[to],s.digits[from]];}
  else if(a==='placeSettings'){hostOnly(host);const min=int(c.minPower,-2,0),max=int(c.maxPower,0,4);const digits={};for(let i=min;i<=max;i++)digits[i]=s.digits[i]??null;s.minPower=min;s.maxPower=max;s.digits=digits;s.showValue=c.showValue===true;}
  else fail('Unknown place-value action.');
 }else fail('Unknown mathematics activity.');
}
