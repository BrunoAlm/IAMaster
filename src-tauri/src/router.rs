use crate::model::*;
use std::collections::HashMap;

#[derive(Default)]
pub struct Scheduler {
    active: HashMap<String, Vec<String>>,
}
impl Scheduler {
    fn keys(a: &Account) -> Vec<String> {
        let mut keys = vec![format!("account:{}", a.id)];
        if let Some(group) = &a.group {
            keys.push(format!("group:{}:{group}", a.provider.name()));
        }
        keys
    }
    pub fn busy(&self, a: &Account) -> bool {
        Self::keys(a)
            .iter()
            .any(|k| self.active.values().any(|v| v.contains(k)))
    }
    pub fn reserve(
        &mut self,
        run: &str,
        c: &Conversation,
        accounts: &[Account],
    ) -> Result<Option<Account>, String> {
        self.reserve_for(run, c, accounts, false)
    }
    pub fn reserve_for(&mut self, run: &str, c: &Conversation, accounts: &[Account], images: bool) -> Result<Option<Account>, String> {
        let at = now();
        let mut eligible: Vec<_> = accounts
            .iter()
            .filter(|a| {
                a.provider == c.provider
                    && a.connected
                    && (!a.paused || c.account_id.as_ref() == Some(&a.id))
                    && c.account_id.as_ref().is_none_or(|id| id == &a.id)
                    && a.models.iter().any(|m| m.id == c.model && (!images || m.input_modalities.iter().any(|s| s == "image")))
                    && !a.quotas.iter().any(|q| q.exhausted(at))
                    && !accounts.iter().any(|peer| {
                        peer.provider == a.provider
                            && a.group.is_some()
                            && peer.group == a.group
                            && peer.quotas.iter().any(|q| q.exhausted(at))
                    })
            })
            .collect();
        if eligible.is_empty() {
            return Err("Nenhuma conta elegível para este modelo. Verifique conexão e quotas; a mensagem foi preservada.".into());
        }
        eligible.sort_by_key(|a| {
            (
                c.binding.as_ref().is_none_or(|b| b.account_id != a.id),
                -a.priority,
                a.id.clone(),
            )
        });
        let account = eligible.into_iter().find(|a| !self.busy(a)).cloned();
        if let Some(a) = &account {
            self.active.insert(run.into(), Self::keys(a));
        }
        Ok(account)
    }
    /// Uma geração local por vez. A conexão é verificada na própria execução.
    pub fn reserve_local(&mut self, run: &str, a: &Account) -> bool {
        if self.busy(a) { return false; }
        self.active.insert(run.into(), Self::keys(a));
        true
    }
    pub fn release(&mut self, run: &str) {
        self.active.remove(run);
    }
}
