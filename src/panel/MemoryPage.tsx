import React, { useEffect, useState } from 'react';
import { Brain, Edit3, Plus, Search, Trash2, X } from 'lucide-react';
import type { MemoryCategory, MemoryItem } from '../shared/types';

const CATEGORIES: Array<{ id: MemoryCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'preference', label: 'Preferences' },
  { id: 'project', label: 'Projects' },
  { id: 'fact', label: 'Saved Facts' },
  { id: 'context', label: 'Context' },
];

export const MemoryPage: React.FC = () => {
  const [items, setItems] = useState<MemoryItem[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<MemoryCategory | 'all'>('all');
  const [editing, setEditing] = useState<{
    id?: number;
    category: MemoryCategory;
    title: string;
    content: string;
    importance: number;
  } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const load = async (q = query, cat = category) => {
    const list = await window.companionAPI.listMemories(q, cat);
    setItems(list);
  };

  useEffect(() => {
    void load();
  }, [category]);

  const handleSearch = (val: string) => {
    setQuery(val);
    void load(val, category);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.title.trim() || !editing.content.trim()) return;
    await window.companionAPI.saveMemory(editing);
    setEditing(null);
    await load();
  };

  const handleDelete = async (id: number) => {
    await window.companionAPI.deleteMemory(id);
    await load();
  };

  const handleClearAll = async () => {
    await window.companionAPI.clearAllMemories();
    setConfirmClear(false);
    await load();
  };

  return (
    <div className="page-scroll">
      <div className="page-header">
        <div>
          <h1 className="page-title">My Memory</h1>
          <p className="page-desc">
            Persistent SQLite memory injected into chat when relevant. Sensitive screenshots are
            never auto-saved here.
          </p>
        </div>
        <div className="row">
          <button
            className="btn btn-primary btn-sm"
            onClick={() =>
              setEditing({ category: 'preference', title: '', content: '', importance: 3 })
            }
          >
            <Plus size={13} /> Add Memory
          </button>
          {items.length > 0 && !confirmClear && (
            <button className="btn btn-danger btn-sm" onClick={() => setConfirmClear(true)}>
              <Trash2 size={13} /> Clear All
            </button>
          )}
          {confirmClear && (
            <div className="row">
              <button className="btn btn-danger btn-sm" onClick={() => void handleClearAll()}>
                Confirm Delete All
              </button>
              <button className="btn btn-secondary btn-sm" onClick={() => setConfirmClear(false)}>
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="row" style={{ gap: 10 }}>
        <div style={{ position: 'relative', flex: 1 }}>
          <Search
            size={14}
            style={{
              position: 'absolute',
              left: 11,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-dim)',
            }}
          />
          <input
            className="input"
            style={{ paddingLeft: 32 }}
            placeholder="Search memories…"
            value={query}
            onChange={(e) => handleSearch(e.target.value)}
          />
        </div>
        <div className="row-wrap">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              className="chip"
              style={
                category === c.id
                  ? { background: '#fff', color: '#0b0b0d', borderColor: '#fff', fontWeight: 600 }
                  : undefined
              }
              onClick={() => setCategory(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {editing && (
        <form className="card" onSubmit={(e) => void handleSave(e)}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="card-title">{editing.id ? 'Edit Memory' : 'New Memory'}</div>
            <button type="button" className="win-btn" onClick={() => setEditing(null)}>
              <X size={14} />
            </button>
          </div>
          <div className="grid-2">
            <div className="field">
              <label className="field-label">Title</label>
              <input
                className="input"
                placeholder="e.g., Current Project"
                value={editing.title}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                required
              />
            </div>
            <div className="grid-2">
              <div className="field">
                <label className="field-label">Category</label>
                <select
                  className="select"
                  value={editing.category}
                  onChange={(e) =>
                    setEditing({ ...editing, category: e.target.value as MemoryCategory })
                  }
                >
                  <option value="preference">Preference</option>
                  <option value="project">Project</option>
                  <option value="fact">Saved Fact</option>
                  <option value="context">Context</option>
                </select>
              </div>
              <div className="field">
                <label className="field-label">Importance (1–5)</label>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={5}
                  value={editing.importance}
                  onChange={(e) =>
                    setEditing({ ...editing, importance: Number(e.target.value) || 3 })
                  }
                />
              </div>
            </div>
          </div>
          <div className="field">
            <label className="field-label">Details</label>
            <textarea
              className="textarea"
              placeholder="e.g., Working on AI Desktop Companion in Electron + React + Three.js."
              value={editing.content}
              onChange={(e) => setEditing({ ...editing, content: e.target.value })}
              required
            />
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm">
              Save Memory
            </button>
          </div>
        </form>
      )}

      {items.length === 0 ? (
        <div className="card" style={{ alignItems: 'center', padding: '36px 20px', textAlign: 'center' }}>
          <Brain size={26} style={{ color: 'var(--text-dim)' }} />
          <div style={{ fontSize: 14, fontWeight: 500 }}>No saved memories yet</div>
          <div className="metric-sub" style={{ maxWidth: 360 }}>
            Add your coding stack, favorite tools, active projects, or preferences so your Axolotl
            remembers them across chats.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {items.map((item) => (
            <div key={item.id} className="card" style={{ gap: 8 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="row" style={{ gap: 8 }}>
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>{item.title}</span>
                  <span className="chip" style={{ padding: '2px 8px', fontSize: 10.5 }}>
                    {item.category}
                  </span>
                  <span className="metric-sub" style={{ fontSize: 10.5 }}>
                    Priority {item.importance}/5
                  </span>
                </div>
                <div className="row">
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      setEditing({
                        id: item.id,
                        category: item.category,
                        title: item.title,
                        content: item.content,
                        importance: item.importance,
                      })
                    }
                  >
                    <Edit3 size={12} /> Edit
                  </button>
                  <button
                    className="btn btn-danger btn-sm"
                    onClick={() => void handleDelete(item.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.5, userSelect: 'text' }}>
                {item.content}
              </div>
              <div className="metric-sub" style={{ fontSize: 10.5 }}>
                Updated {new Date(item.updatedAt).toLocaleString()}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
