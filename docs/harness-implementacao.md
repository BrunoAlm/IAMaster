# Projetos e Harness no IAMaster para Windows

Abra [Iniciar-teste-guiado.cmd](../Iniciar-teste-guiado.cmd) na raiz do repositório para experimentar a versão de desenvolvimento. Ela usa `.utmp/guided-tauri/data`. As contas do aplicativo instalado ficam em outro perfil. O desenvolvimento não atualiza sua instalação.

## Primeiro projeto

1. Na lateral, escolha **Novo projeto** e dê um nome. Livre começa vazio. Livro, Jogo, Software, Pesquisa, Vídeo e Serviço criam páginas iniciais. Para um livro, use **Personagens** para descrever os protagonistas e **Linha do tempo** para registrar eventos.
2. Abra **Conversas** dentro do projeto. Crie um chat ou vincule uma conversa existente. A conversa continua em Recentes. Confira o histórico antes de mudar o vínculo. Excluir um projeto mantém seus chats avulsos.
3. Em **Conhecimento**, crie páginas e subpáginas. Edite em blocos ou em Markdown. Salve a primeira versão pelo botão. Páginas existentes salvam após uma pausa na digitação. Abra **Histórico** para comparar versões e restaurar uma delas como nova edição.
4. Em **Assets**, importe arquivos ou uma pasta com subpastas. O catálogo guarda uma cópia local de arquivos de até 32 MiB por item. Para materiais maiores, crie uma referência e inclua o endereço na descrição. A importação não sincroniza alterações da pasta original. Excluir o chat de origem preserva a mídia catalogada enquanto houver referência.
5. Em **Harness global**, cadastre as instruções e skills que quer compartilhar. Dentro de um projeto, personalize ou desative padrões herdados. Use **Contexto ativo** para inspecionar fontes da última execução, fixar itens ou ignorar o Harness. O que foi enviado antes a um provedor pode continuar no histórico dele.

## Memória, busca e privacidade

O IAMaster usa o SQLite local que já existia no aplicativo. A migração para o esquema 4 prevê backup de versões anteriores. O escopo global corresponde ao perfil de dados aberto. O projeto restringe a seleção de contexto, porém quem tem acesso ao perfil pode abrir os outros projetos.

- **Manual** mantém a seleção sob seu controle. Use o menu da mensagem para criar um item a partir do chat.
- **Assistido** encaminha sugestões para **Propostas**. Revise o texto e o escopo antes de aceitar.
- **Automático** salva diretamente apenas memórias explícitas de projeto, como “Lembre que a ponte fica ao norte”. Começam restritas ao modelo local. Em **Histórico**, filtre a lista e use **Desfazer aprendizado automático**. O lote desativa apenas memórias automáticas originais que continuam ativas e sem edições.
- **Excluir definitivamente** remove itens e respectivas versões do catálogo. Conversas originais, exportações, backups e conteúdo enviado a terceiros permanecem. Para poder voltar atrás, prefira desativar.
- A busca textual recupera trechos relevantes. Para busca semântica, indique em **Preferências** um modelo de embeddings já instalado no Ollama. A busca semântica refina até 40 candidatos com cache local. A busca textual funciona sem esse modelo. Marcar um item como local restringe seu uso pelo Harness. Revise o conteúdo antes de colá-lo em outra conversa.

## Modelos e equipes

Configure contas e modelos no app. Escolha um modelo por agente e monte uma **Equipe**. A sequência encaminha o resultado anterior, a comparação mantém as respostas separadas e a síntese reúne contribuições. A fila limita o uso simultâneo de contas que compartilham cota. Em **Tarefas**, acompanhe as conversas das etapas, pause novas etapas, cancele ou repita uma etapa. Mantenha a janela aberta durante a coordenação. O histórico permite inspecionar interrupções, sem reinício autônomo depois de fechar o processo.

Após uma interrupção, abra a tarefa e selecione **Retomar etapas pendentes em nova tarefa**. Confira os custos e os resultados anteriores. A retomada preserva a tarefa de origem e reutiliza resultados concluídos identificados pelas execuções originais. Se uma chamada parou após uma ação externa, confira o destino antes de confirmar. Uma etapa incompleta volta ao início.

Para revezamento, veja [Troca automática por cota](../README.md#troca-automática-por-cota). Cada etapa usa um modelo de cada vez. O núcleo observa eventos do conector e tenta obter uma nota do modelo de origem enquanto há margem. O pedido e a resposta parcial ficam disponíveis mesmo se a chamada extra falhar. Uma conta só volta ao ciclo se estiver autorizada e enviar evidência nova de renovação. Sem telemetria, o aplicativo pode descobrir o limite apenas quando o provedor recusar a chamada. O áudio original fica local. Transferir transcrições e imagens exige permissões distintas.

## Ferramentas

Em **Ferramentas**, salve uma configuração, abra **Consultar ferramenta** e escolha **Descobrir operações**. A lista vazia permite descoberta. Informe os nomes que deseja permitir, confira os argumentos em JSON e confirme cada execução. O modelo pode sugerir ações. As chamadas são iniciadas na interface. Salvar a saída no Conhecimento cria uma página local. Restaurar uma versão do cadastro não reverte alterações feitas por uma ferramenta externa.

| Integração | Requisito do adaptador |
| --- | --- |
| Git e Unity CLI | Comandos de status disponíveis no PATH. Informe a pasta do repositório para Git. |
| Unity MCP | Unity CLI e pasta de projeto com `ProjectSettings/ProjectVersion.txt`. |
| [Roblox Studio](https://create.roblox.com/docs/studio/mcp) | Instalação local com `Roblox/mcp.bat` apontando para o StudioMCP dentro de Versions. |
| [Unreal Editor](https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor) e MCP HTTP | Endpoint HTTP local compatível, como `http://127.0.0.1:8080/mcp`. |
| [Godot MCP da comunidade](https://github.com/Coding-Solo/godot-mcp) | Node e pacote global `@coding-solo/godot-mcp` na pasta padrão do npm no Windows. |
| GitHub MCP | Executável `github-mcp-server` no PATH, em modo somente leitura. |

Use apenas servidores locais de confiança. A lista de operações limita as chamadas do IAMaster, sem isolar o processo do servidor. Mantenha credenciais fora dos documentos, argumentos e configurações salvas.

O Histórico registra o início da chamada, a versão da configuração, o nome da operação e o estado final. Os argumentos e a saída ficam fora do registro. Se houver apenas o início ou uma indicação de falha, confira o destino antes de repetir. A exclusão definitiva da ferramenta ou do projeto remove esses registros locais.

## Verificação e limites

- `npm test` cobre núcleo, migração, escopos, memória, histórico, revezamento com cotas simuladas, voz, imagens e servidor MCP HTTP simulado.
- `npm run test:teams` usa contas simuladas para testar sequência, comparação, síntese, privacidade, retomada e cancelamento.
- `npm run smoke` compila e abre o app Windows com dados isolados. Exercita criação de projeto, página, salvamento ao fechar, vínculo de conversa, imagem, microfone sintético, reinício e exclusão.
- A descoberta no MCP instalado do Roblox Studio foi executada separadamente. Nenhum jogo foi alterado. A CLI Unity não encontrou editor aberto.
- A homologação com assinaturas reais, microfone físico, demais servidores e projetos de engine, grandes acervos, atualização assinada e restauração operacional de backup continua pendente. Os testes simulados não comprovam a frequência com que um provedor real informa a cota.

O [plano](plano-harness.md) e a [especificação](harness-especificacao.md) incluem objetivos mais amplos, como auditoria de todas as ações externas, retomada durável de processos e uma experiência de edição mais completa. Não há garantia de execução contínua se acabarem os destinos autorizados.
