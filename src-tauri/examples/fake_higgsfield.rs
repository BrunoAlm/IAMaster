//! Imita o cliente do Higgsfield nos testes. Não acessa a internet nem gasta créditos.
//! `spaces.json` ao lado do executável define os espaços da conta; com o texto `login`, a conta está fora.
//! O texto da cena escolhe o comportamento. `FAKE_HIGGSFIELD_LOG` registra cada chamada.
use std::io::{Read, Write};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Some(path) = std::env::var_os("FAKE_HIGGSFIELD_LOG") {
        let mut log = std::fs::OpenOptions::new().create(true).append(true).open(path).unwrap();
        writeln!(log, "{}", args.join("|")).unwrap();
    }
    // Como o cliente real, trava se a entrada ficar aberta.
    std::io::stdin().read_to_string(&mut String::new()).unwrap();
    let at = |i: usize| args.get(i).map(String::as_str).unwrap_or_default();
    let prompt = args.iter().position(|a| a == "--prompt").map(|i| at(i + 1)).unwrap_or_default();
    let fail = |text: &str| -> ! { eprintln!("{text}"); std::process::exit(3) };
    let video = std::env::var("FAKE_HIGGSFIELD_URL").unwrap_or("http://127.0.0.1:9/v.mp4".into());
    let space = std::env::var("HIGGSFIELD_WORKSPACE_ID").ok();
    if let Some(path) = std::env::var_os("FAKE_HIGGSFIELD_SPACES_LOG") {
        let mut log = std::fs::OpenOptions::new().create(true).append(true).open(path).unwrap();
        writeln!(log, "{} {} {}", at(0), at(1), space.as_deref().unwrap_or("-")).unwrap();
    }
    let spaces = std::env::current_exe().ok().and_then(|p| std::fs::read_to_string(p.with_file_name("spaces.json")).ok())
        .unwrap_or(r#"[{"id":"ws-1","name":"Pessoal","plan_type":"starter","credits":280,"is_selected":false}]"#.into());
    // Na ordem do cliente real: primeiro o espaço, depois o login.
    if at(0) == "generate" {
        match &space {
            None => fail("Error: No workspace selected.\nHint: Run: hf workspace set <workspace_id>"),
            Some(_) if spaces == "login" => fail("Error: Not authenticated.\nHint: Run: hf auth login"),
            Some(id) if !spaces.contains(&format!("\"{id}\"")) => fail("Higgsfield API error (HTTP 403)"),
            _ => {}
        }
    }
    match (at(0), at(1)) {
        ("workspace", "list") if spaces == "login" => fail("Error: higgsfield: request failed (no response received)\nHint: Run: hf auth login"),
        ("workspace", "list") => println!("{spaces}"),
        ("generate", "cost") => println!("{}", if at(2) == "kling3_0" { r#"{"credits":7.5}"# } else { r#"{"credits":15}"# }),
        ("generate", "create") => match prompt {
            "sessao" => fail("Error: Session expired"),
            "credito" => fail("Higgsfield API error (HTTP 402)"),
            "queda" => fail("request failed (no response received)"),
            "quebrada" => println!("<html>"),
            "lenta" => std::thread::sleep(std::time::Duration::from_secs(5)),
            _ => println!(r#"["job-1"]"#),
        },
        ("generate", "list") => println!(r#"[{{"id":"job-outro","status":"completed","params":{{"prompt":"outra cena"}}}},{{"id":"job-achado","status":"completed","params":{{"prompt":"queda"}}}}]"#),
        ("generate", "wait") => std::thread::sleep(std::time::Duration::from_millis(std::env::var("FAKE_HIGGSFIELD_WAIT").ok().and_then(|v| v.parse().ok()).unwrap_or(0))),
        ("generate", "get") => {
            let status = match at(2) { "job-falhou" => "failed", "job-andando" => "processing", _ => "completed" };
            println!(r#"{{"id":"{}","status":"{status}","result_url":"{video}","params":{{}}}}"#, at(2));
        }
        ("auth", "login") => {}
        _ => fail("Error: unknown command"),
    }
}
