use crate::model::*;
use rusqlite::{params, Connection};
use serde::{de::DeserializeOwned, Serialize};
use std::path::Path;

// Owned exclusively by the core's dedicated thread. No SQLite calls on the WebView or I/O executor.
pub struct Store {
    db: Connection,
}
impl Store {
    pub fn open(path: &Path) -> Result<Self, String> {
        let db = Connection::open(path).map_err(|_| "Não foi possível abrir o histórico local.")?;
        let version: i64 = db
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(db_error)?;
        if version > 4 {
            return Err(
                "Banco de uma versão mais nova. Preserve-o e atualize o aplicativo.".into(),
            );
        }
        if (1..=3).contains(&version) {
            let backup = path.with_file_name(format!("iamaster-v{version}-{}.db.backup", id()));
            db.execute("VACUUM INTO ?1", [backup.to_string_lossy().as_ref()]).map_err(|_| "Não foi possível criar o backup antes da migração de mídias.")?;
        }
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
          BEGIN IMMEDIATE;
          CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, data TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS conversations(id TEXT PRIMARY KEY, data TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, data TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, data TEXT NOT NULL);
          CREATE INDEX IF NOT EXISTS messages_chat ON messages(conversation_id);
          CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, data TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS voice_sessions(id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, data TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS entries(id TEXT PRIMARY KEY, data TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS vectors(item TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
             model TEXT NOT NULL, part TEXT NOT NULL, digest TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY(item,model,part));
          CREATE TABLE IF NOT EXISTS revisions(id TEXT PRIMARY KEY, data TEXT NOT NULL);
          CREATE INDEX IF NOT EXISTS revision_item ON revisions(json_extract(data,'$.id'));
          PRAGMA user_version=4; COMMIT;").map_err(db_error)?;
        let store = Self { db };
        store.recover()?;
        Ok(store)
    }
    fn all<T: DeserializeOwned>(&self, table: &str) -> Result<Vec<T>, String> {
        let mut stmt = self
            .db
            .prepare(&format!("SELECT data FROM {table} ORDER BY rowid"))
            .map_err(db_error)?;
        let rows = stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(db_error)?;
        rows.map(|r| {
            serde_json::from_str(&r.map_err(db_error)?)
                .map_err(|_| "Histórico inválido; preserve o banco para recuperação.".into())
        })
        .collect()
    }
    pub fn state(&self) -> Result<State, String> {
        Ok(State {
            entries: self.all("entries")?, revisions: vec![],
            accounts: self.all("accounts")?,
            conversations: self.all("conversations")?,
            messages: self.all("messages")?,
            runs: self.all("runs")?,
            login: None,
            media: self.all("media")?, engines: vec![], jobs: vec![], preview_speech: None,
            voice_sessions: self.all("voice_sessions")?, diagnostics: None,
        })
    }
    pub fn revisions(&self) -> Result<Vec<Entry>,String> { self.all("revisions") }
    pub fn tool_audit(&self,event:&Entry) -> Result<(),String> {
        self.save("revisions",&id(),None,event)
    }
    pub fn project_history(&self, project:&str) -> Result<Vec<Entry>,String> {
        let mut stmt=self.db.prepare("SELECT data FROM revisions WHERE json_extract(data,'$.project')=?1 ORDER BY rowid").map_err(db_error)?;
        let rows=stmt.query_map([project],|r|r.get::<_,String>(0)).map_err(db_error)?;
        rows.map(|row|serde_json::from_str(&row.map_err(db_error)?).map_err(|_|"Versão inválida no histórico.".into())).collect()
    }
    pub fn put_entry(&self, e:&Entry) -> Result<(),String> {
        self.db.execute("DELETE FROM vectors WHERE item=?1",[&e.id]).map_err(db_error)?;
        self.save("entries",&e.id,None,e)?;
        if e.kind!="task" { self.save("revisions",&id(),None,e)?; }
        Ok(())
    }
    pub fn forget(&self, key:&str) -> Result<(),String> {
        self.db.execute("DELETE FROM revisions WHERE json_extract(data,'$.id')=?1 OR json_extract(data,'$.project')=?1 OR (json_extract(data,'$.kind')='tool' AND json_extract(data,'$.origin')=?1)",[key]).map_err(db_error)?;
        self.db.execute("DELETE FROM entries WHERE id=?1",[key]).map_err(db_error)?;
        Ok(())
    }
    pub fn vector(&self,item:&str,model:&str,part:&str)->Option<(String,Vec<f64>)>{
        self.db.query_row("SELECT digest,data FROM vectors WHERE item=? AND model=? AND part=?",params![item,model,part],|r|{
            let bytes:Vec<u8>=r.get(1)?;
            Ok((r.get(0)?,bytes.chunks_exact(8).map(|v|f64::from_le_bytes(v.try_into().unwrap())).collect()))
        }).ok()
    }
    pub fn save_vector(&self,item:&str,revision:u64,model:&str,part:&str,digest:&str,v:&[f64])->Result<(),String>{
        let bytes:Vec<u8>=v.iter().flat_map(|x|x.to_le_bytes()).collect();
        self.db.execute("INSERT OR REPLACE INTO vectors(item,model,part,digest,data) SELECT id,?3,?4,?5,?6 FROM entries WHERE id=?1 AND json_extract(data,'$.revision')=?2",
            params![item,i64::try_from(revision).map_err(|_|"Revisão inválida.")?,model,part,digest,bytes]).map_err(db_error)?;
        Ok(())
    }
    pub fn account(&self, id: &str) -> Result<Account, String> {
        self.state()?
            .accounts
            .into_iter()
            .find(|a| a.id == id)
            .ok_or("Conta não encontrada.".into())
    }
    pub fn conversation(&self, id: &str) -> Result<Conversation, String> {
        self.state()?
            .conversations
            .into_iter()
            .find(|c| c.id == id)
            .ok_or("Conversa não encontrada.".into())
    }
    fn save<T: Serialize>(
        &self,
        table: &str,
        id: &str,
        parent: Option<&str>,
        value: &T,
    ) -> Result<(), String> {
        let data =
            serde_json::to_string(value).map_err(|_| "Não foi possível serializar o histórico.")?;
        if let Some(parent) = parent {
            self.db.execute(&format!("INSERT INTO {table} VALUES (?1,?2,?3) ON CONFLICT(id) DO UPDATE SET data=excluded.data"), params![id,parent,data]).map_err(db_error)?;
        } else {
            self.db.execute(&format!("INSERT INTO {table} VALUES (?1,?2) ON CONFLICT(id) DO UPDATE SET data=excluded.data"), params![id,data]).map_err(db_error)?;
        }
        Ok(())
    }
    pub fn save_account(&self, a: &Account) -> Result<(), String> {
        self.save("accounts", &a.id, None, a)
    }
    pub fn save_chat(&self, c: &Conversation) -> Result<(), String> {
        self.save("conversations", &c.id, None, c)
    }
    pub fn save_message(&self, m: &Message) -> Result<(), String> {
        self.save("messages", &m.id, Some(&m.conversation_id), m)
    }
    pub fn save_run(&self, r: &Run) -> Result<(), String> {
        self.save("runs", &r.id, Some(&r.conversation_id), r)
    }
    pub fn media(&self, id: &str) -> Result<MediaAsset, String> {
        self.state()?.media.into_iter().find(|a| a.id == id).ok_or("Mídia não encontrada.".into())
    }
    pub fn save_media(&self, asset: &MediaAsset) -> Result<(), String> { self.save("media", &asset.id, None, asset) }
    pub fn delete_media(&self, id: &str) -> Result<(), String> {
        self.db.execute("DELETE FROM media WHERE id=?1", [id]).map_err(db_error)?; Ok(())
    }
    pub fn save_voice(&self, v: &VoiceSession) -> Result<(), String> {
        self.save("voice_sessions", &v.id, Some(&v.conversation_id), v)
    }
    pub fn delete_chat(&self, id: &str) -> Result<(), String> {
        self.db
            .execute("DELETE FROM conversations WHERE id=?1", [id])
            .map_err(db_error)?;
        Ok(())
    }
    /// Remove conversas criadas e nunca usadas. Mesma regra de `src/shared/blank.ts`.
    pub fn drop_blank_chats(&self) -> Result<(), String> {
        self.transaction(|| {
            let state = self.state()?;
            for c in state.conversations.iter().filter(|c| {
                c.title == "Nova conversa"
                    && c.draft.trim().is_empty()
                    && c.draft_media.is_empty()
                    && c.flow.is_none()
                    && c.workspace.pins.is_empty()
                    && c.workspace.task.is_empty()
                    && !state.messages.iter().any(|m| m.conversation_id == c.id)
                    && !state.runs.iter().any(|r| r.conversation_id == c.id)
                    && !state.voice_sessions.iter().any(|v| v.conversation_id == c.id)
                    && !state.entries.iter().any(|e| e.origin == c.id)
            }) {
                self.delete_chat(&c.id)?;
            }
            Ok(())
        })
    }
    pub fn transaction<T>(&self, f: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
        self.db.execute_batch("BEGIN IMMEDIATE").map_err(db_error)?;
        match f() {
            Ok(value) => {
                self.db.execute_batch("COMMIT").map_err(db_error)?;
                Ok(value)
            }
            Err(error) => {
                let _ = self.db.execute_batch("ROLLBACK");
                Err(error)
            }
        }
    }
    fn recover(&self) -> Result<(), String> {
        self.transaction(|| {
            let state = self.state()?;
            for mut a in state.accounts {
                a.connected = false;
                self.save_account(&a)?;
            }
            for mut r in state.runs.into_iter().filter(Run::active) {
                r.status = "interrupted".into();
                r.error =
                    Some("Execução interrompida ao fechar. Não reenviada automaticamente.".into());
                self.save_run(&r)?;
                if r.local_image || r.local_helper || r.step { continue; }
                let mut c = self.conversation(&r.conversation_id)?;
                if let Some(b) = &mut c.binding {
                    b.session_id.clear();
                } else if let Some(a) = r.account_id {
                    c.binding = Some(Binding {
                        account_id: a,
                        provider: c.provider.clone(),
                        model: r.model,
                        session_id: String::new(),
                    });
                }
                self.save_chat(&c)?;
            }
            // As etapas nunca são reenviadas sozinhas.
            for mut c in self.state()?.conversations {
                let Some(f) = c.flow.as_mut().filter(|f| f.status == "running") else { continue };
                f.status = "interrupted".into();
                f.notice = Some("O aplicativo fechou durante as etapas. Nada foi reenviado.".into());
                self.save_chat(&c)?;
            }
            // A voice session never resumes listening or automatic sending after a restart.
            for mut v in state.voice_sessions.into_iter().filter(|v| v.status != "ended") {
                v.status = "ended".into();
                v.end_reason = Some("app-closed".into());
                v.ended_at = Some(now());
                for t in v.turns.iter_mut().filter(|t| ["transcribing", "held"].contains(&t.status.as_str())) {
                    t.status = "interrupted".into();
                    t.error = Some("Aplicativo fechado antes do envio. Nada foi enviado.".into());
                }
                for c in v.turns.iter_mut().flat_map(|t| t.chunks.iter_mut()).filter(|c| ["queued", "ready"].contains(&c.status.as_str())) {
                    c.status = "skipped".into();
                }
                self.save_voice(&v)?;
            }
            Ok(())
        })
    }
}
fn db_error(_: rusqlite::Error) -> String {
    "Falha ao gravar ou ler o histórico local. Nenhuma mensagem será reenviada automaticamente."
        .into()
}
