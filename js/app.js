/*!
 * BingoAI — cartela digital de bingo (75 bolas).
 * JavaScript puro, sem dependências e sem rede.
 * A cartela e as marcações da aba atual ficam no sessionStorage (sobrevivem ao recarregar).
 *
 * O arquivo tem duas partes:
 *  1. Núcleo (funções puras): geração e validação das cartelas, estado das marcações.
 *     Exportado via module.exports para os testes em Node.js.
 *  2. Interface: só é iniciada quando existe um `document` (navegador).
 */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------ *
   * 1. Núcleo
   * ------------------------------------------------------------------ */

  var SIZE = 5;
  var FREE_ROW = 2;
  var FREE_COL = 2;
  var FREE_INDEX = FREE_ROW * SIZE + FREE_COL; // 12
  var FREE = 'FREE';

  var COLUMNS = [
    { letter: 'B', min: 1, max: 15, color: 'azul' },
    { letter: 'I', min: 16, max: 30, color: 'vermelho' },
    { letter: 'N', min: 31, max: 45, color: 'branco' },
    { letter: 'G', min: 46, max: 60, color: 'verde' },
    { letter: 'O', min: 61, max: 75, color: 'amarelo' }
  ];

  /**
   * Inteiro aleatório uniforme em [0, max).
   * Usa crypto.getRandomValues com amostragem por rejeição (sem viés de módulo);
   * recorre a Math.random apenas se a Web Crypto não existir.
   */
  function randomInt(max) {
    var c = root.crypto || (typeof globalThis !== 'undefined' ? globalThis.crypto : undefined);
    if (c && typeof c.getRandomValues === 'function') {
      var buf = new Uint32Array(1);
      var limit = Math.floor(0x100000000 / max) * max;
      var x;
      do {
        c.getRandomValues(buf);
        x = buf[0];
      } while (x >= limit);
      return x % max;
    }
    return Math.floor(Math.random() * max);
  }

  /** Embaralhamento Fisher-Yates (Durstenfeld), in-place. */
  function shuffle(array, rand) {
    rand = rand || randomInt;
    for (var i = array.length - 1; i > 0; i--) {
      var j = rand(i + 1);
      var tmp = array[i];
      array[i] = array[j];
      array[j] = tmp;
    }
    return array;
  }

  /** Seleciona `count` números distintos de [min, max], sem reposição. */
  function pickNumbers(min, max, count, rand) {
    var pool = [];
    for (var n = min; n <= max; n++) pool.push(n);
    return shuffle(pool, rand).slice(0, count);
  }

  /**
   * Gera uma cartela: matriz 5x5 (linhas x colunas).
   * A célula central (linha 3, coluna 3) contém o marcador FREE.
   */
  function generateCard(rand) {
    var grid = [];
    for (var r = 0; r < SIZE; r++) grid.push(new Array(SIZE));
    COLUMNS.forEach(function (col, c) {
      var isN = c === FREE_COL;
      var nums = pickNumbers(col.min, col.max, isN ? SIZE - 1 : SIZE, rand);
      var k = 0;
      for (var r = 0; r < SIZE; r++) {
        grid[r][c] = isN && r === FREE_ROW ? FREE : nums[k++];
      }
    });
    return grid;
  }

  /** Assinatura textual da cartela, usada para comparar combinações. */
  function cardSignature(card) {
    return card.map(function (row) { return row.join(','); }).join('|');
  }

  /** Gera uma cartela garantidamente diferente de `previous`. */
  function generateDifferentCard(previous, rand) {
    var prevSig = previous ? cardSignature(previous) : null;
    var card;
    do {
      card = generateCard(rand);
    } while (prevSig !== null && cardSignature(card) === prevSig);
    return card;
  }

  /** Valida uma cartela; devolve a lista de erros (vazia se válida). */
  function validateCard(card) {
    var errors = [];
    if (!Array.isArray(card) || card.length !== SIZE) {
      return ['A cartela deve ter 5 linhas.'];
    }
    var seen = {};
    var numbers = 0;
    for (var r = 0; r < SIZE; r++) {
      if (!Array.isArray(card[r]) || card[r].length !== SIZE) {
        errors.push('A linha ' + (r + 1) + ' deve ter 5 células.');
        continue;
      }
      for (var c = 0; c < SIZE; c++) {
        var v = card[r][c];
        if (r === FREE_ROW && c === FREE_COL) {
          if (v !== FREE) errors.push('O centro deve ser o espaço livre.');
          continue;
        }
        if (typeof v !== 'number' || !Number.isInteger(v)) {
          errors.push('Valor inválido em ' + (r + 1) + 'x' + (c + 1) + '.');
          continue;
        }
        var col = COLUMNS[c];
        if (v < col.min || v > col.max) {
          errors.push(v + ' fora do intervalo da coluna ' + col.letter + '.');
        }
        if (seen[v]) errors.push('Número duplicado: ' + v + '.');
        seen[v] = true;
        numbers++;
      }
    }
    if (numbers !== 24 && errors.length === 0) errors.push('A cartela deve ter 24 números.');
    return errors;
  }

  /**
   * Estado das marcações (somente em memória).
   * O espaço livre está sempre marcado e não pode ser desmarcado.
   */
  function createMarks(initial) {
    var marked = new Set([FREE_INDEX]);
    (initial || []).forEach(function (i) {
      if (Number.isInteger(i) && i >= 0 && i < SIZE * SIZE) marked.add(i);
    });
    return {
      isMarked: function (i) { return marked.has(i); },
      toggle: function (i) {
        if (i === FREE_INDEX) return true;
        if (i < 0 || i >= SIZE * SIZE) throw new RangeError('Índice inválido: ' + i);
        if (marked.has(i)) marked.delete(i); else marked.add(i);
        return marked.has(i);
      },
      clear: function () { marked = new Set([FREE_INDEX]); },
      count: function () { return marked.size; },
      list: function () { return Array.from(marked).sort(function (a, b) { return a - b; }); }
    };
  }

  /* ---------- Persistência (sessionStorage) ---------- */

  var STORAGE_KEY = 'bingoai:cartela';
  var STORAGE_VERSION = 1;

  /** Serializa cartela + marcações. */
  function serializeState(card, markedList) {
    return JSON.stringify({ v: STORAGE_VERSION, card: card, marked: markedList });
  }

  /**
   * Interpreta o conteúdo salvo. Devolve { card, marked } ou null quando
   * o dado estiver ausente, corrompido ou não respeitar as regras da cartela.
   */
  function parseState(raw) {
    if (typeof raw !== 'string' || raw === '') return null;
    var data;
    try { data = JSON.parse(raw); } catch (e) { return null; }
    if (!data || typeof data !== 'object' || data.v !== STORAGE_VERSION) return null;
    if (validateCard(data.card).length !== 0) return null;
    if (!Array.isArray(data.marked)) return null;
    var seen = {};
    for (var k = 0; k < data.marked.length; k++) {
      var i = data.marked[k];
      if (!Number.isInteger(i) || i < 0 || i >= SIZE * SIZE || seen[i]) return null;
      seen[i] = true;
    }
    seen[FREE_INDEX] = true;
    var marked = Object.keys(seen).map(Number).sort(function (a, b) { return a - b; });
    return { card: data.card, marked: marked };
  }

  /** Obtém o sessionStorage se estiver disponível e gravável; caso contrário, null. */
  function getSessionStorage() {
    try {
      var s = root.sessionStorage;
      if (!s) return null;
      var probe = STORAGE_KEY + ':teste';
      s.setItem(probe, '1');
      s.removeItem(probe);
      return s;
    } catch (e) {
      return null;
    }
  }

  function loadState(storage) {
    if (!storage) return null;
    try {
      var state = parseState(storage.getItem(STORAGE_KEY));
      if (!state) storage.removeItem(STORAGE_KEY);
      return state;
    } catch (e) {
      return null;
    }
  }

  /** Grava o estado; falhas (cota, modo privado) são ignoradas sem afetar o jogo. */
  function saveState(storage, card, markedList) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeState(card, markedList));
      return true;
    } catch (e) {
      return false;
    }
  }

  var core = {
    SIZE: SIZE,
    FREE: FREE,
    FREE_ROW: FREE_ROW,
    FREE_COL: FREE_COL,
    FREE_INDEX: FREE_INDEX,
    COLUMNS: COLUMNS,
    randomInt: randomInt,
    shuffle: shuffle,
    pickNumbers: pickNumbers,
    generateCard: generateCard,
    generateDifferentCard: generateDifferentCard,
    cardSignature: cardSignature,
    validateCard: validateCard,
    createMarks: createMarks,
    STORAGE_KEY: STORAGE_KEY,
    serializeState: serializeState,
    parseState: parseState,
    getSessionStorage: getSessionStorage,
    loadState: loadState,
    saveState: saveState
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = core;
  }
  root.BingoAI = core;

  /* ------------------------------------------------------------------ *
   * 2. Interface
   * ------------------------------------------------------------------ */

  if (typeof document === 'undefined') return;

  var CHECK_ICON =
    '<svg class="cell__check" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<circle cx="12" cy="12" r="11"/><path d="M6.5 12.5l3.5 3.5 7.5-8"/></svg>';
  var STAR_ICON =
    '<svg class="cell__star" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/></svg>';

  function init() {
    var board = document.getElementById('board');
    var status = document.getElementById('status');
    var dialog = document.getElementById('confirm');
    var dialogTitle = document.getElementById('confirm-title');
    var dialogText = document.getElementById('confirm-text');
    var dialogOk = document.getElementById('confirm-ok');
    var dialogCancel = document.getElementById('confirm-cancel');
    var btnClear = document.getElementById('btn-clear');
    var btnNew = document.getElementById('btn-new');

    var storage = getSessionStorage();
    var saved = loadState(storage);
    var card = saved ? saved.card : generateCard();
    var marks = createMarks(saved ? saved.marked : []);

    function persist() { saveState(storage, card, marks.list()); }
    if (!saved) persist();
    var buttons = [];

    function announce(text) {
      status.textContent = '';
      // Pequeno atraso para que leitores de tela anunciem mensagens repetidas.
      setTimeout(function () { status.textContent = text; }, 50);
    }

    function render() {
      board.textContent = '';
      buttons = [];
      for (var r = 0; r < SIZE; r++) {
        var tr = document.createElement('tr');
        for (var c = 0; c < SIZE; c++) {
          var td = document.createElement('td');
          var index = r * SIZE + c;
          var value = card[r][c];
          if (value === FREE) {
            var free = document.createElement('div');
            free.className = 'cell cell--free is-marked';
            free.setAttribute('role', 'img');
            free.setAttribute('aria-label', 'Espaço livre, sempre marcado');
            free.dataset.index = String(index);
            free.innerHTML = STAR_ICON + '<span class="cell__free-label" aria-hidden="true">Livre</span>';
            td.appendChild(free);
          } else {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'cell cell--' + COLUMNS[c].letter.toLowerCase();
            btn.dataset.index = String(index);
            btn.dataset.row = String(r);
            btn.dataset.col = String(c);
            btn.setAttribute('aria-label', COLUMNS[c].letter + ' ' + value);
            btn.innerHTML = '<span class="cell__num">' + value + '</span>' + CHECK_ICON;
            td.appendChild(btn);
            buttons[index] = btn;
          }
          tr.appendChild(td);
        }
        board.appendChild(tr);
      }
      syncMarks();
    }

    function syncMarks() {
      buttons.forEach(function (btn, i) {
        if (!btn) return;
        var on = marks.isMarked(i);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.classList.toggle('is-marked', on);
      });
    }

    function onCellClick(event) {
      var btn = event.target.closest('button.cell');
      if (!btn || !board.contains(btn)) return;
      var i = Number(btn.dataset.index);
      var on = marks.toggle(i);
      persist();
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.classList.toggle('is-marked', on);
      btn.classList.remove('is-animating');
      // Força reflow para reiniciar a animação.
      void btn.offsetWidth;
      btn.classList.add('is-animating');
    }

    /* Navegação por setas entre as células (além do Tab). */
    function onBoardKeydown(event) {
      var btn = event.target.closest('button.cell');
      if (!btn) return;
      var r = Number(btn.dataset.row);
      var c = Number(btn.dataset.col);
      var dr = 0;
      var dc = 0;
      switch (event.key) {
        case 'ArrowUp': dr = -1; break;
        case 'ArrowDown': dr = 1; break;
        case 'ArrowLeft': dc = -1; break;
        case 'ArrowRight': dc = 1; break;
        default: return;
      }
      event.preventDefault();
      var nr = r + dr;
      var nc = c + dc;
      // Pula o espaço livre, que não é interativo.
      if (nr === FREE_ROW && nc === FREE_COL) { nr += dr; nc += dc; }
      if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE) return;
      var target = buttons[nr * SIZE + nc];
      if (target) target.focus();
    }

    /* Confirmação acessível com <dialog> nativo (com alternativa para navegadores antigos). */
    var pending = null;
    var returnFocus = null;

    function confirmAction(opts) {
      dialogTitle.textContent = opts.title;
      dialogText.textContent = opts.text;
      dialogOk.textContent = opts.confirmLabel;
      pending = opts.onConfirm;
      returnFocus = document.activeElement;
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else if (root.confirm(opts.title + '\n\n' + opts.text)) {
        runPending();
        return;
      } else {
        pending = null;
        return;
      }
      dialogCancel.focus();
    }

    function runPending() {
      var fn = pending;
      pending = null;
      if (fn) fn();
    }

    /* Fecha o diálogo; ao confirmar, executa a ação imediatamente (de forma síncrona). */
    function closeDialog(confirmed) {
      var fn = confirmed ? pending : null;
      pending = null;
      if (dialog.open) dialog.close();
      if (fn) fn();
    }

    // Fechamento por Esc ou qualquer outro meio equivale a cancelar.
    dialog.addEventListener('close', function () {
      pending = null;
      if (returnFocus && typeof returnFocus.focus === 'function') returnFocus.focus();
    });
    dialogOk.addEventListener('click', function () { closeDialog(true); });
    dialogCancel.addEventListener('click', function () { closeDialog(false); });
    // Clique fora da caixa (no backdrop) cancela.
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog) closeDialog(false);
    });

    btnClear.addEventListener('click', function () {
      confirmAction({
        title: 'Limpar cartela?',
        text: 'Todas as marcações serão removidas. Os números da cartela continuam os mesmos.',
        confirmLabel: 'Limpar',
        onConfirm: function () {
          marks.clear();
          persist();
          syncMarks();
          announce('Cartela limpa. Os números foram mantidos.');
        }
      });
    });

    btnNew.addEventListener('click', function () {
      confirmAction({
        title: 'Gerar nova cartela?',
        text: 'A cartela atual e suas marcações serão substituídas por uma nova combinação.',
        confirmLabel: 'Gerar nova',
        onConfirm: function () {
          card = generateDifferentCard(card);
          marks.clear();
          persist();
          render();
          board.classList.remove('is-new');
          void board.offsetWidth;
          board.classList.add('is-new');
          announce('Nova cartela gerada.');
        }
      });
    });

    board.addEventListener('click', onCellClick);
    board.addEventListener('keydown', onBoardKeydown);
    board.addEventListener('animationend', function (event) {
      event.target.classList.remove('is-animating');
    });

    render();

    // Ganchos para testes de navegador (somente leitura).
    root.BingoAI.debug = {
      getCard: function () { return card.map(function (row) { return row.slice(); }); },
      getMarked: function () { return marks.list(); }
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
