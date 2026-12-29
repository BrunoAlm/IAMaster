use iamaster_core::{
    model::{id, Provider},
    providers::Client,
};
use serde_json::json;

#[tokio::main]
async fn main() {
    let root = std::env::current_dir()
        .expect("diretório atual")
        .join("../.utmp")
        .join(format!("rust-probe-{}", id()));
    std::fs::create_dir_all(&root).expect("diretório do probe");
    let mut reports = Vec::new();
    let mut failed = false;
    for provider in [Provider::Codex, Provider::Claude] {
        let first = Client::new(provider.clone(), root.join(provider.name()).join("a"));
        let second = Client::new(provider.clone(), root.join(provider.name()).join("b"));
        let (a, b) = tokio::join!(first.refresh(None), second.refresh(None));
        let fresh = matches!((&a, &b), (Ok(a), Ok(b)) if !a.connected && !b.connected);
        // Do not log out anything if an unexpected credential inheritance was detected.
        let logout = if fresh {
            first.logout().await.is_ok()
        } else {
            false
        };
        let unchanged = if fresh {
            second.refresh(None).await.is_ok_and(|s| !s.connected)
        } else {
            false
        };
        first.cancel_login().await;
        second.cancel_login().await;
        let ok = fresh && logout && unchanged;
        failed |= !ok;
        reports.push(json!({"provider":provider,"freshProfilesUnauthenticated":fresh,"logoutFirstConfirmed":logout,"secondRemainsUnauthenticated":unchanged,"ok":ok,
            "firstError":a.err(),"secondError":b.err()}));
    }
    let report = json!({"scope":"Perfis vazios; não comprova isolamento de duas contas autenticadas. Nenhum prompt enviado.","reports":reports});
    std::fs::write(
        root.join("report.json"),
        serde_json::to_vec_pretty(&report).unwrap(),
    )
    .expect("relatório");
    println!("{}", serde_json::to_string_pretty(&report).unwrap());
    if failed {
        std::process::exit(1);
    }
}
