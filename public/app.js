/**
 * UI logic: ring diagram, form, keys table, node management.
 */

const API = '/api';

const NODE_COLORS = ['#7c9cff', '#cf7a6b', '#6bcf7a', '#cfb86b', '#b86bcf', '#6bcfb8'];

function getNodeColor(nodeId, index) {
  const i = index >= 0 ? index % NODE_COLORS.length : 0;
  return NODE_COLORS[i];
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json', ...options.headers }, ...options });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || res.statusText);
  }
  return res.json();
}

// ---- Ring canvas ----
const canvas = document.getElementById('ringCanvas');
const ctx = canvas.getContext('2d');
const RING_SIZE = 2 ** 32;
const cx = canvas.width / 2;
const cy = canvas.height / 2;
const radius = 170;

function hashToAngle(hash) {
  return (hash / RING_SIZE) * 2 * Math.PI;
}

function angleToXY(angle) {
  return {
    x: cx + radius * Math.cos(angle),
    y: cy - radius * Math.sin(angle),
  };
}

function drawRing(ringState, keys = []) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.width;
  const h = canvas.height;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.scale(dpr, dpr);

  ctx.clearRect(0, 0, w, h);

  // Ring circle
  ctx.strokeStyle = '#2a2a3a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
  ctx.stroke();

  const nodes = ringState.nodes || [];
  const ring = ringState.ring || [];
  const firstHashByNode = {};
  ring.forEach(({ hash, nodeId }) => {
    if (firstHashByNode[nodeId] === undefined) firstHashByNode[nodeId] = hash;
  });

  // Draw vnode segments (simplified: one arc per node from first to "last" vnode)
  nodes.forEach((nodeId, idx) => {
    const firstHash = firstHashByNode[nodeId];
    if (firstHash === undefined) return;
    const angle = hashToAngle(firstHash);
    const { x, y } = angleToXY(angle);
    ctx.fillStyle = getNodeColor(nodeId, idx);
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, 2 * Math.PI);
    ctx.fill();
    ctx.strokeStyle = '#0f0f14';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#e8e6e3';
    ctx.font = '11px JetBrains Mono';
    ctx.textAlign = 'center';
    const labelOffset = 24;
    ctx.fillText(nodeId, cx + (radius + labelOffset) * Math.cos(angle), cy - (radius + labelOffset) * Math.sin(angle));
  });

  // Key positions (small dots)
  keys.forEach((item) => {
    const angle = hashToAngle(item.hash);
    const { x, y } = angleToXY(angle);
    ctx.fillStyle = 'rgba(232, 230, 227, 0.7)';
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, 2 * Math.PI);
    ctx.fill();
  });
}

function renderLegend(nodes) {
  const el = document.getElementById('ringLegend');
  el.innerHTML = nodes.map((nodeId, i) =>
    `<span><span class="dot" style="background:${getNodeColor(nodeId, i)}"></span> ${nodeId}</span>`
  ).join('');
}

// ---- Data ----
async function loadRing() {
  return fetchJson(`${API}/ring`);
}

async function loadKeys() {
  const data = await fetchJson(`${API}/kv`);
  return data.items || [];
}

async function loadNodes() {
  const data = await fetchJson(`${API}/nodes`);
  return data.nodes || [];
}

function renderKeysTable(items) {
  const tbody = document.getElementById('keysTableBody');
  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="4" class="empty-state">No keys yet. Add a key above.</td></tr>';
    return;
  }
  const nodes = items.reduce((set, i) => set.add(i.nodeId), new Set());
  const nodeList = [...nodes];
  tbody.innerHTML = items.map((item) => {
    const nodeIdx = nodeList.indexOf(item.nodeId);
    const color = getNodeColor(item.nodeId, nodeIdx);
    return `<tr>
      <td>${escapeHtml(item.key)}</td>
      <td>${escapeHtml(String(item.value).slice(0, 50))}${String(item.value).length > 50 ? '…' : ''}</td>
      <td class="hash-cell">${item.hash}</td>
      <td class="node-cell"><span class="node-badge" style="background:${color}20;color:${color}">${escapeHtml(item.nodeId)}</span></td>
    </tr>`;
  }).join('');
}

function escapeHtml(s) {
  const div = document.createElement('div');
  div.textContent = s;
  return div.innerHTML;
}

function renderNodePills(nodes) {
  const el = document.getElementById('nodePills');
  if (!nodes.length) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = nodes.map((nodeId, i) => {
    const color = getNodeColor(nodeId, i);
    return `<span class="node-pill">
      <span style="width:8px;height:8px;border-radius:50%;background:${color}"></span>
      ${escapeHtml(nodeId)}
      <button type="button" data-node="${escapeHtml(nodeId)}" title="Remove node">×</button>
    </span>`;
  }).join('');
  el.querySelectorAll('button[data-node]').forEach((btn) => {
    btn.addEventListener('click', () => removeNode(btn.dataset.node));
  });
}

async function refreshAll() {
  try {
    const [ringState, keys, nodes] = await Promise.all([loadRing(), loadKeys(), loadNodes()]);
    drawRing(ringState, keys);
    renderLegend(ringState.nodes || nodes);
    renderKeysTable(keys);
    renderNodePills(nodes);
  } catch (e) {
    console.error('Refresh failed', e);
  }
}

// ---- Form ----
document.getElementById('kvForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const key = document.getElementById('key').value.trim();
  const value = document.getElementById('value').value.trim();
  const resultEl = document.getElementById('assignmentResult');
  resultEl.classList.remove('empty');
  resultEl.classList.add('loading');
  try {
    const data = await fetchJson(`${API}/kv`, {
      method: 'POST',
      body: JSON.stringify({ key, value }),
    });
    resultEl.innerHTML = `Key <strong>${escapeHtml(key)}</strong> → hash <code>${data.hash}</code> → node <span class="node-badge" style="background:#7c9cff20;color:#7c9cff">${escapeHtml(data.nodeId)}</span>`;
    document.getElementById('key').value = '';
    document.getElementById('value').value = '';
    await refreshAll();
  } catch (err) {
    resultEl.innerHTML = `<span class="error-msg">${escapeHtml(err.message)}</span>`;
  }
  resultEl.classList.remove('loading');
});

function showRedistributionFeedback(title, items) {
  const el = document.getElementById('redistributionFeedback');
  if (!items || items.length === 0) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = `
    <div class="feedback-title">${escapeHtml(title)}</div>
    <ul class="feedback-list">
      ${items.map((m) => `<li><code>${escapeHtml(m.key)}</code> → ${escapeHtml(m.from)} → ${escapeHtml(m.to)}</li>`).join('')}
    </ul>
  `;
  setTimeout(() => { el.innerHTML = ''; }, 15000);
}

document.getElementById('addNodeBtn').addEventListener('click', async () => {
  const input = document.getElementById('newNodeId');
  const nodeId = input.value.trim();
  if (!nodeId) return;
  try {
    const data = await fetchJson(`${API}/nodes`, { method: 'POST', body: JSON.stringify({ nodeId }) });
    input.value = '';
    if (data.migrated && data.migrated.length) {
      showRedistributionFeedback(`Data redistribution: ${data.migrated.length} key(s) migrated to ${nodeId}`, data.migrated);
    }
    await refreshAll();
  } catch (err) {
    alert(err.message);
  }
});

async function removeNode(nodeId) {
  if (!confirm(`Remove node "${nodeId}"? Keys on this node will be remapped to others.`)) return;
  try {
    const data = await fetchJson(`${API}/nodes/${encodeURIComponent(nodeId)}`, { method: 'DELETE' });
    if (data.remapped && data.remapped.length) {
      showRedistributionFeedback(`Data redistribution: ${data.remapped.length} key(s) remapped from ${nodeId}`, data.remapped);
    }
    await refreshAll();
  } catch (err) {
    alert(err.message);
  }
}

// Initial load
refreshAll();
