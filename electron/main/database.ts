import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database } from 'sql.js';
import { app } from 'electron';
import { DEFAULT_SETTINGS } from '../../src/shared/constants';
import type {
  AppSettings,
  ChatMessage,
  Conversation,
  ErrorLogEntry,
  MemoryCategory,
  MemoryItem,
  UsageStats,
} from '../../src/shared/types';

function resolveWasmPath(): string {
  const candidates = [
    path.join(process.resourcesPath || '', 'app.asar.unpacked', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    path.join(app.getAppPath(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    path.join(__dirname, '..', '..', '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return candidates[0];
}

export class CompanionDatabase {
  private db!: Database;
  private dbPath: string;
  private saveTimer: NodeJS.Timeout | null = null;
  private initialized = false;

  constructor(userDataDir: string) {
    this.dbPath = path.join(userDataDir, 'companion.sqlite');
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    const SQL = await initSqlJs({
      locateFile: () => resolveWasmPath(),
    });

    if (fs.existsSync(this.dbPath)) {
      const fileBuffer = fs.readFileSync(this.dbPath);
      this.db = new SQL.Database(fileBuffer);
    } else {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
      this.db = new SQL.Database();
    }

    this.migrate();
    this.ensureDefaultConversation();
    this.persistNow();
    this.initialized = true;
  }

  private migrate(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        has_image INTEGER NOT NULL DEFAULT 0,
        provider TEXT,
        model TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);

      CREATE TABLE IF NOT EXISTS memories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        importance INTEGER NOT NULL DEFAULT 3,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_memories_cat ON memories(category, importance DESC);

      CREATE TABLE IF NOT EXISTS usage_stats (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        total_requests INTEGER NOT NULL DEFAULT 0,
        total_errors INTEGER NOT NULL DEFAULT 0,
        total_input_tokens INTEGER NOT NULL DEFAULT 0,
        total_output_tokens INTEGER NOT NULL DEFAULT 0,
        last_request_at INTEGER,
        last_model TEXT
      );

      CREATE TABLE IF NOT EXISTS error_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        level TEXT NOT NULL,
        source TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);

    this.db.run(
      `INSERT OR IGNORE INTO usage_stats (id, total_requests, total_errors, total_input_tokens, total_output_tokens) VALUES (1, 0, 0, 0, 0);`,
    );
    this.db.run('PRAGMA foreign_keys = ON;');
  }

  private ensureDefaultConversation(): void {
    const res = this.db.exec('SELECT COUNT(*) as c FROM conversations');
    const count = (res[0]?.values[0]?.[0] as number) ?? 0;
    if (count === 0) {
      const now = Date.now();
      this.db.run(
        'INSERT INTO conversations (title, created_at, updated_at) VALUES (?, ?, ?)',
        ['Main Chat', now, now],
      );
    }
  }

  private schedulePersist(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.persistNow(), 250);
  }

  persistNow(): void {
    if (!this.db) return;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const data = this.db.export();
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, this.dbPath);
  }

  close(): void {
    if (!this.initialized) return;
    this.persistNow();
    this.db.close();
    this.initialized = false;
  }

  // ---- Settings ----
  getSettings(): AppSettings {
    const merged: AppSettings = { ...DEFAULT_SETTINGS };
    const stmt = this.db.prepare('SELECT key, value FROM settings');
    while (stmt.step()) {
      const row = stmt.getAsObject() as { key: string; value: string };
      if (row.key in merged) {
        try {
          (merged as unknown as Record<string, unknown>)[row.key] = JSON.parse(row.value);
        } catch {
          // keep default
        }
      }
    }
    stmt.free();
    return merged;
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const current = this.getSettings();
    const next = { ...current, ...patch };
    const stmt = this.db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    for (const [key, value] of Object.entries(patch)) {
      if (key in DEFAULT_SETTINGS) {
        stmt.run([key, JSON.stringify(value)]);
      }
    }
    stmt.free();
    this.schedulePersist();
    return next;
  }

  // ---- Conversations ----
  listConversations(): Conversation[] {
    const rows: Conversation[] = [];
    const stmt = this.db.prepare(
      'SELECT id, title, created_at, updated_at FROM conversations ORDER BY updated_at DESC',
    );
    while (stmt.step()) {
      const r = stmt.getAsObject() as Record<string, unknown>;
      rows.push({
        id: Number(r.id),
        title: String(r.title),
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at),
      });
    }
    stmt.free();
    return rows;
  }

  createConversation(title = 'New Chat'): Conversation {
    const now = Date.now();
    this.db.run(
      'INSERT INTO conversations (title, created_at, updated_at) VALUES (?, ?, ?)',
      [title.trim() || 'New Chat', now, now],
    );
    const id = this.getLastInsertId();
    this.schedulePersist();
    return { id, title: title.trim() || 'New Chat', createdAt: now, updatedAt: now };
  }

  renameConversationIfDefault(id: number, firstPrompt: string): void {
    const stmt = this.db.prepare('SELECT title FROM conversations WHERE id = ?');
    stmt.bind([id]);
    if (stmt.step()) {
      const title = String(stmt.getAsObject().title);
      if (title === 'New Chat' || title === 'Main Chat') {
        const clean = firstPrompt.replace(/\s+/g, ' ').trim().slice(0, 38);
        if (clean.length > 0) {
          this.db.run('UPDATE conversations SET title = ? WHERE id = ?', [clean, id]);
          this.schedulePersist();
        }
      }
    }
    stmt.free();
  }

  deleteConversation(id: number): void {
    this.db.run('DELETE FROM messages WHERE conversation_id = ?', [id]);
    this.db.run('DELETE FROM conversations WHERE id = ?', [id]);
    this.ensureDefaultConversation();
    this.schedulePersist();
  }

  clearConversation(id: number): void {
    this.db.run('DELETE FROM messages WHERE conversation_id = ?', [id]);
    this.db.run('UPDATE conversations SET updated_at = ? WHERE id = ?', [Date.now(), id]);
    this.schedulePersist();
  }

  // ---- Messages ----
  getMessages(conversationId: number, limit = 150): ChatMessage[] {
    const rows: ChatMessage[] = [];
    const stmt = this.db.prepare(
      `SELECT id, conversation_id, role, content, has_image, provider, model, created_at
       FROM messages WHERE conversation_id = ?
       ORDER BY created_at ASC, id ASC LIMIT ?`,
    );
    stmt.bind([conversationId, limit]);
    while (stmt.step()) {
      const r = stmt.getAsObject() as Record<string, unknown>;
      rows.push({
        id: Number(r.id),
        conversationId: Number(r.conversation_id),
        role: String(r.role) as ChatMessage['role'],
        content: String(r.content),
        hasImage: Number(r.has_image) === 1,
        provider: r.provider ? String(r.provider) : null,
        model: r.model ? String(r.model) : null,
        createdAt: Number(r.created_at),
      });
    }
    stmt.free();
    return rows;
  }

  addMessage(input: {
    conversationId: number;
    role: ChatMessage['role'];
    content: string;
    hasImage?: boolean;
    provider?: string | null;
    model?: string | null;
  }): ChatMessage {
    const now = Date.now();
    this.db.run(
      `INSERT INTO messages (conversation_id, role, content, has_image, provider, model, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        input.conversationId,
        input.role,
        input.content,
        input.hasImage ? 1 : 0,
        input.provider ?? null,
        input.model ?? null,
        now,
      ],
    );
    const id = this.getLastInsertId();
    this.db.run('UPDATE conversations SET updated_at = ? WHERE id = ?', [now, input.conversationId]);
    this.schedulePersist();
    return {
      id,
      conversationId: input.conversationId,
      role: input.role,
      content: input.content,
      hasImage: Boolean(input.hasImage),
      provider: input.provider ?? null,
      model: input.model ?? null,
      createdAt: now,
    };
  }

  // ---- Memories ----
  listMemories(query = '', category: MemoryCategory | 'all' = 'all'): MemoryItem[] {
    const q = query.trim().toLowerCase();
    const rows: MemoryItem[] = [];
    let sql =
      'SELECT id, category, title, content, importance, created_at, updated_at FROM memories WHERE 1=1';
    const params: (string | number)[] = [];
    if (category !== 'all') {
      sql += ' AND category = ?';
      params.push(category);
    }
    if (q) {
      sql += ' AND (LOWER(title) LIKE ? OR LOWER(content) LIKE ?)';
      params.push(`%${q}%`, `%${q}%`);
    }
    sql += ' ORDER BY importance DESC, updated_at DESC';
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    while (stmt.step()) {
      const r = stmt.getAsObject() as Record<string, unknown>;
      rows.push({
        id: Number(r.id),
        category: String(r.category) as MemoryCategory,
        title: String(r.title),
        content: String(r.content),
        importance: Number(r.importance),
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at),
      });
    }
    stmt.free();
    return rows;
  }

  getRelevantMemories(promptText: string, limit = 8): MemoryItem[] {
    const all = this.listMemories();
    if (all.length === 0) return [];
    const tokens = promptText
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3);

    const scored = all.map((m) => {
      const hay = `${m.title} ${m.content} ${m.category}`.toLowerCase();
      let score = m.importance * 1.5;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 3;
      }
      if (m.category === 'preference') score += 1;
      return { item: m, score };
    });

    scored.sort((a, b) => b.score - a.score || b.item.updatedAt - a.item.updatedAt);
    return scored.slice(0, limit).map((s) => s.item);
  }

  saveMemory(input: {
    id?: number;
    category: MemoryCategory;
    title: string;
    content: string;
    importance: number;
  }): MemoryItem {
    const now = Date.now();
    const importance = Math.max(1, Math.min(5, Math.round(input.importance || 3)));
    const title = input.title.trim();
    const content = input.content.trim();
    if (input.id) {
      this.db.run(
        `UPDATE memories SET category = ?, title = ?, content = ?, importance = ?, updated_at = ? WHERE id = ?`,
        [input.category, title, content, importance, now, input.id],
      );
      this.schedulePersist();
      const stmt = this.db.prepare(
        'SELECT id, category, title, content, importance, created_at, updated_at FROM memories WHERE id = ?',
      );
      stmt.bind([input.id]);
      stmt.step();
      const r = stmt.getAsObject() as Record<string, unknown>;
      stmt.free();
      return {
        id: Number(r.id),
        category: String(r.category) as MemoryCategory,
        title: String(r.title),
        content: String(r.content),
        importance: Number(r.importance),
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at),
      };
    }

    this.db.run(
      `INSERT INTO memories (category, title, content, importance, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [input.category, title, content, importance, now, now],
    );
    const id = this.getLastInsertId();
    this.schedulePersist();
    return { id, category: input.category, title, content, importance, createdAt: now, updatedAt: now };
  }

  deleteMemory(id: number): void {
    this.db.run('DELETE FROM memories WHERE id = ?', [id]);
    this.schedulePersist();
  }

  clearAllMemories(): void {
    this.db.run('DELETE FROM memories');
    this.schedulePersist();
  }

  // ---- Usage & Error Logs ----
  recordUsage(input: { inputTokens: number; outputTokens: number; model: string }): void {
    this.db.run(
      `UPDATE usage_stats SET
        total_requests = total_requests + 1,
        total_input_tokens = total_input_tokens + ?,
        total_output_tokens = total_output_tokens + ?,
        last_request_at = ?,
        last_model = ?
       WHERE id = 1`,
      [input.inputTokens, input.outputTokens, Date.now(), input.model],
    );
    this.schedulePersist();
  }

  recordError(source: string, message: string, level: ErrorLogEntry['level'] = 'error'): void {
    const safeMsg = sanitizeSecretStrings(message).slice(0, 600);
    this.db.run(
      'INSERT INTO error_logs (level, source, message, created_at) VALUES (?, ?, ?, ?)',
      [level, source, safeMsg, Date.now()],
    );
    if (level === 'error') {
      this.db.run('UPDATE usage_stats SET total_errors = total_errors + 1 WHERE id = 1');
    }
    // Keep last 120 logs
    this.db.run(
      'DELETE FROM error_logs WHERE id NOT IN (SELECT id FROM error_logs ORDER BY id DESC LIMIT 120)',
    );
    this.schedulePersist();
  }

  getUsageStats(): UsageStats {
    const stmt = this.db.prepare(
      'SELECT total_requests, total_errors, total_input_tokens, total_output_tokens, last_request_at, last_model FROM usage_stats WHERE id = 1',
    );
    stmt.step();
    const r = stmt.getAsObject() as Record<string, unknown>;
    stmt.free();
    return {
      totalRequests: Number(r.total_requests ?? 0),
      totalErrors: Number(r.total_errors ?? 0),
      totalInputTokens: Number(r.total_input_tokens ?? 0),
      totalOutputTokens: Number(r.total_output_tokens ?? 0),
      lastRequestAt: r.last_request_at ? Number(r.last_request_at) : null,
      lastModel: r.last_model ? String(r.last_model) : null,
    };
  }

  getErrorLogs(limit = 50): ErrorLogEntry[] {
    const rows: ErrorLogEntry[] = [];
    const stmt = this.db.prepare(
      'SELECT id, level, source, message, created_at FROM error_logs ORDER BY id DESC LIMIT ?',
    );
    stmt.bind([limit]);
    while (stmt.step()) {
      const r = stmt.getAsObject() as Record<string, unknown>;
      rows.push({
        id: Number(r.id),
        level: String(r.level) as ErrorLogEntry['level'],
        source: String(r.source),
        message: String(r.message),
        createdAt: Number(r.created_at),
      });
    }
    stmt.free();
    return rows;
  }

  clearErrorLogs(): void {
    this.db.run('DELETE FROM error_logs');
    this.schedulePersist();
  }

  private getLastInsertId(): number {
    const res = this.db.exec('SELECT last_insert_rowid() as id');
    return Number(res[0]?.values[0]?.[0] ?? 0);
  }
}

export function sanitizeSecretStrings(input: string): string {
  return input
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, 'AIza***REDACTED***')
    .replace(/sk-ant-[0-9A-Za-z\-_]{16,}/g, 'sk-ant-***REDACTED***')
    .replace(/sk-[0-9A-Za-z\-_]{16,}/g, 'sk-***REDACTED***')
    .replace(/Bearer\s+[0-9A-Za-z\-_.]{16,}/gi, 'Bearer ***REDACTED***');
}
