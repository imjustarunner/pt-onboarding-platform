function luminance(hex) {
 let value=String(hex || '').trim().replace(/^#/,'');
 if (/^[0-9a-f]{3}$/i.test(value)) value=[...value].map(c=>c+c).join('');
 if (!/^[0-9a-f]{6}$/i.test(value)) return null;
 const channels=[0,2,4].map(i=>parseInt(value.slice(i,i+2),16)/255).map(c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4);
 return channels[0]*0.2126+channels[1]*0.7152+channels[2]*0.0722;
}
export function contrastRatio(a,b) { const x=luminance(a),y=luminance(b);return x==null||y==null?null:(Math.max(x,y)+0.05)/(Math.min(x,y)+0.05); }
export function contrastTextColor(background) {
 const value=luminance(background);
 if(value==null)return '#ffffff';
 const dark=contrastRatio(background,'#111827'),light=contrastRatio(background,'#ffffff');
 if(Math.max(dark,light)<4.5)return '#000000';
 return dark>=light?'#111827':'#ffffff';
}
export function readableBrandText(primary,background='#ffffff') {
 return (contrastRatio(primary,background)||0)>=4.5?primary:'#173c31';
}
