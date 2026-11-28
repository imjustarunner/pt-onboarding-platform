import axios from 'axios';

/** Keep clinical calls on the retained mobile session, never a desktop login. */
export function mobileClinicalClient(apiBase, sessionToken) {
  return mobileWorkspaceClient(apiBase, sessionToken, '/clinical');
}

export function mobileWorkspaceClient(apiBase, sessionToken, prefix = '') {
  const config = value => ({ ...value, withCredentials:true, headers:{ ...value?.headers, 'X-Quick-View-Session':sessionToken } });
  return {
    get:(path,options) => axios.get(`${apiBase}${prefix}${path}`,config(options)),
    post:(path,body,options) => axios.post(`${apiBase}${prefix}${path}`,body,config(options)),
    put:(path,body,options) => axios.put(`${apiBase}${prefix}${path}`,body,config(options)),
    delete:(path,options) => axios.delete(`${apiBase}${prefix}${path}`,config(options)),
    patch:(path,body,options) => axios.patch(`${apiBase}${prefix}${path}`,body,config(options))
  };
}
