import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import type { Account, Conversation, Message, Run, State } from '../shared/contracts.js';

export class Store {
  readonly db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS conversations(id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS messages_chat ON messages(conversation_id);
      PRAGMA user_version=1;`);
    for (const run of this.all<Run>('runs')) {
      if (run.status === 'running' || run.status === 'queued') {
        run.status = 'interrupted';
        run.error = 'Execução interrompida ao fechar o aplicativo. Reenvie manualmente se desejar.';
        this.saveRun(run);
        const chat = this.conversation(run.conversationId);
        if (chat.binding) {
          this.saveConversation({ ...chat, binding: { ...chat.binding, sessionId: '' } });
        } else if (run.accountId) {
          // A crash may happen after dispatch but before a session event arrives.
          // Preserve the possible recipient so a later transfer still requires consent.
          this.saveConversation({
            ...chat,
            binding: {
              accountId: run.accountId,
              provider: chat.provider,
              model: run.model,
              sessionId: '',
            },
          });
        }
      }
    }
  }
  all<T>(table: 'accounts' | 'conversations' | 'messages' | 'runs'): T[] {
    return (
      this.db.prepare(`SELECT data FROM ${table} ORDER BY rowid`).all() as { data: string }[]
    ).map((row) => JSON.parse(row.data) as T);
  }
  state(): State {
    return {
      accounts: this.all('accounts'),
      conversations: this.all('conversations'),
      messages: this.all('messages'),
      runs: this.all('runs'),
    };
  }
  account(id: string): Account {
    const a = this.all<Account>('accounts').find((a) => a.id === id);
    if (!a) throw new Error('Conta não encontrada.');
    return a;
  }
  conversation(id: string): Conversation {
    const c = this.all<Conversation>('conversations').find((c) => c.id === id);
    if (!c) throw new Error('Conversa não encontrada.');
    return c;
  }
  saveAccount(a: Account) {
    this.db
      .prepare('INSERT INTO accounts VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data')
      .run(a.id, JSON.stringify(a));
  }
  saveConversation(c: Conversation) {
    this.db
      .prepare(
        'INSERT INTO conversations VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',
      )
      .run(c.id, JSON.stringify(c));
  }
  saveMessage(m: Message) {
    this.db
      .prepare(
        'INSERT INTO messages VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',
      )
      .run(m.id, m.conversationId, JSON.stringify(m));
  }
  saveRun(r: Run) {
    this.db
      .prepare('INSERT INTO runs VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data')
      .run(r.id, r.conversationId, JSON.stringify(r));
  }
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  createConversation(): Conversation {
    const c: Conversation = {
      id: randomUUID(),
      title: 'Nova conversa',
      draft: '',
      provider: 'codex',
      model: '',
      accountId: null,
      binding: null,
      updatedAt: Date.now(),
    };
    this.saveConversation(c);
    return c;
  }
  deleteConversation(id: string) {
    this.db.prepare('DELETE FROM conversations WHERE id=?').run(id);
  }
  close() {
    this.db.close();
  }
}
