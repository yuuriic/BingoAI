# BingoAI

Cartela de bingo digital e interativa para partidas presenciais de bingo de 75 bolas.

**Acesso:** https://yuuriic.github.io/BingoAI/

## Objetivo

O BingoAI substitui as cartelas de papel. O sorteio continua presencial, com o globo tradicional; cada participante abre o mesmo endereço no celular, recebe uma cartela aleatória e marca os números conforme são anunciados.

Não há backend, cadastro, banco de dados, comunicação entre jogadores, cookies, localStorage nem APIs externas. Tudo roda no navegador; apenas o `sessionStorage` da aba guarda a cartela atual. Apesar do nome, não há inteligência artificial envolvida.

## Funcionalidades

- **Cartela automática**: gerada ao abrir a página quando ainda não existe cartela na sessão, de forma independente em cada navegador.
- **Persistência na sessão**: números e marcações ficam no `sessionStorage` e são mantidos ao recarregar a página. O armazenamento é atualizado a cada marcação, limpeza e nova cartela. Dados corrompidos ou inválidos são descartados e uma nova cartela é gerada; se o `sessionStorage` estiver indisponível (por exemplo, bloqueado pelo navegador), o jogo funciona normalmente, apenas sem persistência. Ao fechar a aba, a sessão termina.
- **Marcar números**: toque ou clique alterna entre marcado e desmarcado. A marcação é um disco preenchido na cor da coluna (grafite na coluna N), com contorno e um ícone de check; o número continua legível. O estado não depende só da cor.
- **Limpar cartela**: pede confirmação, remove todas as marcações e mantém os números e o espaço livre marcado. Serve para começar uma nova rodada com a mesma cartela.
- **Nova cartela**: pede confirmação e gera uma nova combinação, sempre diferente da anterior, sem marcações.
- **Acessibilidade**: HTML semântico (tabela com cabeçalhos B-I-N-G-O), botões com `aria-pressed`, navegação por Tab e pelas setas, foco visível, diálogo modal nativo (Esc ou clique fora cancela), anúncios por `aria-live`, respeito a `prefers-reduced-motion` e áreas de toque de no mínimo 44 px.
- **Visual**: minimalista, fundo off-white, superfícies neutras, texto grafite e bordas discretas, inspirado nas cartelas tradicionais. As cores das colunas (B azul, I vermelho, N branco, G verde, O amarelo) são o principal destaque.
- **Responsividade**: mobile-first. A cartela e os botões cabem na tela sem rolagem em celulares (retrato e paisagem), tablets, notebooks e desktops.

## Regras de geração das cartelas

Padrão de 75 bolas, 5 colunas x 5 linhas:

| Coluna | Intervalo | Cor      | Números |
|--------|-----------|----------|---------|
| B      | 1 a 15    | Azul     | 5       |
| I      | 16 a 30   | Vermelho | 5       |
| N      | 31 a 45   | Branco   | 4 + espaço livre |
| G      | 46 a 60   | Verde    | 5       |
| O      | 61 a 75   | Amarelo  | 5       |

- 24 números e 1 espaço livre, na 3ª linha da 3ª coluna, sempre marcado.
- Sem números repetidos e sem ordenação obrigatória.
- Seleção sem reposição com embaralhamento **Fisher-Yates**, usando `crypto.getRandomValues` com amostragem por rejeição (sem viés).

## Tecnologias

- HTML5, CSS3 e JavaScript puro, sem frameworks nem dependências em produção.
- GitHub Actions para testes e publicação; GitHub Pages para hospedagem.
- Somente para testes: Node.js (`node:test`), Playwright e axe-core.

## Estrutura do projeto

```
BingoAI/
├── index.html              # página única
├── css/styles.css          # identidade visual e layout responsivo
├── js/app.js               # núcleo (geração/validação) + interface
├── assets/favicon.svg      # favicon próprio
├── tests/
│   ├── unit.test.js        # regras das cartelas (10.000 cartelas), marcações e persistência
│   ├── e2e.test.js         # navegador: interações, 12 resoluções, acessibilidade
│   └── server.js           # servidor estático para testes e execução local
├── .github/workflows/ci.yml
├── package.json            # scripts e dependências de teste
├── .gitignore
└── README.md
```

## Execução local

Não há etapa de build. Duas opções:

- Abrir `index.html` diretamente no navegador; ou
- Servir a pasta, por exemplo com `npm start` (http://localhost:8080) ou `python3 -m http.server`.

## Testes

```bash
npm ci
npx playwright install chromium   # apenas na primeira vez
npm test                          # unitários + navegador
```

- `npm run test:unit`: geração, intervalos, duplicados, espaço livre, distribuição em 10.000 cartelas (ajustável com `BINGO_RUNS`), nova cartela diferente da anterior, marcação, limpeza e persistência (salvar, carregar, dados inválidos, armazenamento com falha).
- `npm run test:e2e`: persistência ao recarregar (marcar, limpar e nova cartela), recuperação de dados inválidos e de `sessionStorage` indisponível; marcação por toque, clique e teclado; confirmar e cancelar "Limpar cartela" e "Nova cartela"; preservação dos números; ausência de rolagem, cortes e sobreposições em 12 resoluções; auditoria WCAG 2.2 AA com axe-core; ausência de erros de JavaScript, de requisições externas, de cookies e de localStorage.
- Com `SCREENSHOTS=1`, as capturas de cada resolução são salvas em `tests/screenshots/`. Para usar um Chrome já instalado, defina `CHROME_PATH`.

## Publicação no GitHub Pages

O workflow `.github/workflows/ci.yml` roda os testes em todo push e pull request. Em push na `main`, e somente se os testes passarem, ele publica `index.html`, `css/`, `js/` e `assets/` no GitHub Pages.

Para ativar (uma única vez): em **Settings > Pages > Build and deployment > Source**, escolha **GitHub Actions**. Depois, todo push na `main` publica automaticamente. Todos os caminhos são relativos, então o site funciona em `https://<usuário>.github.io/BingoAI/`.
