# Etapa 2 — imagens e mensagens de áudio

Estado: **implementação iniciada; compilação e validação pendentes**. O usuário autorizou avançar sem validar os logins reais da etapa 1. Isso permite desenvolver os recursos, mas não comprova funcionamento nas assinaturas.

## Alterações no código

- MediaStore Rust: validação real de PNG/JPEG/WebP estáticos, limites de bytes/dimensões, miniaturas, armazenamento atômico por IDs e leitura binária pela ponte Tauri. SVG, GIF, imagens animadas e nomes de arquivo disfarçados não são aceitos.
- Limites iniciais: quatro imagens por mensagem, 12 MiB/16 megapixels por imagem, uma gravação de até cinco minutos. Originais e arquivos de voz ficam fora do SQLite; o banco contém referências e metadados.
- Rascunhos e mensagens preservam as referências locais. Ao excluir ou remover um anexo, arquivos só são removidos quando não são usados por outro chat, mensagem, rascunho ou operação local ativa.
- SQLite versão 2, com backup consistente do banco versão 1 antes da migração. Novos campos têm defaults para recuperar conversas anteriores. Não importa perfis/credenciais do protótipo Electron.
- Interface: seletor, colagem e arrastar imagens; miniaturas, remoção, ampliação/zoom, copiar, salvar e reutilizar. A interface recebe bytes e IDs, sem acesso genérico a caminhos do disco.
- Adaptadores: conteúdo multimodal para Codex (`localImage`) e Claude (`image` com bytes base64), incluindo replay de imagens do histórico ao trocar de sessão. Seleção considera a modalidade `image` reportada pelo catálogo Codex; modelos Claude manuais seguem sujeitos à validação autenticada.
- Ação explícita Gerar imagem no Codex: habilita somente a ferramenta oficial nesse turno, mantém as demais ferramentas desativadas, acompanha eventos e importa arquivos/base64 recuperáveis. Sem um arquivo recuperado, a operação apresenta falha, preserva o texto e não repete a geração.
- Microfone: captura via AudioWorklet em mono/16 kHz, nível e duração, limite de cinco minutos, parar/descartar e liberação do dispositivo. Somente a gravação finalizada atravessa a ponte binária; amostras não são enviadas como JSON.
- Gravações finalizadas permanecem vinculadas à conversa de origem quando o usuário muda de chat. Se a gravação não puder ser salva, permanece disponível para nova tentativa enquanto a janela estiver aberta.
- Transcrição local em português com Whisper, revisão no rascunho e envio manual. Falhas mantêm o áudio para ouvir/tentar novamente/descartar. Os provedores recebem a transcrição revisada, sem o áudio original.
- Síntese local Piper/Faber pt-BR, via runtime nativo sherpa-onnx: segmentos limitados, fila compartilhada com STT, cancelamento, cache por texto/voz/velocidade e áudio persistente. A preparação remove blocos de código e destinos de links; não chama outro modelo.
- Player com pausa/continuar/parar/salvar, uma reprodução por vez e leitura automática opcional por conversa. Iniciar Mic interrompe a voz; mudar de chat encerra a reprodução e cancela leituras pendentes. Reiniciar não ativa microfone nem leitura automaticamente.
- Configurações: escolha de microfone, voz pt-BR, velocidade, volume, teste de voz e instalação com progresso/cancelamento. Nenhuma chave de API, Python ou cobrança em nuvem é adicionada.
- Exportação por escolha de pasta: Markdown/JSON e cópias das imagens/áudios enviados e sintetizados. Não inclui credenciais, URLs de login ou dados de autenticação das contas. Mídias ausentes são identificadas sem perder o texto.

## Componentes locais provisionados sob ação do usuário

Nenhum motor/modelo foi baixado ou executado nesta etapa enquanto o BDO estava ativo. O aplicativo oferece download explícito com tamanho, progresso e verificação SHA-256 usando uma biblioteca estabelecida. Os hashes/tamanhos foram consultados nos metadados oficiais; não foram estimados.

| Componente | Versão/arquivo | Download |
| --- | --- | --- |
| Whisper CPU Windows x64 | build oficial `b5907`, `whisper-bin-x64.zip` | 9.168.428 bytes |
| Whisper multilíngue | `ggml-base.bin` | 147.951.465 bytes |
| Runtime Piper | sherpa-onnx `v1.12.20`, Windows x64 shared | 26.662.986 bytes |
| Voz pt-BR | `vits-piper-pt_BR-faber-medium-int8` | 21.336.772 bytes |

O runtime sherpa-onnx foi fixado em 1.12.20 por conter o caminho nativo de fonemização necessário ao pacote Piper. Na série 2 consultada, `vits-data-dir` deixou de ser usado e passou a exigir fonemização externa; atualizar a versão exige adaptar esse contrato. A escolha é um caminho inicial implementado, **não uma conclusão de qualidade/latência superior a Kokoro**. Comparação, medições em CPU, licença de redistribuição e provisionamento do instalador permanecem pendentes.

O provisionamento verifica bytes/hash antes de extrair, rejeita caminhos externos/links e limita a expansão. Instala em diretório temporário próprio e só publica o componente completo; uma instalação anterior é preservada se houver substituição. A extração não executa instaladores de terceiros.

## Restrições de CPU preservadas

Histórico: compilações e processamento local eram limitados a um núcleo fora da afinidade do BDO. Em 19/12/2026, o usuário removeu a restrição de CPU ligada ao BDO: compilações e motores locais usam a CPU normalmente. STT, síntese e instalação continuam numa fila com um consumidor; os motores usam até 8 threads (síntese até 4).

## Verificações preparadas e pendências

- Novos testes Rust para anexos inválidos, persistência/reuso/exclusão, requisito de visão, cancelamento de transcrição, resultado de imagem sem binário e migração com backup.
- Testes de arquivo de instalação com caminho externo e de preparação/cache do texto narrado.
- Smoke ampliado para importação binária de PNG e captura por AudioWorklet com **microfone sintético**, preservação sem STT, reinício e exclusão. Não abre o microfone real nem consome assinatura.

**Atualização de 18/12/2026:** compilação, testes Rust e smoke executados e aprovados na rodada da [etapa 3](etapa-3-desenvolvimento.md), após correções. A validação manual abaixo continua pendente. Texto original: **esses novos testes ainda não foram executados.** O BDO continuava ativo e autorizado a usar todas as 12 CPUs lógicas. A restrição do usuário impede compilar para verificar as novas dependências e o código nesta situação. O `Cargo.lock` será atualizado na primeira resolução/compilação permitida. As aprovações anteriores da etapa 1 não são reaproveitadas como prova da etapa 2.

Quando houver CPU disponível conforme a política:

```powershell
npm run format:rust
npm run format
npm run typecheck
npm run check:rust
npm test
npm run smoke
```

Depois, validar manualmente: dispositivos/permissões, troca de chat durante gravação, silêncio e cinco minutos; download/cancelamento/integridade, STT pt-BR, voz/velocidade/cache e falhas; copiar/salvar/zoom/exportar; restart com mídias; imagens de entrada nos dois provedores e geração Codex em uma conta elegível. Medir qualidade, CPU, memória e latência antes de declarar os motores escolhidos definitivamente.

Limitação explícita: eventos Codex contendo somente `fileId`, sem bytes nem `savedPath` dentro da área permitida, não têm recuperação demonstrada nesta integração. O aplicativo registra a falha e não presume sucesso pelo texto. Logins reais, restrição efetiva de ferramentas e modelos continuam sem validação autenticada.

A etapa 3 (escuta contínua, VAD, interrupção pela fala e controle de eco) foi iniciada depois, com estas pendências mantidas: ver [registro da etapa 3](etapa-3-desenvolvimento.md). A presença de captura e narração na etapa 2 não comprova conversa contínua.

Fontes: [Whisper build](https://github.com/ggml-org/whisper.cpp/releases/tag/b5907), [modelo Whisper](https://huggingface.co/ggerganov/whisper.cpp), [runtime sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/releases/tag/v1.12.20), [modelos Piper](https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models), [configuração VITS 1.12.20](https://github.com/k2-fsa/sherpa-onnx/blob/v1.12.20/sherpa-onnx/csrc/offline-tts-vits-model-config.cc), [mudança de fonemização em 2.0.4](https://github.com/k2-fsa/sherpa-onnx/blob/v2.0.4/sherpa-onnx/csrc/offline-tts-vits-model-config.cc).
