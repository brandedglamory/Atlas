import { assertApprovedOmnisBaseUrl } from './origin-policy.mjs';

let connection = null; let conversationId = null;

export const configureOmnis = ({ baseUrl, tenantId, credential }) => {
  const { baseUrl: normalizedBaseUrl, origin: approvedOrigin } = assertApprovedOmnisBaseUrl(baseUrl, import.meta.env.VITE_OMNIS_ALLOWED_ORIGINS);
  const normalizedTenantId = String(tenantId || '').trim(); const normalizedCredential = String(credential || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(normalizedTenantId)) throw new Error('Enter a valid OMNIS tenant UUID.');
  if (normalizedCredential.length <= 'omnis_live_'.length || !normalizedCredential.startsWith('omnis_live_') || /\\s/.test(normalizedCredential)) throw new Error('Enter a valid tenant-bound OMNIS live credential.');
  connection = { baseUrl: normalizedBaseUrl, origin: approvedOrigin, tenantId: normalizedTenantId, credential: normalizedCredential, identityVerified: false }; conversationId = null;
};

export const disconnectOmnis = () => { connection = null; conversationId = null; };

const client = () => {
  if (!connection) throw new Error('Connect to your OMNIS tenant before sending a message.');
  const currentUrl = new URL(connection.baseUrl);
  if (currentUrl.origin !== connection.origin) { disconnectOmnis(); throw new Error('The OMNIS endpoint changed during this session. Reconnect before continuing.'); }
  const request = async (method, path, body) => {
    const url = new URL(connection.baseUrl.replace(/\\/+$/, '') + path);
    if (url.origin !== connection.origin) { disconnectOmnis(); throw new Error('The OMNIS request origin changed. Reconnect before continuing.'); }
    const response = await fetch(url.href, { method, mode: 'cors', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', headers: { Authorization: 'Bearer ' + connection.credential, 'X-OMNIS-Tenant': connection.tenantId, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await response.json().catch(() => null);
    if (!response.ok) { const error = new Error(data?.detail || ('OMNIS request failed with HTTP ' + response.status + '.')); error.response = { status: response.status, data }; throw error; }
    return { data };
  };
  return { get: (path) => request('GET', path), post: (path, body) => request('POST', path, body) };
};

export const verifyOmnisIdentity = async () => {
  const api = client();
  try { const response = await api.get('/v1/identity/me'); const identity = response.data;
    if (typeof identity?.tenant_id !== 'string' || identity.tenant_id.toLowerCase() !== connection.tenantId.toLowerCase()) { disconnectOmnis(); throw new Error('The authenticated identity does not belong to the selected tenant.'); }
    connection.identityVerified = true; return identity;
  } catch (error) {
    if (error?.response?.status === 401 || error?.response?.status === 403) { disconnectOmnis(); throw new Error('OMNIS rejected this tenant credential. Check the credential and tenant UUID.'); }
    throw new Error(error?.response?.data?.detail || error?.message || 'Could not verify the OMNIS tenant session.');
  }
};

export const askOmniGPT = async (prompt) => {
  const message = String(prompt || '').trim(); if (!message) throw new Error('Enter a message first.');
  if (!connection?.identityVerified) throw new Error('Verify the approved OMNIS tenant connection before sending messages.');
  const api = client();
  try {
    if (!conversationId) { const created = await api.post('/v1/tenant/assistant/conversations', { title: message.slice(0, 80) }); conversationId = created.data?.conversation?.conversation_id; if (!conversationId) throw new Error('OMNIS did not return a conversation ID.'); }
    const response = await api.post('/v1/tenant/assistant/conversations/' + encodeURIComponent(conversationId) + '/messages', { message });
    const answer = response.data?.reply; if (typeof answer !== 'string' || !answer.trim()) throw new Error('OMNIS returned an unexpected assistant response.'); return answer;
  } catch (error) { const status = error?.response?.status; if (status === 401 || status === 403) { disconnectOmnis(); throw new Error('OMNIS rejected this tenant credential. Reconnect with a valid credential.'); } throw new Error(error?.response?.data?.detail || error?.message || 'The OMNIS request failed.'); }
};