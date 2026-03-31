import { useState, useEffect, useCallback } from 'react';
import { kv, nodes, ring } from './api';
import './App.css';

const USER_PREFIX = 'user:';

function slugify(s) {
  return String(s)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}

function parseUser(item) {
  if (!item || !item.key?.startsWith(USER_PREFIX)) return null;
  let data = { name: '', email: '' };
  try {
    data = typeof item.value === 'string' ? JSON.parse(item.value) : item.value;
  } catch (_) {
    data = { name: String(item.value), email: '' };
  }
  return { ...item, key: item.key, name: data.name || '', email: data.email || '' };
}

function UserList({ users, onEdit, onDelete, loading }) {
  if (loading) return <p className="muted">Loading users…</p>;
  if (!users.length) return <p className="muted">No users yet. Create one below.</p>;
  return (
    <table className="user-table">
      <thead>
        <tr>
          <th>Name</th>
          <th>Email</th>
          <th>Node (hash ring)</th>
          <th>Hash</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {users.map((u) => (
          <tr key={u.key}>
            <td>{u.name}</td>
            <td>{u.email}</td>
            <td><span className="node-badge">{u.nodeId}</span></td>
            <td className="hash-cell">{u.hash}</td>
            <td>
              <button type="button" className="btn-sm" onClick={() => onEdit(u)}>Edit</button>
              <button type="button" className="btn-sm danger" onClick={() => onDelete(u)}>Delete</button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function UserForm({ user, onSave, onCancel }) {
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const isEdit = !!user?.key;

  const handleSubmit = (e) => {
    e.preventDefault();
    const value = JSON.stringify({ name: name.trim(), email: email.trim() });
    if (isEdit) {
      onSave({ key: user.key, value });
    } else {
      const key = `${USER_PREFIX}${slugify(name) || 'user'}-${Date.now()}`;
      onSave({ key, value });
    }
  };

  return (
    <form className="user-form" onSubmit={handleSubmit}>
      <h3>{isEdit ? 'Edit user' : 'New user'}</h3>
      {isEdit && <p className="key-hint">Key: <code>{user.key}</code> (unchanged — determines node)</p>}
      <label>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} required />
      </label>
      <label>
        Email
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <div className="form-actions">
        <button type="submit">Save</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function NodeList({ nodeList, onRemove, onAdd, disabled }) {
  const [newNodeId, setNewNodeId] = useState('');
  const handleAdd = async () => {
    if (!newNodeId.trim()) return;
    try {
      await onAdd(newNodeId.trim());
      setNewNodeId('');
    } catch (_) {}
  };
  return (
    <div className="node-list">
      <p className="muted">Hash ring nodes. Add/remove nodes to see how consistent hashing redistributes users.</p>
      {onAdd && (
        <div className="add-node-row">
          <input
            type="text"
            placeholder="e.g. node_3"
            value={newNodeId}
            onChange={(e) => setNewNodeId(e.target.value)}
            className="node-input"
          />
          <button type="button" onClick={handleAdd} disabled={disabled}>Add node</button>
        </div>
      )}
      {!nodeList.length ? <p className="muted">No nodes in the ring.</p> : (
      <ul>
        {nodeList.map((n) => (
          <li key={n}>
            <span className="node-badge">{n}</span>
            <button
              type="button"
              className="btn-sm danger"
              onClick={() => onRemove(n)}
              disabled={disabled || nodeList.length <= 1}
              title={nodeList.length <= 1 ? 'Keep at least one node' : 'Remove node (users will be reshuffled)'}
            >
              Remove node
            </button>
          </li>
        ))}
      </ul>
      )}
    </div>
  );
}

function App() {
  const [users, setUsers] = useState([]);
  const [nodeList, setNodeList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null); // 'create' | { type: 'edit', user } | null
  const [assignment, setAssignment] = useState(null); // { key, nodeId, hash } after create
  const [redistribution, setRedistribution] = useState(null); // { removed, remapped } or { migrated }
  const [nodeAction, setNodeAction] = useState(false);

  const loadUsers = useCallback(async () => {
    try {
      const items = await kv.list();
      setUsers(items.filter((i) => i.key?.startsWith(USER_PREFIX)).map(parseUser).filter(Boolean));
    } catch (e) {
      console.error(e);
      setUsers([]);
    }
  }, []);

  const loadNodes = useCallback(async () => {
    try {
      const list = await nodes.list();
      setNodeList(list);
    } catch (e) {
      console.error(e);
      setNodeList([]);
    }
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await Promise.all([loadUsers(), loadNodes()]);
      setLoading(false);
    })();
  }, [loadUsers, loadNodes]);

  const handleSaveUser = async ({ key, value }) => {
    try {
      const res = await kv.create(key, value);
      setAssignment({ key: res.key, nodeId: res.nodeId, hash: res.hash });
      await loadUsers();
      setModal(null);
      setTimeout(() => setAssignment(null), 8000);
    } catch (e) {
      alert(e.message);
    }
  };

  const handleUpdateUser = async ({ key, value }) => {
    try {
      await kv.update(key, value);
      await loadUsers();
      setModal(null);
    } catch (e) {
      alert(e.message);
    }
  };

  const handleDeleteUser = async (user) => {
    if (!confirm(`Delete ${user.name}?`)) return;
    try {
      await kv.delete(user.key);
      await loadUsers();
    } catch (e) {
      alert(e.message);
    }
  };

  const handleAddNode = async (nodeId) => {
    setNodeAction(true);
    try {
      const res = await nodes.add(nodeId);
      setRedistribution({ type: 'add', migrated: res.migrated || [] });
      await loadUsers();
      await loadNodes();
      setTimeout(() => setRedistribution(null), 12000);
      return res;
    } catch (e) {
      alert(e.message);
      throw e;
    } finally {
      setNodeAction(false);
    }
  };

  const handleRemoveNode = async (nodeId) => {
    if (!confirm(`Remove node "${nodeId}"? Users on this node will be moved to other nodes (redistribution).`)) return;
    setNodeAction(true);
    try {
      const res = await nodes.remove(nodeId);
      setRedistribution({ type: 'remove', removed: res.removed, remapped: res.remapped || [] });
      await loadUsers();
      await loadNodes();
      setTimeout(() => setRedistribution(null), 12000);
    } catch (e) {
      alert(e.message);
    } finally {
      setNodeAction(false);
    }
  };

  const userList = users;

  return (
    <div className="app">
      <header>
        <h1>Users on the hash ring</h1>
        <p className="subtitle">
          Users are stored as key-value pairs and assigned to a node by consistent hashing. Add/remove nodes to see redistribution.
        </p>
      </header>

      {assignment && (
        <div className="banner success">
          User stored on node <strong>{assignment.nodeId}</strong> (hash: {assignment.hash}). Same key always maps to the same node.
        </div>
      )}

      {redistribution && (
        <div className="banner info">
          {redistribution.type === 'remove' ? (
            <>
              Node <strong>{redistribution.removed}</strong> removed. {redistribution.remapped?.length || 0} user(s) reshuffled:
              {redistribution.remapped?.length ? (
                <ul>
                  {redistribution.remapped.map((r, i) => (
                    <li key={i}><code>{r.key}</code> → {r.from} → {r.to}</li>
                  ))}
                </ul>
              ) : ' None were on that node.'}
            </>
          ) : (
            <>Node added. {redistribution.migrated?.length || 0} user(s) migrated to the new node (keys that now hash to it).</>
          )}
        </div>
      )}

      <section className="section">
        <div className="section-head">
          <h2>Users</h2>
          <button type="button" onClick={() => setModal('create')}>New user</button>
        </div>
        <UserList
          users={userList}
          onEdit={(u) => setModal({ type: 'edit', user: u })}
          onDelete={handleDeleteUser}
          loading={loading}
        />
      </section>

      {modal && (
        <div className="modal-overlay" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <UserForm
              user={modal === 'create' ? null : modal.user}
              onSave={modal === 'create' ? handleSaveUser : handleUpdateUser}
              onCancel={() => setModal(null)}
            />
          </div>
        </div>
      )}

      <section className="section">
        <h2>Hash ring nodes</h2>
        <NodeList nodeList={nodeList} onAdd={handleAddNode} onRemove={handleRemoveNode} disabled={nodeAction} />
      </section>
    </div>
  );
}

export default App;
