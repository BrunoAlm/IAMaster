# Sistema visual do IAMaster

Os componentes usam a mesma escala em telas claras e escuras. Os valores ficam em [theme.css](../src/renderer/theme.css). Use os nomes semânticos nas regras de componentes para que a aparência acompanhe o Windows ou a escolha manual do usuário.

## Escala

| Uso | Variável CSS | Medida |
| --- | --- | --- |
| Elementos de um grupo compacto | `--s1` | 4 px |
| Rótulo e campo, ícone e texto | `--s2` | 8 px |
| Ações relacionadas, colunas | `--s3` | 12 px |
| Seções de um formulário, interior de cartões | `--s4` | 16 px |
| Margem superior dos cabeçalhos | `--s5` | 20 px |
| Margem interna dos diálogos | `--s6` | 24 px |
| Separação entre grupos maiores | `--s8` | 32 px |

Use o espaçamento do contêiner para separar os filhos. Evite somar margem vertical à distância que a grade ou o flex já fornece. Em janelas de até 650 px de altura, os diálogos usam 12 px entre seções e margens internas de 20 px.

| Tipo de controle | Altura | Raio |
| --- | --- | --- |
| Ação compacta, como Atualizar | `--compact` (32 px) | `--radius-sm` (8 px) |
| Navegação e ferramentas | `--control` (40 px) | `--radius` (12 px) |
| Entrada de formulário e ação principal | `--action` (44 px) | `--radius` (12 px) |

Cartões usam `--radius-lg` (16 px). Diálogos e o editor usam `--radius-xl` (24 px). Indicadores e sugestões podem ter formato de cápsula.

## Tipografia e cores

A família é definida por `--font`. Use `--caption` (12 px) para metadados, `--label` (13 px) para rótulos, `--body` (14 px) para a interface, `--reading` (16 px) para mensagens e `--heading` (22 px) para títulos de diálogo.

- Use `--ink` e `--muted` sobre `--base`, `--rail` ou `--surface`.
- Use `--brand` para a ação principal, `--accent` para ênfase e `--tint` para a seleção.
- Combine `--positive`, `--warning` e `--danger` com texto ou ícone, mantendo a informação de estado legível sem depender da cor.

## Componentes

[Controls.tsx](../src/renderer/Controls.tsx) contém o cabeçalho de diálogo, o indicador de conexão e o seletor de tema. [Hint.tsx](../src/renderer/Hint.tsx) fornece ajuda por foco, toque e mouse. Os estilos comuns ficam em [style.css](../src/renderer/style.css). As regras de navegação e conversa ficam em [workspace.css](../src/renderer/workspace.css) e as específicas de áudio e anexos em [media.css](../src/renderer/media.css).

Antes de alterar um componente, confira a tela clara e a escura em 760 × 540 e 1280 × 800. Verifique o foco pelo teclado, o fechamento de dicas e diálogos com Esc, a rolagem com cabeçalho fixo e os estados desabilitado, selecionado e em andamento.
