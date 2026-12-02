const phoneSql = column => `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(${column},''),'+',''),'(',''),')',''),'-',''),' ',''),'.','')`;
export function clientDirectoryBirthdate(text) {
  const dob=text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/) || text.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/);
  if(dob){
    const parts=dob[1].length===4?[dob[1],dob[2],dob[3]]:[dob[3],dob[1],dob[2]];
    const date=parts.map((part,index)=>index?part.padStart(2,'0'):part).join('-');
    if(Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date)return date;
  }
  return null;
}
export function clientDirectorySearch(search) {
  const text=String(search || '').trim().slice(0,200);
  if(!text)return {sql:'',params:[]};
  const birthday=clientDirectoryBirthdate(text);
  if(birthday)return {sql:' AND c.date_of_birth=?',params:[birthday]};
  const rawDigits=text.replace(/\D/g,'');
  const digits=rawDigits.length===11 && rawDigits.startsWith('1')?rawDigits.slice(1):rawDigits;
  if(/^[+\d\s().-]+$/.test(text) && digits.length>=7){
    return {sql:` AND (COALESCE(c.identifier_code,'') LIKE ? OR ${phoneSql('c.contact_phone')} LIKE ? OR EXISTS (SELECT 1 FROM client_guardians directory_guardian
      JOIN users directory_guardian_user ON directory_guardian_user.id=directory_guardian.guardian_user_id
      WHERE directory_guardian.client_id=c.id AND (${['phone_number','personal_phone','work_phone'].map(field=>`${phoneSql('directory_guardian_user.'+field)} LIKE ?`).join(' OR ')})))`,params:[`%${text}%`,...Array(4).fill(`%${digits}%`)]};
  }
  const terms=text.split(/\s+/).filter(Boolean).slice(0,12),params=[];
  const sql=terms.map(term=>{
    const value=`%${term}%`;
    params.push(...Array(9).fill(value));
    return ` AND (c.initials LIKE ? OR COALESCE(c.full_name,'') LIKE ? OR COALESCE(c.identifier_code,'') LIKE ?
      OR CONCAT(COALESCE(provider.first_name,''),' ',COALESCE(provider.last_name,'')) LIKE ?
      OR COALESCE(org.name,'') LIKE ? OR COALESCE(cs.label,'') LIKE ? OR COALESCE(c.email,'') LIKE ?
      OR COALESCE(c.contact_phone,'') LIKE ? OR EXISTS (SELECT 1 FROM client_guardians directory_guardian
        JOIN users directory_guardian_user ON directory_guardian_user.id=directory_guardian.guardian_user_id
        WHERE directory_guardian.client_id=c.id AND CONCAT(COALESCE(directory_guardian_user.first_name,''),' ',COALESCE(directory_guardian_user.last_name,''),' ',COALESCE(directory_guardian_user.email,'')) LIKE ?))`;
  }).join('');
  return {sql,params};
}
