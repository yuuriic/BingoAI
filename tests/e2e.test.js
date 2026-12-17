// Testes de navegador (Playwright + axe-core) com servidor estático local.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { createServer } = require('./server.js');

const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const SHOTS = process.env.SCREENSHOTS ? path.join(__dirname, 'screenshots') : null;

const VIEWPORTS = [
  { name: 'iphone-se-1', width: 320, height: 568, mobile: true },
  { name: 'android-360', width: 360, height: 640, mobile: true },
  { name: 'iphone-14', width: 390, height: 844, mobile: true },
  { name: 'iphone-se-3', width: 375, height: 667, mobile: true },
  { name: 'android-412', width: 412, height: 915, mobile: true },
  { name: 'iphone-pro-max', width: 430, height: 932, mobile: true },
  { name: 'phone-landscape', width: 844, height: 390, mobile: true },
  { name: 'small-landscape', width: 667, height: 375, mobile: true },
  { name: 'ipad-portrait', width: 768, height: 1024, mobile: true },
  { name: 'ipad-landscape', width: 1024, height: 768, mobile: true },
  { name: 'notebook', width: 1366, height: 768, mobile: false },
  { name: 'desktop', width: 1920, height: 1080, mobile: false }
];

let server;
let browser;
let baseURL;

test.before(async () => {
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseURL = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) server.close();
});

/** Abre a página, registra erros de JS e requisições externas. */
async function open(options = {}) {
  const context = await browser.newContext({
    viewport: { width: options.width || 390, height: options.height || 844 },
    isMobile: !!options.mobile,
    hasTouch: !!options.mobile,
    deviceScaleFactor: options.mobile ? 2 : 1,
    reducedMotion: options.reducedMotion || 'no-preference'
  });
  const page = await context.newPage();
  const errors = [];
  const external = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith(baseURL) && !r.url().startsWith('data:')) external.push(r.url()); });
  await page.goto(baseURL);
  await page.waitForSelector('#board button.cell');
  return { context, page, errors, external };
}

const getCard = (page) => page.evaluate(() => window.BingoAI.debug.getCard());
const pressedCount = (page) => page.locator('#board button[aria-pressed="true"]').count();

test('gera automaticamente uma cartela válida ao abrir a página', async () => {
  const { context, page, errors, external } = await open();
  const card = await getCard(page);
  const B = require('../js/app.js');
  assert.deepEqual(B.validateCard(card), []);

  assert.equal(await page.locator('#board td').count(), 25);
  assert.equal(await page.locator('#board button.cell').count(), 24);
  // Os números exibidos correspondem à cartela, coluna a coluna.
  const shown = await page.$$eval('#board tr', (rows) =>
    rows.map((tr) => Array.from(tr.children).map((td) => td.textContent.trim())));
  shown.forEach((row, r) => row.forEach((text, c) => {
    if (r === 2 && c === 2) assert.equal(text, 'Livre');
    else assert.equal(text, String(card[r][c]));
  }));
  // Espaço livre: 3ª linha, 3ª coluna, marcado.
  const free = page.locator('#board tr:nth-child(3) td:nth-child(3) .cell--free');
  assert.equal(await free.count(), 1);
  assert.ok((await free.getAttribute('class')).includes('is-marked'));
  assert.equal(await free.getAttribute('aria-label'), 'Espaço livre, sempre marcado');
  assert.equal(await pressedCount(page), 0);

  // Cabeçalho B-I-N-G-O.
  assert.deepEqual(await page.$$eval('thead th', (ths) => ths.map((t) => t.textContent.trim())), ['B', 'I', 'N', 'G', 'O']);
  // Interface contém apenas marca, cartela e os dois botões.
  assert.deepEqual(
    await page.$$eval('.app button:not(.cell)', (bs) => bs.map((b) => b.textContent.trim())),
    ['Limpar cartela', 'Nova cartela']
  );
  assert.equal(await page.locator('nav, aside, form, input').count(), 0);

  assert.deepEqual(errors, []);
  assert.deepEqual(external, [], 'não deve haver requisições externas');
  await context.close();
});

test('recarregar mantém números e marcações; usa só sessionStorage', async () => {
  const { context, page, errors } = await open();
  const a = await getCard(page);
  await page.locator('#board button.cell').nth(0).click();
  await page.locator('#board button.cell').nth(9).click();
  await page.locator('#board button.cell').nth(9).click(); // desmarca
  await page.locator('#board button.cell').nth(20).click();
  const markedBefore = await page.evaluate(() => window.BingoAI.debug.getMarked());

  await page.reload();
  await page.waitForSelector('#board button.cell');
  assert.deepEqual(await getCard(page), a, 'mesmos números após recarregar');
  assert.deepEqual(await page.evaluate(() => window.BingoAI.debug.getMarked()), markedBefore);
  assert.equal(await pressedCount(page), 2);
  assert.equal(await page.locator('#board button.cell').nth(0).getAttribute('aria-pressed'), 'true');

  const storage = await page.evaluate(() => ({
    local: localStorage.length,
    session: Object.keys(sessionStorage),
    cookie: document.cookie
  }));
  assert.deepEqual(storage, { local: 0, session: ['bingoai:cartela'], cookie: '' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('limpar e gerar nova cartela também persistem após recarregar', async () => {
  const { context, page, errors } = await open();
  const first = await getCard(page);
  await markSome(page, [1, 2, 3]);
  await page.click('#btn-clear');
  await page.click('#confirm-ok');
  await page.reload();
  await page.waitForSelector('#board button.cell');
  assert.deepEqual(await getCard(page), first, 'números preservados após limpar + recarregar');
  assert.equal(await pressedCount(page), 0);

  await markSome(page, [4]);
  await page.click('#btn-new');
  await page.click('#confirm-ok');
  const second = await getCard(page);
  assert.notDeepEqual(second, first);
  await page.reload();
  await page.waitForSelector('#board button.cell');
  assert.deepEqual(await getCard(page), second, 'nova cartela mantida após recarregar');
  assert.equal(await pressedCount(page), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('dados inválidos no sessionStorage geram uma cartela nova válida', async () => {
  const B = require('../js/app.js');
  for (const raw of ['{corrompido', JSON.stringify({ v: 1, card: [[1]], marked: [] }), JSON.stringify({ v: 1, card: B.generateCard(), marked: [99] })]) {
    const { context, page, errors } = await open();
    await page.evaluate((v) => sessionStorage.setItem('bingoai:cartela', v), raw);
    await page.reload();
    await page.waitForSelector('#board button.cell');
    assert.deepEqual(B.validateCard(await getCard(page)), []);
    assert.equal(await pressedCount(page), 0);
    const saved = await page.evaluate(() => sessionStorage.getItem('bingoai:cartela'));
    assert.ok(B.parseState(saved), 'estado válido regravado');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('funciona normalmente quando o sessionStorage está indisponível', async () => {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('bloqueado'); } });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(baseURL);
  await page.waitForSelector('#board button.cell');
  await page.locator('#board button.cell').first().click();
  assert.equal(await pressedCount(page), 1);
  await page.click('#btn-new');
  await page.click('#confirm-ok');
  assert.equal(await pressedCount(page), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('duas sessões independentes recebem cartelas diferentes', async () => {
  const s1 = await open();
  const s2 = await open();
  assert.notDeepEqual(await getCard(s1.page), await getCard(s2.page));
  await s1.context.close();
  await s2.context.close();
});

test('marcar e desmarcar com toque, clique e teclado', async () => {
  const { context, page, errors } = await open({ mobile: true });
  const cell = page.locator('#board button.cell').nth(0);
  assert.equal(await cell.getAttribute('aria-pressed'), 'false');

  await cell.tap();
  assert.equal(await cell.getAttribute('aria-pressed'), 'true');
  assert.ok((await cell.getAttribute('class')).includes('is-marked'));
  // Indicação não depende só de cor: ícone de check visível.
  await page.waitForFunction(
    (el) => getComputedStyle(el).opacity === '1',
    await cell.locator('.cell__check').elementHandle(),
    { timeout: 2000 }
  );
  // Número continua legível (texto visível e branco sobre o marcador).
  assert.ok(await cell.locator('.cell__num').isVisible());

  await cell.tap();
  assert.equal(await cell.getAttribute('aria-pressed'), 'false', 'correção de marcação acidental');

  const other = page.locator('#board button.cell').nth(5);
  await other.focus();
  await page.keyboard.press('Enter');
  assert.equal(await other.getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Space');
  assert.equal(await other.getAttribute('aria-pressed'), 'false');

  // Espaço livre não é interativo e continua marcado.
  await page.locator('.cell--free').click();
  assert.ok((await page.locator('.cell--free').getAttribute('class')).includes('is-marked'));
  assert.deepEqual(errors, []);
  await context.close();
});

test('navegação por Tab e setas, com foco visível', async () => {
  const { context, page, errors } = await open({ width: 1366, height: 768 });
  await page.keyboard.press('Tab');
  const first = await page.evaluate(() => document.activeElement.getAttribute('aria-label'));
  const card = await getCard(page);
  assert.equal(first, `B ${card[0][0]}`);
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  assert.equal(outline, 'solid', 'foco deve ser visível');

  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), `I ${card[0][1]}`);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight'); // (1,2)
  await page.keyboard.press('ArrowDown'); // pularia o livre (2,2) -> (3,2)
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), `N ${card[3][2]}`);

  // Ordem de Tab: 24 células e, depois, os 2 botões.
  await page.keyboard.press('Shift+Tab');
  assert.ok(await page.evaluate(() => document.activeElement.matches('#board button.cell')));
  await page.locator('#board button.cell').last().focus();
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Limpar cartela');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Nova cartela');
  assert.deepEqual(errors, []);
  await context.close();
});

async function markSome(page, idx = [0, 3, 7, 15, 20]) {
  for (const i of idx) await page.locator('#board button.cell').nth(i).click();
  assert.equal(await pressedCount(page), idx.length);
}

test('Limpar cartela: cancelar mantém marcações; confirmar remove e preserva os números', async () => {
  const { context, page, errors } = await open();
  const before = await getCard(page);
  await markSome(page);

  await page.click('#btn-clear');
  const dialog = page.locator('#confirm');
  assert.ok(await dialog.isVisible());
  assert.equal(await page.locator('#confirm-title').textContent(), 'Limpar cartela?');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'confirm-cancel', 'foco inicia em Cancelar');
  await page.click('#confirm-cancel');
  assert.ok(!(await dialog.isVisible()));
  assert.equal(await pressedCount(page), 5, 'cancelar não altera nada');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'btn-clear', 'foco retorna ao botão');

  // Esc também cancela.
  await page.click('#btn-clear');
  await page.keyboard.press('Escape');
  assert.ok(!(await dialog.isVisible()));
  assert.equal(await pressedCount(page), 5);

  await page.click('#btn-clear');
  await page.click('#confirm-ok');
  assert.ok(!(await dialog.isVisible()));
  assert.equal(await pressedCount(page), 0);
  assert.deepEqual(await getCard(page), before, 'números preservados');
  assert.deepEqual(await page.evaluate(() => window.BingoAI.debug.getMarked()), [12], 'livre continua marcado');
  assert.ok((await page.locator('.cell--free').getAttribute('class')).includes('is-marked'));
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('Cartela limpa'));

  // Continua jogável após limpar.
  await page.locator('#board button.cell').nth(2).click();
  assert.equal(await pressedCount(page), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Nova cartela: cancelar mantém tudo; confirmar gera combinação diferente e sem marcações', async () => {
  const { context, page, errors } = await open({ mobile: true });
  const B = require('../js/app.js');
  const first = await getCard(page);
  await markSome(page);

  await page.tap('#btn-new');
  assert.equal(await page.locator('#confirm-title').textContent(), 'Gerar nova cartela?');
  await page.tap('#confirm-cancel');
  assert.deepEqual(await getCard(page), first);
  assert.equal(await pressedCount(page), 5);

  let prev = first;
  for (let i = 0; i < 5; i++) {
    await page.tap('#btn-new');
    await page.tap('#confirm-ok');
    const next = await getCard(page);
    assert.notEqual(B.cardSignature(next), B.cardSignature(prev));
    assert.deepEqual(B.validateCard(next), []);
    assert.equal(await pressedCount(page), 0);
    assert.equal(await page.locator('#board button.cell').count(), 24);
    assert.ok((await page.locator('.cell--free').getAttribute('class')).includes('is-marked'));
    prev = next;
  }
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('Nova cartela'));
  assert.deepEqual(errors, []);
  await context.close();
});

test('clicar fora do diálogo cancela a ação', async () => {
  const { context, page } = await open({ width: 1366, height: 768 });
  await markSome(page, [1]);
  await page.click('#btn-clear');
  await page.mouse.click(5, 5);
  assert.ok(!(await page.locator('#confirm').isVisible()));
  assert.equal(await pressedCount(page), 1);
  await context.close();
});

for (const vp of VIEWPORTS) {
  test(`responsividade e acessibilidade em ${vp.name} (${vp.width}x${vp.height})`, async () => {
    const { context, page, errors } = await open(vp);
    await markSome(page, [0, 6, 13]);

    const m = await page.evaluate(() => {
      const r = (el) => el.getBoundingClientRect().toJSON();
      const cells = Array.from(document.querySelectorAll('#board .cell')).map(r);
      return {
        vw: document.documentElement.clientWidth,
        vh: window.innerHeight,
        scrollW: document.documentElement.scrollWidth,
        scrollH: document.documentElement.scrollHeight,
        card: r(document.querySelector('.card')),
        brand: r(document.querySelector('.brand')),
        actions: r(document.querySelector('.actions')),
        buttons: Array.from(document.querySelectorAll('.actions .btn')).map(r),
        cells,
        fontSize: parseFloat(getComputedStyle(document.querySelector('#board button.cell')).fontSize)
      };
    });

    assert.ok(m.scrollW <= m.vw, `rolagem horizontal: ${m.scrollW} > ${m.vw}`);
    assert.ok(m.scrollH <= m.vh + 1, `exige rolagem vertical: ${m.scrollH} > ${m.vh}`);
    const inside = (b) => b.left >= -0.5 && b.top >= -0.5 && b.right <= m.vw + 0.5 && b.bottom <= m.vh + 0.5;
    assert.ok(inside(m.card), 'cartela inteira visível');
    m.buttons.forEach((b) => {
      assert.ok(inside(b), 'botões visíveis');
      assert.ok(b.height >= 44 && b.width >= 44, 'área de toque dos botões');
    });
    m.cells.forEach((c) => assert.ok(c.width >= 44 && c.height >= 44, `célula pequena: ${c.width}`));
    assert.ok(m.fontSize >= 18, `números legíveis (${m.fontSize}px)`);

    const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    assert.ok(!overlap(m.card, m.actions), 'cartela sobrepõe botões');
    assert.ok(!overlap(m.card, m.brand), 'cartela sobrepõe a marca');
    assert.ok(!overlap(m.buttons[0], m.buttons[1]), 'botões sobrepostos');

    // Nenhum texto cortado nos botões.
    const clipped = await page.$$eval('.actions .btn', (bs) => bs.filter((b) => b.scrollWidth > b.clientWidth + 1).length);
    assert.equal(clipped, 0);

    // axe-core: WCAG 2.0/2.1/2.2 A e AA.
    await page.addScriptTag({ content: AXE });
    const axe = await page.evaluate(() => window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }
    }));
    assert.deepEqual(axe.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`), []);

    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${vp.name}.png`) });
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('acessibilidade do diálogo de confirmação aberto', async () => {
  const { context, page, errors } = await open({ mobile: true });
  await page.tap('#btn-new');
  // Aguarda o fim da animação de entrada para medir o contraste final.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState === 'finished'));
  await page.addScriptTag({ content: AXE });
  const axe = await page.evaluate(() => window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } }));
  assert.deepEqual(axe.violations.map((v) => v.id), []);
  const role = await page.evaluate(() => {
    const d = document.getElementById('confirm');
    return { open: d.open, modal: d.matches(':modal'), label: d.getAttribute('aria-labelledby') };
  });
  assert.deepEqual(role, { open: true, modal: true, label: 'confirm-title' });
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'dialog.png') });
  assert.deepEqual(errors, []);
  await context.close();
});

test('respeita prefers-reduced-motion', async () => {
  const { context, page } = await open({ reducedMotion: 'reduce' });
  await page.locator('#board button.cell').first().click();
  const dur = await page.evaluate(() => {
    const cell = document.querySelector('#board button.cell');
    return parseFloat(getComputedStyle(cell).transitionDuration);
  });
  assert.ok(dur < 0.01, `transição ${dur}s com movimento reduzido`);
  await context.close();
});

test('árvore de acessibilidade expõe botões alternáveis com rótulos', async () => {
  const { context, page } = await open();
  const card = await getCard(page);
  const btn = page.getByRole('button', { name: `B ${card[0][0]}`, exact: true });
  assert.equal(await btn.count(), 1);
  await btn.click();
  assert.equal(await page.getByRole('button', { name: `B ${card[0][0]}`, pressed: true }).count(), 1);
  assert.equal(await page.getByRole('columnheader').count(), 5);
  assert.equal(await page.getByRole('heading', { level: 1, name: 'BingoAI', exact: true }).count(), 1);
  assert.equal(await page.getByRole('status').count(), 1);
  await context.close();
});
