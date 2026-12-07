import {DatabaseSync} from 'node:sqlite';

// Execute production SQL against SQLite, changing dialect only. This is not a
// MySQL substitute: native lock, collation and migration gates remain separate.
const conflictKeys={
  communication_conversation_reads:'conversation_id,user_id',
  support_ticket_reads:'ticket_id,user_id',
  chat_thread_reads:'thread_id,user_id',
  chat_message_deletes:'message_id,user_id',
  mobile_message_archives:'user_id,source_kind,source_id',
  conversa_user_read_epochs:'user_id'
};
export function conversaSqlite(schema) {
  const raw=new DatabaseSync(':memory:');
  for(const [name,compare] of [['GREATEST',(a,b)=>a>b],['LEAST',(a,b)=>a<b]])raw.function(name,{varargs:true},(...args)=>args.some(v=>v==null)?null:args.reduce((a,b)=>compare(a,b)?a:b));
  raw.function('CONCAT_WS',{varargs:true},(separator,...values)=>values.filter(v=>v!=null).join(separator));
  raw.exec(schema);
  const calls=[];
  const translate=statement=>{
    let sql=statement.replace(/<=>/g,' IS ').replace(/\bNOW\(\)/g,'CURRENT_TIMESTAMP').replace(/\s+FOR UPDATE\b/g,'');
    sql=sql.replace("GROUP_CONCAT(CONCAT_WS(' ',u.first_name,u.last_name) ORDER BY u.id SEPARATOR ', ')","GROUP_CONCAT(CONCAT_WS(' ',u.first_name,u.last_name), ', ')");
    if(/ON DUPLICATE KEY UPDATE/i.test(sql)){
      const table=sql.match(/INSERT\s+INTO\s+(\w+)/i)?.[1];
      if(!conflictKeys[table])throw Error(`Unmapped SQLite dialect adapter target: ${table}`);
      sql=sql.replace(/ON DUPLICATE KEY UPDATE/i,`ON CONFLICT(${conflictKeys[table]}) DO UPDATE SET`)
        .replace(/VALUES\((\w+)\)/g,'excluded.$1');
    }
    return sql;
  };
  const parameter=value=>value instanceof Date?value.toISOString().slice(0,19).replace('T',' '):typeof value==='boolean'?Number(value):value;
  const execute=async(statement,params=[])=>{
    calls.push([statement,params]);
    const sql=translate(statement),prepared=raw.prepare(sql),args=params.map(parameter);
    if(/^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql))return [prepared.all(...args)];
    const result=prepared.run(...args);return [{affectedRows:Number(result.changes),insertId:Number(result.lastInsertRowid)}];
  };
  return {raw,execute,calls,translate,close:()=>raw.close()};
}
