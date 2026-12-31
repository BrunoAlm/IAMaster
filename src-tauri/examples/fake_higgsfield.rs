//! Imita o cliente do Higgsfield nos testes. Não acessa a internet nem gasta créditos.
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
    match (at(0), at(1)) {
        ("generate", "cost") => println!("{}", if at(2) == "kling3_0" { r#"{"cost":7.5}"# } else { r#"{"cost":15}"# }),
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
