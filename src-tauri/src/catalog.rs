use serde::Serialize;
use std::time::Duration;

#[derive(Serialize)]
pub struct Entry {
    id: String,
    thinking: bool,
    rank: usize,
}

fn valid_family(name: &str) -> bool {
    name.len() <= 64
        && name.starts_with(|c: char| c.is_ascii_alphanumeric())
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".-_".contains(&b))
}

fn size_tag(tag: &str) -> bool {
    let Some(n) = tag.strip_suffix('b') else {
        return false;
    };
    let n = n.strip_prefix('e').unwrap_or(n);
    n.len() <= 7
        && n.bytes().all(|b| b.is_ascii_digit() || b == b'.')
        && n.parse::<f32>().is_ok_and(|x| x > 0. && x <= 2000.)
}

// Only extract library identifiers and capability labels. Never render remote markup.
fn entries(page: &str) -> Vec<Entry> {
    let mut list = Vec::new();
    for (rank, card) in page.split("href=\"/library/").skip(1).enumerate() {
        let Some((name, body)) = card.split_once('"') else {
            continue;
        };
        let Some((body, _)) = body.split_once("</a>") else {
            continue;
        };
        if !valid_family(name)
            || body.contains(">embedding</span>")
            || body.contains(">decision</span>")
        {
            continue;
        }
        for tag in body
            .split("</span>")
            .filter_map(|s| s.rsplit('>').next())
            .filter(|s| size_tag(s))
        {
            list.push(Entry {
                id: format!("{name}:{tag}"),
                thinking: body.contains(">thinking</span>"),
                rank,
            });
        }
    }
    list
}

async fn fetch(url: &str) -> Result<String, String> {
    let mut response = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .https_only(true)
        .build()
        .map_err(|e| e.to_string())?
        .get(url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| "Ollama indisponível.")?;
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "Resposta incompleta.")? {
        if data.len() + chunk.len() > 5_000_000 {
            return Err("Resposta grande demais.".into());
        }
        data.extend_from_slice(&chunk);
    }
    String::from_utf8(data).map_err(|_| "Resposta inválida.".into())
}

#[tauri::command]
pub async fn ollama_catalog(recent: bool) -> Result<Vec<Entry>, String> {
    let list = entries(
        &fetch(if recent {
            "https://ollama.com/library?sort=newest"
        } else {
            "https://ollama.com/library"
        })
        .await?,
    );
    if list.is_empty() {
        return Err("Catálogo indisponível.".into());
    }
    Ok(list)
}

#[tauri::command]
pub async fn ollama_size(model: String) -> Result<u64, String> {
    let (family, tag) = model.split_once(':').ok_or("Modelo inválido.")?;
    if !valid_family(family) || !size_tag(tag) {
        return Err("Modelo inválido.".into());
    }
    let body = fetch(&format!(
        "https://registry.ollama.ai/v2/library/{family}/manifests/{tag}"
    ))
    .await?;
    let data: serde_json::Value = serde_json::from_str(&body).map_err(|_| "Manifesto inválido.")?;
    let layers = data["layers"].as_array().ok_or("Modelo indisponível.")?;
    if !layers.iter().any(|l| {
        l["mediaType"] == "application/vnd.ollama.image.model"
            && l["size"].as_u64().unwrap_or(0) > 0
    }) {
        return Err("Este modelo não tem pesos locais.".into());
    }
    let bytes = layers
        .iter()
        .try_fold(0u64, |sum, l| sum.checked_add(l["size"].as_u64()?))
        .ok_or("Tamanho inválido.")?;
    Ok(bytes.div_ceil(1_000_000))
}

#[test]
fn only_local_size_tags() {
    let list = entries(
        r#"<a href="/library/qwen3"><span>thinking</span><span>1.7b</span><span>cloud</span></a><a href="/library/x"><span>embedding</span><span>8b</span></a>"#,
    );
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].id, "qwen3:1.7b");
    assert!(list[0].thinking);
    assert!(!valid_family("../x") && !valid_family("a/b") && !size_tag("7b:cloud"));
}

#[tokio::test]
#[ignore = "consults the live Ollama library and registry"]
async fn live_catalog() {
    for recent in [false, true] {
        let models = ollama_catalog(recent).await.unwrap();
        println!("recent={recent} variants={}", models.len());
        assert!(!models.is_empty());
    }
    assert!(ollama_size("qwen3:8b".into()).await.unwrap() > 1000);
}
