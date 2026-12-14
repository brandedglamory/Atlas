import axios from 'axios';
import { assertApprovedOmnisBaseUrl } from './origin-policy.mjs';

let connection = null;
let conversationId = null;

/**
 * Keep tenant credentials in module memory only. Never place them in Vite
 * environment variables, localStorage, sessionStorage, URLs, or logs.
 */
export const configureOmnis = ({ baseUrl, tenantId, credential }) => {
  const { baseUrl: normalizedBaseUrl, origin: approvedOrigin } = assertApprovedOmnisBaseUrl(
    baseUrl,
    import.meta.env.VITE_OMNIS_ALLOWED_ORIGINS,
  );
  const normalizedTenantId = String(tenantId || '').trim();
  const normalizedCredential = String(credential || '').trim();

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(normalizedTenantId)) {
    throw new Error('Enter a valid OMNIS tenant UUID.');
  }
  if (normalizedCredential.length <= 'omnis_live_'.length || !normalizedCredential.startsWith('omnis_live_') || /\s/.test(normalizedCredential)) {
    throw new Error('Enter a valid tenant-bound OMNIS live credential.');
  }

  connection = {
    baseUrl: normalizedBaseUrl,
    origin: approvedOrigin,
    tenantId: normalizedTenantId,
    credential: normalizedCredential,
    identityVerified: false,
  };
  conversationId = null;
};

export const verifyOmnisIdentity = async () => {
  const api = client();
  try {
    const response = await api.get('/v1/identity/me');
    const identity = response.data;
    if (typeof identity?.tenant_id !== 'string' || identity.tenant_id.toLowerCase() !== connection.tenantId.toLowerCase()) {
      disconnectOmnis();
      throw new Error('The authenticated identity does not belong to the selected tenant.');
    }
    connection.identityVerified = true;
    return identity;
  } catch (error) {
    if (error?.response?.status === 401 || error?.response?.status === 403) {
      disconnectOmnis();
      throw new Error('OMNIS rejected this tenant credential. Check the credential and tenant UUID.');
    }
    throw new Error(error?.response?.data?.detail || error?.message || 'Could not verify the OMNIS tenant session.');
  }
};

export const disconnectOmnis = () => {
  connection = null;
  conversationId = null;
};

const client = () => {
  if (!connection) {
    throw new Error('Connect to your OMNIS tenant before sending a message.');
  }

  const currentUrl = new URL(connection.baseUrl);
  if (currentUrl.origin !== connection.origin) {
    disconnectOmnis();
    throw new Error('The OMNIS endpoint changed during this session. Reconnect before continuing.');
  }

  return axios.create({
    baseURL: connection.baseUrl,
    withCredentials: false,
    timeout: 60000,
    headers: {
      Authorization: `Bearer ${connection.credential}`,
      'X-OMNIS-Tenant': connection.tenantId,
      'Content-Type': 'application/json',
    },
  });
};

export const askOmniGPT = async (prompt) => {
  const message = String(prompt || '').trim();
  if (!message) throw new Error('Enter a message first.');
  if (!connection?.identityVerified) throw new Error('Verify the approved OMNIS tenant connection before sending messages.');

  const api = client();

  try {
    if (!conversationId) {
      const created = await api.post('/v1/tenant/assistant/conversations', {
        title: message.slice(0, 80),
      });
      conversationId = created.data?.conversation?.conversation_id;
      if (!conversationId) {
        throw new Error('OMNIS did not return a conversation ID.');
      }
    }

    const response = await api.post(
      `/v1/tenant/assistant/conversations/${encodeURIComponent(conversationId)}/messages`,
      { message },
    );

    const data = response.data;
    const answer = data?.reply;

    if (typeof answer !== 'string' || !answer.trim()) {
      throw new Error('OMNIS returned an unexpected assistant response.');
    }
    return answer;
  } catch (error) {
    const status = error?.response?.status;
    if (status === 401 || status === 403) {
      disconnectOmnis();
      throw new Error('OMNIS rejected this tenant credential. Reconnect with a valid credential.');
    }
    throw new Error(
      error?.response?.data?.detail ||
      error?.message ||
      'The OMNIS request failed.',
    );
  }
};
