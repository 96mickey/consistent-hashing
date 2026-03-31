const API = '/api';

async function request(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

export const kv = {
  list: () => request('/kv').then((d) => d.items || []),
  get: (key) => request(`/kv/${encodeURIComponent(key)}`),
  create: (key, value) => request('/kv', { method: 'POST', body: JSON.stringify({ key, value }) }),
  update: (key, value) => request('/kv', { method: 'POST', body: JSON.stringify({ key, value }) }),
  delete: (key) => request(`/kv/${encodeURIComponent(key)}`, { method: 'DELETE' }),
};

export const nodes = {
  list: () => request('/nodes').then((d) => d.nodes || []),
  add: (nodeId) => request('/nodes', { method: 'POST', body: JSON.stringify({ nodeId }) }),
  remove: (nodeId) => request(`/nodes/${encodeURIComponent(nodeId)}`, { method: 'DELETE' }),
};

export const ring = () => request('/ring');
