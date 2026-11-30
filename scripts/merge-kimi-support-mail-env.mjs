import { pathToFileURL } from 'node:url';

export function mergeKimiSupportMailEnvironment(domains, aliases) {
  const legacy = 'innerstrengthin.com,itsco.health,mh4kidz.org,nextleveluplcc.com,plottwistco.com,auricwell.com,plotlinepo.com';
  const list = String(domains || legacy).split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (list.some(s => !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(s))) throw new Error('Invalid relay domain configuration');
  const grants = JSON.parse(aliases || '{}');
  if (!grants || typeof grants !== 'object' || Array.isArray(grants) ||
      Object.values(grants).some(value => !Array.isArray(value) || value.some(address => typeof address !== 'string'))) {
    throw new Error('Invalid scoped sender configuration');
  }
  return {
    WORKSPACE_EMAIL_RELAY_DOMAINS: [...new Set([...list, 'kimicain.com'])].join(','),
    CODEX_ASSISTANT_MAIL_ALIASES: JSON.stringify({...grants, kimi: [...new Set([...(grants.kimi || []), 'support@kimicain.com'])]})
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = mergeKimiSupportMailEnvironment(process.env.CURRENT_RELAY_DOMAINS, process.env.CURRENT_MAIL_ALIASES);
  process.stdout.write(`|WORKSPACE_EMAIL_RELAY_DOMAINS=${result.WORKSPACE_EMAIL_RELAY_DOMAINS}|CODEX_ASSISTANT_MAIL_ALIASES=${result.CODEX_ASSISTANT_MAIL_ALIASES}`);
}
