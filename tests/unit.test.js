// Testes unitários do núcleo (node --test, sem dependências).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../js/app.js');

const RUNS = Number(process.env.BINGO_RUNS) || 10000;

function numbersOf(card) {
  return card.flat().filter((v) => v !== B.FREE);
}

test('a cartela tem 5 linhas x 5 colunas (25 células)', () => {
  const card = B.generateCard();
  assert.equal(card.length, 5);
  card.forEach((row) => assert.equal(row.length, 5));
  assert.equal(card.flat().length, 25);
});

test('24 números e 1 espaço livre na 3ª linha da 3ª coluna', () => {
  const card = B.generateCard();
  assert.equal(card[2][2], B.FREE);
  assert.equal(card.flat().filter((v) => v === B.FREE).length, 1);
  assert.equal(numbersOf(card).length, 24);
  assert.equal(B.FREE_INDEX, 12);
});

test('intervalos e cores das colunas seguem o padrão de 75 bolas', () => {
  assert.deepEqual(
    B.COLUMNS.map((c) => [c.letter, c.min, c.max, c.color]),
    [
      ['B', 1, 15, 'azul'],
      ['I', 16, 30, 'vermelho'],
      ['N', 31, 45, 'branco'],
      ['G', 46, 60, 'verde'],
      ['O', 61, 75, 'amarelo']
    ]
  );
});

test(`${RUNS} cartelas: intervalos, ausência de duplicados, espaço livre e contagens`, () => {
  const freq = new Array(76).fill(0);
  const positionsSeen = B.COLUMNS.map(() => new Set());
  const signatures = new Set();
  let sortedColumns = 0;
  for (let k = 0; k < RUNS; k++) {
    const card = B.generateCard();
    const errors = B.validateCard(card);
    assert.deepEqual(errors, [], `cartela ${k} inválida: ${errors.join('; ')}`);

    for (let c = 0; c < 5; c++) {
      const col = B.COLUMNS[c];
      const values = card.map((row) => row[c]).filter((v) => v !== B.FREE);
      assert.equal(values.length, c === 2 ? 4 : 5);
      values.forEach((v) => {
        assert.ok(v >= col.min && v <= col.max, `${v} fora de ${col.letter}`);
        freq[v]++;
      });
      positionsSeen[c].add(card[0][c]);
      const asc = values.every((v, i) => i === 0 || values[i - 1] < v);
      if (asc) sortedColumns++;
    }
    const nums = numbersOf(card);
    assert.equal(new Set(nums).size, 24, 'números duplicados');
    signatures.add(B.cardSignature(card));
  }

  // Todos os 75 números aparecem e a distribuição é aproximadamente uniforme.
  for (let n = 1; n <= 75; n++) {
    const expected = (n >= 31 && n <= 45 ? 4 / 15 : 5 / 15) * RUNS;
    assert.ok(freq[n] > 0, `número ${n} nunca sorteado`);
    assert.ok(Math.abs(freq[n] - expected) / expected < 0.1, `número ${n}: ${freq[n]} vs ~${expected.toFixed(0)}`);
  }
  // Ordem aleatória: nem toda coluna vem em ordem crescente (prob. 1/120 por coluna).
  assert.ok(sortedColumns < RUNS * 5 * 0.05, 'colunas parecem ordenadas');
  // Cada coluna varia o valor da 1ª linha.
  positionsSeen.forEach((set) => assert.ok(set.size >= 10));
  // Cartelas praticamente sempre distintas entre si.
  assert.ok(signatures.size > RUNS * 0.999, `apenas ${signatures.size} cartelas distintas`);
});

test('Fisher-Yates preserva os elementos e usa o gerador informado', () => {
  const arr = [1, 2, 3, 4, 5, 6, 7, 8];
  const out = B.shuffle(arr.slice());
  assert.deepEqual(out.slice().sort((a, b) => a - b), arr);
  // Gerador determinístico "sempre 0" produz uma permutação conhecida.
  assert.deepEqual(B.shuffle([1, 2, 3, 4], () => 0), [2, 3, 4, 1]);
});

test('randomInt é uniforme e respeita o limite', () => {
  const counts = new Array(6).fill(0);
  for (let i = 0; i < 60000; i++) {
    const x = B.randomInt(6);
    assert.ok(Number.isInteger(x) && x >= 0 && x < 6);
    counts[x]++;
  }
  counts.forEach((c) => assert.ok(Math.abs(c - 10000) < 600, `contagem ${c}`));
});

test('pickNumbers seleciona sem reposição', () => {
  for (let i = 0; i < 1000; i++) {
    const p = B.pickNumbers(1, 15, 15);
    assert.equal(new Set(p).size, 15);
  }
});

test('validateCard detecta cartelas inválidas', () => {
  const ok = B.generateCard();
  assert.deepEqual(B.validateCard(ok), []);

  const dup = ok.map((r) => r.slice());
  dup[1][0] = dup[0][0];
  assert.ok(B.validateCard(dup).some((e) => e.includes('duplicado')));

  const range = ok.map((r) => r.slice());
  range[0][0] = 20;
  assert.ok(B.validateCard(range).length > 0);

  const noFree = ok.map((r) => r.slice());
  noFree[2][2] = 40;
  assert.ok(B.validateCard(noFree).length > 0);

  assert.ok(B.validateCard([[1]]).length > 0);
});

test('nova cartela é sempre diferente da anterior', () => {
  let prev = B.generateCard();
  for (let i = 0; i < 2000; i++) {
    const next = B.generateDifferentCard(prev);
    assert.notEqual(B.cardSignature(next), B.cardSignature(prev));
    assert.deepEqual(B.validateCard(next), []);
    prev = next;
  }
});

test('nova cartela é diferente mesmo com gerador que repetiria a anterior', () => {
  // Gerador que devolve 0 nas primeiras 24*... chamadas de uma cartela inteira,
  // e depois passa a usar valores reais: a primeira tentativa repete a cartela.
  const fixed = () => 0;
  const prev = B.generateCard(fixed);
  let calls = 0;
  const perCard = 14 * 4 + 14; // trocas por cartela (4 colunas de 15 + N de 15)
  const rand = (n) => (calls++ < perCard ? 0 : B.randomInt(n));
  const next = B.generateDifferentCard(prev, rand);
  assert.notEqual(B.cardSignature(next), B.cardSignature(prev));
  assert.ok(calls > perCard, 'deveria ter gerado mais de uma vez');
});

test('marcar, desmarcar e limpar; espaço livre sempre marcado', () => {
  const m = B.createMarks();
  assert.equal(m.isMarked(12), true);
  assert.equal(m.count(), 1);

  assert.equal(m.toggle(0), true);
  assert.equal(m.isMarked(0), true);
  assert.equal(m.toggle(0), false, 'segundo toque desmarca');
  assert.equal(m.isMarked(0), false);

  m.toggle(3); m.toggle(7); m.toggle(24);
  assert.deepEqual(m.list(), [3, 7, 12, 24]);

  assert.equal(m.toggle(12), true, 'livre não desmarca');
  assert.equal(m.isMarked(12), true);

  m.clear();
  assert.deepEqual(m.list(), [12]);
  assert.throws(() => m.toggle(25), RangeError);
});

/* ---------- Persistência ---------- */

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    data
  };
}

test('createMarks aceita marcações iniciais e ignora índices inválidos', () => {
  const m = B.createMarks([0, 5, 99, -1, 1.5, 'x']);
  assert.deepEqual(m.list(), [0, 5, 12]);
});

test('salvar e carregar preserva números e marcações', () => {
  const s = memoryStorage();
  const card = B.generateCard();
  assert.equal(B.saveState(s, card, [0, 7, 12, 24]), true);
  const loaded = B.loadState(s);
  assert.deepEqual(loaded.card, card);
  assert.deepEqual(loaded.marked, [0, 7, 12, 24]);
});

test('o espaço livre é sempre incluído ao carregar', () => {
  const card = B.generateCard();
  assert.deepEqual(B.parseState(B.serializeState(card, [3])).marked, [3, 12]);
});

test('dados inválidos são rejeitados e removidos do armazenamento', () => {
  const card = B.generateCard();
  const bad = card.map((r) => r.slice());
  bad[0][0] = bad[1][0];
  const cases = [
    null, '', '{', 'null', '[]', '"texto"',
    JSON.stringify({ v: 2, card, marked: [] }),
    JSON.stringify({ v: 1, card: bad, marked: [] }),
    JSON.stringify({ v: 1, card, marked: 'x' }),
    JSON.stringify({ v: 1, card, marked: [25] }),
    JSON.stringify({ v: 1, card, marked: [1, 1] }),
    JSON.stringify({ v: 1, card: [[1, 2, 3]], marked: [] })
  ];
  cases.forEach((raw) => assert.equal(B.parseState(raw), null, String(raw)));

  const s = memoryStorage();
  s.setItem(B.STORAGE_KEY, '{corrompido');
  assert.equal(B.loadState(s), null);
  assert.equal(s.getItem(B.STORAGE_KEY), null, 'dado corrompido é descartado');
});

test('falhas do armazenamento não interrompem o funcionamento', () => {
  const throwing = {
    getItem() { throw new Error('bloqueado'); },
    setItem() { throw new Error('cota excedida'); },
    removeItem() { throw new Error('bloqueado'); }
  };
  assert.equal(B.loadState(throwing), null);
  assert.equal(B.saveState(throwing, B.generateCard(), [12]), false);
  assert.equal(B.loadState(null), null);
  assert.equal(B.saveState(null, B.generateCard(), [12]), false);
  // Em Node não existe sessionStorage: deve devolver null sem lançar erro.
  assert.equal(B.getSessionStorage(), null);
});
