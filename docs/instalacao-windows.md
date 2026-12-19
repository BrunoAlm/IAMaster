# Instalação no Windows

Guia curto do instalador da etapa 3. Estado: **instalador gerado e testado em 19/12/2026 nesta máquina** (`IAMaster_0.1.0_x64-setup.exe`, 4,89 MiB):

- instalação silenciosa (`/S /D=<pasta>`) em pasta de teste, código 0, com `iamaster.exe` e `uninstall.exe`; a ferramenta de desenvolvimento `probe` fica fora do pacote;
- entrada em “Aplicativos instalados” (usuário atual), atalhos no menu Iniciar e na área de trabalho;
- app instalado abriu a interface com dados isolados; o diagnóstico encontrou WebView2 159, Codex e Claude Code;
- desinstalação silenciosa removeu pasta, registro e atalhos e preservou os dados do usuário.

Pendentes: instalação interativa, teste em um usuário Windows sem ambiente de desenvolvimento e sem WebView2 (bootstrapper), download dos motores pelo app instalado e assinatura.

## Gerar o instalador

Requisitos de desenvolvimento: Windows x64, Rust estável, ferramentas C++ MSVC/Windows SDK e Node 22.16+.

```powershell
npm ci
npm run bundle
```

O instalador NSIS fica em `src-tauri/target/release/bundle/nsis`. Na primeira geração, o Tauri baixa as ferramentas NSIS.

## Instalar

- O instalador é por usuário, não exige administrador e está em português do Brasil.
- Se o WebView2 Runtime não estiver presente, o instalador baixa o bootstrapper oficial da Microsoft (requer internet).
- Depois de instalar, abra **Configurações → Diagnóstico do ambiente → Verificar dependências**.

## Dependências que o instalador não inclui

| Dependência | Como obter | Observação |
| --- | --- | --- |
| Codex (cliente oficial) | Instalação oficial da OpenAI, com `codex.exe` no PATH | Também aceita `IAMASTER_CODEX_BIN` com caminho absoluto. |
| Claude Code (cliente oficial) | Instalação oficial da Anthropic, com `claude.exe` no PATH | Também aceita `IAMASTER_CLAUDE_BIN`. |
| Transcrição pt-BR (Whisper) | Configurações → Baixar e instalar | Cerca de 150 MiB, verificado por SHA-256. |
| Voz pt-BR (Piper/sherpa-onnx) | Configurações → Baixar e instalar | Cerca de 46 MiB, verificado por SHA-256. |

Nenhuma chave de API é necessária. As contas são conectadas pelo login oficial de cada cliente, em perfis próprios do IAMaster.

## Assinatura

Não há certificado configurado; o instalador sairá **sem assinatura** e o SmartScreen pode exibir um aviso. Com um certificado de assinatura de código, configure `bundle.windows.certificateThumbprint`, `digestAlgorithm` e `timestampUrl` (ou `signCommand`) em `src-tauri/tauri.conf.json`. Referência: [assinatura no Windows](https://v2.tauri.app/distribute/sign/windows/).

## Desinstalar

Use “Aplicativos instalados” do Windows. Histórico, mídias, perfis das contas e motores ficam na pasta de dados local do aplicativo (`%LOCALAPPDATA%\com.iamaster.desktop`). Se o desinstalador não oferecer a remoção desses dados, apague a pasta manualmente. Verifique esse comportamento no teste do instalador.
