//! Geração de imagens no ComfyUI aberto neste computador, pela API HTTP local.
use super::*;
use serde_json::json;
use std::time::Duration;
use tokio::time::sleep;

/// ComfyUI portátil/manual e aplicativo desktop, nesta ordem.
const PORTS: [u16; 2] = [8188, 8000];
const OFFLINE: &str = "ComfyUI não encontrado. Abra o ComfyUI neste PC e tente novamente.";
const LOST: &str = "O ComfyUI foi fechado ou reiniciado durante a geração.";
const LIMIT: Duration = Duration::from_secs(30 * 60);
/// Abaixo disso, um modelo do Ollama carregado disputa a memória da placa com a geração.
const SHARED_VRAM: u64 = 8 * 1024 * 1024 * 1024;

#[derive(Clone, Copy, Debug, PartialEq)]
enum Family {
    Sd15,
    Sdxl,
}

fn client(seconds: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(seconds))
        .build()
        .map_err(|_| OFFLINE.into())
}
async fn get(url: &str, query: &[(&str, &str)]) -> Result<Value, String> {
    let bytes = client(10)?
        .get(url)
        .query(query)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| OFFLINE)?
        .bytes()
        .await
        .map_err(|_| OFFLINE)?;
    serde_json::from_slice(&bytes).map_err(|_| "Resposta inválida do ComfyUI.".into())
}
async fn post(url: &str, body: Value) -> Result<(bool, Value), String> {
    let response = client(30)?
        .post(url)
        .header("Content-Type", "application/json")
        .body(body.to_string())
        .send()
        .await
        .map_err(|_| OFFLINE)?;
    let ok = response.status().is_success();
    let bytes = response.bytes().await.map_err(|_| OFFLINE)?;
    Ok((ok, serde_json::from_slice(&bytes).unwrap_or(Value::Null)))
}

/// A porta 8000 é comum em outros programas; a resposta precisa ser a do ComfyUI.
async fn find(port: Option<u16>) -> Result<(String, Value), String> {
    for port in port.map_or(PORTS.to_vec(), |p| vec![p]) {
        let base = format!("http://127.0.0.1:{port}");
        if let Ok(stats) = get(&format!("{base}/system_stats"), &[]).await {
            if stats["devices"].is_array() && stats["system"].is_object() {
                return Ok((base, stats));
            }
        }
    }
    Err(OFFLINE.into())
}
async fn checkpoints(base: &str) -> Result<Vec<String>, String> {
    let list = get(&format!("{base}/models/checkpoints"), &[])
        .await
        .map_err(|_| "O ComfyUI não listou os modelos. Atualize o ComfyUI e tente novamente.")?;
    Ok(list.as_array().into_iter().flatten().filter_map(string).collect())
}
fn device(stats: &Value) -> String {
    let device = &stats["devices"][0];
    let name = device["name"].as_str().unwrap_or("Dispositivo não identificado");
    // Ex.: "cuda:0 NVIDIA GeForce GTX 1650 : cudaMallocAsync"
    let name = name.split(" : ").next().unwrap_or(name);
    let name = name.strip_prefix("cuda:0 ").unwrap_or(name);
    match device["vram_total"].as_f64() {
        Some(bytes) => format!("{name} · {:.0} GB", bytes / 1024f64.powi(3)),
        None => name.into(),
    }
}

pub async fn refresh(port: Option<u16>) -> Result<Snapshot, String> {
    let (base, stats) = find(port).await?;
    let models = checkpoints(&base)
        .await?
        .into_iter()
        .map(|id| Model { name: id.clone(), id, source: "provider".into(), input_modalities: vec!["text".into()] })
        .collect();
    Ok(Snapshot {
        connected: true,
        identity: base.strip_prefix("http://").map(str::to_owned),
        plan: Some(device(&stats)),
        models,
        quotas: vec![],
    })
}

/// O metadado do arquivo é mais confiável, mas muitos modelos da comunidade não o trazem.
fn family(setting: &str, architecture: Option<&str>, file: &str) -> Family {
    match setting {
        "sd15" => return Family::Sd15,
        "sdxl" => return Family::Sdxl,
        _ => {}
    }
    if let Some(a) = architecture {
        if a.starts_with("stable-diffusion-xl") { return Family::Sdxl; }
        if a.starts_with("stable-diffusion-v1") { return Family::Sd15; }
    }
    let file = file.to_lowercase();
    if ["xl", "pony", "illustrious", "noobai"].iter().any(|s| file.contains(s)) { Family::Sdxl } else { Family::Sd15 }
}
fn size(family: Family, format: &str) -> (u32, u32) {
    match (family, format) {
        (Family::Sd15, "portrait") => (512, 768),
        (Family::Sd15, "landscape") => (768, 512),
        (Family::Sd15, _) => (512, 512),
        (Family::Sdxl, "portrait") => (832, 1216),
        (Family::Sdxl, "landscape") => (1216, 832),
        (Family::Sdxl, _) => (1024, 1024),
    }
}

struct Plan {
    checkpoint: String,
    width: u32,
    height: u32,
    steps: u32,
    cfg: f64,
    seed: u64,
}
impl Plan {
    fn new(settings: &ImageSettings, checkpoint: String, family: Family) -> Self {
        let (width, height) = size(family, &settings.format);
        Self {
            checkpoint,
            width,
            height,
            steps: if settings.steps == 0 { 25 } else { settings.steps },
            cfg: if settings.cfg == 0.0 { 7.0 } else { settings.cfg },
            // 53 bits: o número exibido continua exato ao ser reutilizado na interface do ComfyUI.
            seed: (uuid::Uuid::new_v4().as_u128() >> 75) as u64,
        }
    }
    /// PreviewImage grava na pasta temporária do ComfyUI; o IAMaster guarda a cópia definitiva.
    fn workflow(&self, prompt: &str, negative: &str) -> Value {
        json!({
            "1": {"class_type":"CheckpointLoaderSimple","inputs":{"ckpt_name":self.checkpoint}},
            "2": {"class_type":"CLIPTextEncode","inputs":{"text":prompt,"clip":["1",1]}},
            "3": {"class_type":"CLIPTextEncode","inputs":{"text":negative,"clip":["1",1]}},
            "4": {"class_type":"EmptyLatentImage","inputs":{"width":self.width,"height":self.height,"batch_size":1}},
            "5": {"class_type":"KSampler","inputs":{
                "model":["1",0],"positive":["2",0],"negative":["3",0],"latent_image":["4",0],
                "seed":self.seed,"steps":self.steps,"cfg":self.cfg,
                "sampler_name":"euler","scheduler":"normal","denoise":1.0}},
            "6": {"class_type":"VAEDecode","inputs":{"samples":["5",0],"vae":["1",2]}},
            "7": {"class_type":"PreviewImage","inputs":{"images":["6",0]}}
        })
    }
    fn summary(&self) -> String {
        format!("Imagem local · {} × {} · {} passos · CFG {} · semente {}", self.width, self.height, self.steps, self.cfg, self.seed)
    }
}

fn rejected(reply: &Value) -> String {
    let node = reply["node_errors"]
        .as_object()
        .into_iter()
        .flat_map(|nodes| nodes.values())
        .find_map(|n| n["errors"][0]["details"].as_str().filter(|s| !s.is_empty()));
    let detail = node.or(reply["error"]["message"].as_str()).unwrap_or("motivo não informado");
    format!("O ComfyUI recusou a geração: {}", detail.chars().take(300).collect::<String>())
}
fn failure(status: &Value) -> String {
    let messages = status["messages"].as_array();
    let find = |kind: &str| messages.into_iter().flatten().find(|m| m[0] == kind).map(|m| &m[1]);
    if find("execution_interrupted").is_some() {
        return "A geração foi interrompida no ComfyUI.".into();
    }
    let error = find("execution_error").unwrap_or(&Value::Null);
    let text = error["exception_message"].as_str().unwrap_or("motivo não informado").trim();
    if error["exception_type"].as_str().is_some_and(|t| t.contains("OutOfMemory")) || text.contains("out of memory") {
        return "Faltou memória na placa de vídeo. Use um modelo SD 1.5 e feche outros programas que usam a GPU.".into();
    }
    format!("O ComfyUI falhou: {}", text.chars().take(300).collect::<String>())
}
/// Some(imagens) quando a execução terminou; None enquanto ela não aparece no histórico.
fn finished(history: &Value, id: &str) -> Result<Option<Vec<Value>>, String> {
    let entry = &history[id];
    if entry.is_null() { return Ok(None); }
    if entry["status"]["status_str"] == "error" { return Err(failure(&entry["status"])); }
    let images: Vec<Value> = entry["outputs"]
        .as_object()
        .into_iter()
        .flat_map(|o| o.values())
        .flat_map(|node| node["images"].as_array().into_iter().flatten().cloned())
        .collect();
    if images.is_empty() { return Err("O ComfyUI terminou sem devolver uma imagem.".into()); }
    Ok(Some(images))
}
fn contains(list: &Value, id: &str) -> bool {
    list.as_array().into_iter().flatten().any(|item| item[1] == id)
}

async fn wait(base: &str, id: &str) -> Result<Vec<Value>, String> {
    let mut failures = 0;
    loop {
        sleep(Duration::from_secs(1)).await;
        // Fila antes do histórico: um item que termina entre as consultas já estará no histórico.
        let queue = get(&format!("{base}/queue"), &[]).await;
        let history = get(&format!("{base}/history/{id}"), &[]).await;
        if let Ok(history) = &history {
            if let Some(images) = finished(history, id)? { return Ok(images); }
        }
        let waiting = queue.is_ok_and(|q| contains(&q["queue_running"], id) || contains(&q["queue_pending"], id));
        // Carregar um modelo pode atrasar respostas; só desista após falhas seguidas.
        failures = if waiting { 0 } else { failures + 1 };
        if failures >= 5 { return Err(LOST.into()); }
    }
}
async fn download(base: &str, image: &Value) -> Result<Vec<u8>, String> {
    let field = |key: &str| image[key].as_str().unwrap_or_default();
    let mut response = client(60)?
        .get(format!("{base}/view"))
        .query(&[("filename", field("filename")), ("subfolder", field("subfolder")), ("type", field("type"))])
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| "O ComfyUI gerou a imagem, mas não entregou o arquivo.")?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| LOST)? {
        bytes.extend_from_slice(&chunk);
        if bytes.len() > crate::media::MAX_IMAGE_BYTES { return Err("A imagem gerada excede 12 MiB.".into()); }
    }
    Ok(bytes)
}
/// Retira somente esta geração. O ComfyUI pode estar atendendo a própria interface.
async fn abort(base: &str, id: &str) {
    let _ = post(&format!("{base}/queue"), json!({"delete":[id]})).await;
    if get(&format!("{base}/queue"), &[]).await.is_ok_and(|q| contains(&q["queue_running"], id)) {
        let _ = post(&format!("{base}/interrupt"), json!({"prompt_id":id})).await;
    }
}

#[derive(Default)]
struct Job {
    base: String,
    id: Option<String>,
    unloaded: bool,
}
async fn run(turn: &Turn, job: &Mutex<Job>) -> Result<(), String> {
    let settings = turn.image.clone().unwrap_or_default();
    let prompt = turn.parts.iter().find_map(|p| match p { TurnPart::Text(s) => Some(s.as_str()), _ => None }).ok_or("Descreva a imagem.")?;
    let (base, stats) = find(settings.port).await?;
    job.lock().await.base = base.clone();
    let available = checkpoints(&base).await?;
    let checkpoint = if settings.checkpoint.is_empty() {
        available.into_iter().next().ok_or("Nenhum modelo de imagem no ComfyUI. Coloque um arquivo .safetensors em models/checkpoints.")?
    } else if available.contains(&settings.checkpoint) {
        settings.checkpoint.clone()
    } else {
        return Err("O modelo de imagem escolhido não está mais no ComfyUI. Escolha outro em Imagem local.".into());
    };
    turn.emit(Update::Model(checkpoint.clone())).await?;
    let metadata = get(&format!("{base}/view_metadata/checkpoints"), &[("filename", &checkpoint)]).await.unwrap_or_default();
    let plan = Plan::new(&settings, checkpoint.clone(), family(&settings.family, metadata["modelspec.architecture"].as_str(), &checkpoint));
    if stats["devices"][0]["vram_total"].as_u64().is_some_and(|v| v < SHARED_VRAM) {
        let unloaded = ollama::unload().await;
        job.lock().await.unloaded = unloaded;
    }
    let requested = crate::model::id();
    job.lock().await.id = Some(requested.clone());
    let (ok, reply) = post(&format!("{base}/prompt"), json!({"prompt":plan.workflow(prompt, &settings.negative),"client_id":"iamaster","prompt_id":requested})).await?;
    let id = match reply["prompt_id"].as_str() { Some(id) if ok => id.to_owned(), _ => return Err(rejected(&reply)) };
    // Versões antigas ignoram o identificador enviado e criam outro.
    job.lock().await.id = Some(id.clone());
    turn.emit(Update::ImageProgress).await?;
    let images = tokio::time::timeout(LIMIT, wait(&base, &id)).await.map_err(|_| "A geração passou de 30 minutos e foi cancelada.")??;
    for image in images.iter().take(crate::media::MAX_IMAGES) {
        turn.emit(Update::Generated(download(&base, image).await?)).await?;
    }
    turn.emit(Update::Text(plan.summary())).await
}
pub async fn generate(turn: Turn) -> Result<(), String> {
    let job = Mutex::new(Job::default());
    let result = tokio::select! {
        biased;
        _ = turn.cancel.cancelled() => Err("Geração cancelada.".into()),
        r = run(&turn, &job) => r,
    };
    let job = job.into_inner();
    if let (Err(_), Some(id)) = (&result, &job.id) { abort(&job.base, id).await; }
    // Quem alterna com o Ollama em uma placa pequena precisa da memória de volta para conversar.
    if job.unloaded { let _ = post(&format!("{}/free", job.base), json!({"unload_models":true,"free_memory":true})).await; }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpListener,
        sync::Mutex as Sync,
    };

    /// ComfyUI fictício. `done` define se a geração termina; as chamadas ficam registradas.
    fn server(done: bool) -> (u16, Arc<Sync<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let calls = Arc::new(Sync::new(Vec::<String>::new()));
        let log = calls.clone();
        std::thread::spawn(move || {
            let mut id = String::new();
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut data = Vec::new();
                let mut chunk = [0u8; 4096];
                let (head, body) = loop {
                    let n = stream.read(&mut chunk).unwrap();
                    data.extend_from_slice(&chunk[..n]);
                    let text = String::from_utf8_lossy(&data).into_owned();
                    let Some((head, body)) = text.split_once("\r\n\r\n") else { assert!(n > 0); continue };
                    let size = head.lines().find_map(|l| l.to_lowercase().strip_prefix("content-length: ").map(|v| v.parse::<usize>().unwrap())).unwrap_or(0);
                    if body.len() >= size { break (head.to_owned(), body.to_owned()); }
                };
                let line = head.lines().next().unwrap().trim_end_matches(" HTTP/1.1").to_owned();
                log.lock().unwrap().push(format!("{line} {body}"));
                let path = line.split(' ').nth(1).unwrap();
                let mut status = "200 OK";
                let reply = if path == "/system_stats" {
                    json!({"system":{},"devices":[{"name":"cuda:0 NVIDIA GeForce GTX 1650 : native","vram_total":17179869184u64}]}).to_string()
                } else if path == "/models/checkpoints" {
                    json!(["foto.safetensors", "fotoXL.safetensors"]).to_string()
                } else if path == "/prompt" {
                    let sent: Value = serde_json::from_str(&body).unwrap();
                    id = sent["prompt_id"].as_str().unwrap().into();
                    if sent["prompt"]["2"]["inputs"]["text"] == "recusar" {
                        status = "400 Bad Request";
                        json!({"error":{"message":"Prompt outputs failed validation"},"node_errors":{"1":{"errors":[{"details":"ckpt_name"}]}}}).to_string()
                    } else {
                        json!({"prompt_id":id,"number":1,"node_errors":{}}).to_string()
                    }
                } else if path == "/queue" {
                    json!({"queue_running": if done { json!([]) } else { json!([[1, id, {}, {}, []]]) },"queue_pending":[]}).to_string()
                } else if path.starts_with("/history/") {
                    if done { json!({&id:{"outputs":{"7":{"images":[{"filename":"a b.png","subfolder":"","type":"temp"}]}},"status":{"status_str":"success"}}}).to_string() } else { "{}".into() }
                } else if path.starts_with("/view?") {
                    "PNG".into()
                } else {
                    if path.starts_with("/view_metadata") { status = "404 Not Found"; }
                    String::new()
                };
                let _ = write!(stream, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}", reply.len());
            }
        });
        (port, calls)
    }
    fn turn(port: u16, checkpoint: &str, prompt: &str) -> (Turn, mpsc::Receiver<Update>) {
        let (updates, rx) = mpsc::channel(16);
        let image = ImageSettings { port: Some(port), checkpoint: checkpoint.into(), negative: "blurry".into(), ..Default::default() };
        (Turn { chrome: false, model: String::new(), parts: vec![TurnPart::Text(prompt.into())], local_history: vec![], generate_image: true, image: Some(image), web: false, binding: None, updates, cancel: CancellationToken::new() }, rx)
    }

    #[tokio::test]
    async fn generates_with_the_chosen_checkpoint_and_returns_the_file() {
        let (port, calls) = server(true);
        assert_eq!(refresh(Some(port)).await.unwrap().plan.unwrap(), "NVIDIA GeForce GTX 1650 · 16 GB");
        let (turn, mut rx) = turn(port, "fotoXL.safetensors", "a lighthouse");
        generate(turn).await.unwrap();
        let (mut bytes, mut text) = (vec![], String::new());
        while let Some(update) = rx.recv().await {
            match update { Update::Generated(b) => bytes = b, Update::Text(t) => text = t, _ => {} }
        }
        assert_eq!(bytes, b"PNG");
        assert!(text.contains("1024 × 1024"), "{text}");
        let calls = calls.lock().unwrap();
        let sent = calls.iter().find_map(|c| c.strip_prefix("POST /prompt ")).unwrap();
        let sent: Value = serde_json::from_str(sent).unwrap();
        assert_eq!(sent["prompt"]["1"]["inputs"]["ckpt_name"], "fotoXL.safetensors");
        assert_eq!(sent["prompt"]["2"]["inputs"]["text"], "a lighthouse");
        assert_eq!(sent["prompt"]["3"]["inputs"]["text"], "blurry");
        assert!(calls.iter().any(|c| c.starts_with("GET /view?filename=a+b.png&subfolder=&type=temp")));
        assert!(!calls.iter().any(|c| c.starts_with("POST /interrupt")));
    }
    #[tokio::test]
    async fn cancelling_interrupts_only_the_running_generation() {
        let (port, calls) = server(false);
        let (turn, mut rx) = turn(port, "", "a lighthouse");
        let cancel = turn.cancel.clone();
        let task = tokio::spawn(generate(turn));
        while !matches!(rx.recv().await.unwrap(), Update::ImageProgress) {}
        cancel.cancel();
        assert!(task.await.unwrap().is_err());
        let calls = calls.lock().unwrap();
        let interrupt = calls.iter().find_map(|c| c.strip_prefix("POST /interrupt ")).unwrap();
        let id = serde_json::from_str::<Value>(interrupt).unwrap()["prompt_id"].as_str().unwrap().to_owned();
        assert!(calls.iter().any(|c| c.starts_with("POST /prompt") && c.contains(&id)));
    }
    #[tokio::test]
    async fn reports_offline_missing_model_and_rejection() {
        let closed = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        assert_eq!(generate(turn(closed, "", "x").0).await.unwrap_err(), OFFLINE);
        let (port, _) = server(true);
        assert!(generate(turn(port, "sumiu.safetensors", "x").0).await.unwrap_err().contains("não está mais"));
        let (rejected, _rx) = turn(port, "", "recusar");
        assert_eq!(generate(rejected).await.unwrap_err(), "O ComfyUI recusou a geração: ckpt_name");
    }
    #[test]
    fn family_defines_the_size() {
        assert_eq!(family("auto", None, "ponyDiffusionV6.safetensors"), Family::Sdxl);
        assert_eq!(family("auto", None, "dreamshaper_8.safetensors"), Family::Sd15);
        assert_eq!(family("auto", Some("stable-diffusion-v1/lora"), "xl.safetensors"), Family::Sd15);
        assert_eq!(family("sd15", Some("stable-diffusion-xl-v1-base"), "xl.safetensors"), Family::Sd15);
        assert_eq!(size(Family::Sd15, "portrait"), (512, 768));
    }
    #[test]
    fn explains_execution_failures() {
        let entry = |kind: &str, detail: Value| json!({"x":{"outputs":{},"status":{"status_str":"error","messages":[["execution_start",{}],[kind,detail]]}}});
        let memory = entry("execution_error", json!({"exception_type":"torch.OutOfMemoryError","exception_message":"Allocation failed"}));
        assert!(finished(&memory, "x").unwrap_err().contains("memória"));
        assert!(finished(&entry("execution_interrupted", json!({})), "x").unwrap_err().contains("interrompida"));
        assert!(finished(&json!({}), "x").unwrap().is_none());
    }
}
