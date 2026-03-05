/**
 * Connect Four — game.js
 * ========================
 * Single-file game logic + rendering.
 *
 * Structure:
 *   CONSTANTS         – board dimensions, player tokens
 *   STATE             – mutable game state object
 *   BOARD LOGIC       – pure functions (no DOM)
 *   AI ENGINE         – minimax + alpha-beta + heuristics
 *   AUDIO             – Web Audio sound effects
 *   RENDERING         – DOM manipulation
 *   EVENT WIRING      – button/click listeners
 *   INIT              – startup
 */

'use strict';

/* ============================================================
   CONSTANTS
   ============================================================ */
const ROWS    = 6;
const COLS    = 7;
const HUMAN   = 1;   // Blue
const COMP    = 2;   // Red
const EMPTY   = 0;

// Column-order for move ordering (centre-out improves pruning)
const COL_ORDER = [3, 2, 4, 1, 5, 0, 6];

/* ============================================================
   STATE
   ============================================================ */
const state = {
  board:       null,   // 2-D array [row][col]  (row 0 = top)
  current:     HUMAN,
  gameOver:    false,
  history:     [],     // [{row, col, player}] for undo
  aiDepth:     4,
  locked:      false,  // true while AI is thinking
};

/* ============================================================
   BOARD LOGIC  (pure – no DOM)
   ============================================================ */

/** Create a fresh empty board. */
function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(EMPTY));
}

/** Deep-copy a board (used by minimax). */
function cloneBoard(b) {
  return b.map(row => row.slice());
}

/**
 * Return the lowest empty row in `col`, or -1 if full.
 */
function getDropRow(board, col) {
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r][col] === EMPTY) return r;
  }
  return -1;
}

/**
 * Drop a disc into `col` for `player`.
 * Returns the row it landed in, or -1 if the column is full.
 */
function dropDisc(board, col, player) {
  const row = getDropRow(board, col);
  if (row === -1) return -1;
  board[row][col] = player;
  return row;
}

/** Undo the last placed disc at (row, col). */
function undoDisc(board, row, col) {
  board[row][col] = EMPTY;
}

/**
 * Check whether `player` has 4 in a row anywhere on the board.
 * Returns an array of [r,c] pairs for the winning cells, or null.
 */
function findWin(board, player) {
  const directions = [[0,1],[1,0],[1,1],[1,-1]];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (board[r][c] !== player) continue;
      for (const [dr, dc] of directions) {
        const cells = [[r, c]];
        for (let k = 1; k < 4; k++) {
          const nr = r + dr*k, nc = c + dc*k;
          if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) break;
          if (board[nr][nc] !== player) break;
          cells.push([nr, nc]);
        }
        if (cells.length === 4) return cells;
      }
    }
  }
  return null;
}

/** True when no empty cells remain. */
function isBoardFull(board) {
  return board[0].every(cell => cell !== EMPTY);
}

/* ============================================================
   AI ENGINE  – Minimax + Alpha-Beta + Heuristics
   ============================================================

   How it works:
   -------------
   1. The AI uses MINIMAX with ALPHA-BETA PRUNING.
      – Minimax explores the game tree to a configurable depth.
      – Alpha-beta cuts branches that cannot affect the result,
        dramatically reducing nodes evaluated.

   2. MOVE ORDERING: columns are tried centre-first (COL_ORDER).
      Centre columns tend to be stronger; evaluating them first
      produces tighter alpha/beta bounds → more pruning.

   3. TERMINAL / DEPTH-LIMIT nodes are scored by HEURISTIC:
      scoreBoard() sums over every window of 4 consecutive cells
      (horizontal, vertical, diagonal) and assigns:
        +100  for each open 3-in-a-row for COMP
        +10   for each open 2-in-a-row for COMP
        +4    for each centre cell held by COMP
        −120  for each open 3-in-a-row for HUMAN   (block)
        −10   for each open 2-in-a-row for HUMAN
      Actual wins/losses receive ±10 000 000 (effectively infinity).

   4. DEPTH is configurable (3-6). Depth 4 plays well and stays
      under ~80 ms on modern hardware. Depth 6 can take 1-3 s.
============================================================ */

/**
 * Score a window of 4 cells for `player` vs `opp`.
 * Returns a numeric score contribution.
 */
function scoreWindow(window, player, opp) {
  const pc = window.filter(v => v === player).length;
  const ec = window.filter(v => v === EMPTY).length;
  const oc = window.filter(v => v === opp).length;

  if (pc === 4)          return  1_000_000;
  if (pc === 3 && ec===1) return  100;
  if (pc === 2 && ec===2) return  10;
  if (oc === 3 && ec===1) return -120;   // must block
  if (oc === 2 && ec===2) return -10;
  return 0;
}

/**
 * Static evaluation of board from COMP's perspective.
 * Higher = better for COMP.
 */
function scoreBoard(board) {
  let score = 0;
  const opp = HUMAN;

  // Centre column preference
  for (let r = 0; r < ROWS; r++) {
    if (board[r][3] === COMP)  score += 4;
    if (board[r][3] === HUMAN) score -= 4;
  }

  // Horizontal windows
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c <= COLS - 4; c++) {
      const w = [board[r][c], board[r][c+1], board[r][c+2], board[r][c+3]];
      score += scoreWindow(w, COMP, opp);
    }
  }

  // Vertical windows
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r <= ROWS - 4; r++) {
      const w = [board[r][c], board[r+1][c], board[r+2][c], board[r+3][c]];
      score += scoreWindow(w, COMP, opp);
    }
  }

  // Diagonal ↘
  for (let r = 0; r <= ROWS - 4; r++) {
    for (let c = 0; c <= COLS - 4; c++) {
      const w = [board[r][c], board[r+1][c+1], board[r+2][c+2], board[r+3][c+3]];
      score += scoreWindow(w, COMP, opp);
    }
  }

  // Diagonal ↗
  for (let r = 3; r < ROWS; r++) {
    for (let c = 0; c <= COLS - 4; c++) {
      const w = [board[r][c], board[r-1][c+1], board[r-2][c+2], board[r-3][c+3]];
      score += scoreWindow(w, COMP, opp);
    }
  }

  return score;
}

/**
 * Minimax with alpha-beta pruning.
 *
 * @param {number[][]} board  – current board (mutated in place, restored after)
 * @param {number}     depth  – remaining search depth
 * @param {number}     alpha  – best already explored for maximiser
 * @param {number}     beta   – best already explored for minimiser
 * @param {boolean}    isMax  – true → COMP's turn (maximising)
 * @returns {[number, number]} [score, bestCol]
 */
function minimax(board, depth, alpha, beta, isMax) {
  // Check terminal states
  if (findWin(board, COMP))  return [ 10_000_000 + depth, -1];
  if (findWin(board, HUMAN)) return [-10_000_000 - depth, -1];
  if (isBoardFull(board))    return [0, -1];
  if (depth === 0)           return [scoreBoard(board), -1];

  const player = isMax ? COMP : HUMAN;
  let bestCol   = COL_ORDER.find(c => getDropRow(board, c) !== -1);
  let bestScore = isMax ? -Infinity : +Infinity;

  for (const col of COL_ORDER) {
    const row = getDropRow(board, col);
    if (row === -1) continue;                    // column full

    board[row][col] = player;                    // make move
    const [score] = minimax(board, depth - 1, alpha, beta, !isMax);
    board[row][col] = EMPTY;                     // undo move

    if (isMax) {
      if (score > bestScore) { bestScore = score; bestCol = col; }
      alpha = Math.max(alpha, score);
    } else {
      if (score < bestScore) { bestScore = score; bestCol = col; }
      beta = Math.min(beta, score);
    }

    if (beta <= alpha) break;                    // prune
  }

  return [bestScore, bestCol];
}

/**
 * Pick the best column for COMP given the current board.
 * Runs synchronously (called inside setTimeout for UI responsiveness).
 */
function getBestMove(board, depth) {
  const [, col] = minimax(cloneBoard(board), depth, -Infinity, +Infinity, true);
  return col;
}

/* ============================================================
   AUDIO  – Web Audio API, no external files
   ============================================================ */

let audioCtx = null;

function getAudioCtx() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
    audioCtx = new Ctx();
  }
  return audioCtx;
}

/**
 * Play a simple tone burst.
 * @param {number} freq      – frequency in Hz
 * @param {number} duration  – seconds
 * @param {string} type      – OscillatorNode.type
 * @param {number} gainPeak  – peak gain (0-1)
 */
function playTone(freq, duration, type = 'sine', gainPeak = 0.3) {
  try {
    const ctx  = getAudioCtx();
    const osc  = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(gainPeak, ctx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + duration);
  } catch (_) { /* audio not supported – silently ignore */ }
}

function soundDrop()  { playTone(260, 0.12, 'triangle', 0.25); }
function soundWin()   {
  [523, 659, 784, 1047].forEach((f, i) =>
    setTimeout(() => playTone(f, 0.22, 'sine', 0.3), i * 120));
}
function soundDraw()  { playTone(200, 0.5, 'sawtooth', 0.15); }
function soundUndo()  { playTone(320, 0.1, 'square',   0.12); }

/* ============================================================
   RENDERING
   ============================================================ */

const elBoard     = document.getElementById('board');
const elArrows    = document.getElementById('column-arrows');
const elTurn      = document.getElementById('turn-indicator');
const elThinking  = document.getElementById('thinking-indicator');
const elCoinOverlay = document.getElementById('coin-overlay');
const elWinMsg    = document.getElementById('win-message');
const elBtnNew    = document.getElementById('btn-new-game');
const elBtnUndo   = document.getElementById('btn-undo');
const elBtnAgain  = document.getElementById('btn-play-again');
const elDepthSel  = document.getElementById('ai-depth');

/** Build the static board grid and column-arrow row on first load. */
function buildBoardDOM() {
  // ---- Column arrows ----
  elArrows.innerHTML = '';
  for (let c = 0; c < COLS; c++) {
    const arrow = document.createElement('div');
    arrow.className = 'col-arrow';
    arrow.textContent = '▼';
    arrow.dataset.col = c;
    arrow.addEventListener('click', () => handleHumanMove(c));
    elArrows.appendChild(arrow);
  }

  // ---- Cells ----
  elBoard.innerHTML = '';
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.dataset.row = r;
      cell.dataset.col = c;
      cell.addEventListener('click', () => handleHumanMove(c));
      elBoard.appendChild(cell);
    }
  }
}

/** Sync all cell DOM elements with board state. */
function renderBoard(winCells = null) {
  const winSet = new Set(winCells ? winCells.map(([r,c]) => r*COLS+c) : []);

  elBoard.querySelectorAll('.cell').forEach(cell => {
    const r = +cell.dataset.row;
    const c = +cell.dataset.col;
    const v = state.board[r][c];
    cell.className = 'cell';
    if (v === HUMAN) cell.classList.add('blue');
    if (v === COMP)  cell.classList.add('red');
    if (winSet.has(r*COLS + c)) cell.classList.add('win');
  });

  // Update arrow disabled state
  elArrows.querySelectorAll('.col-arrow').forEach(arrow => {
    const c = +arrow.dataset.col;
    if (state.locked || state.gameOver || getDropRow(state.board, c) === -1) {
      arrow.classList.add('disabled');
    } else {
      arrow.classList.remove('disabled');
    }
  });
}

/** Update the turn-indicator text and colour. */
function renderStatus() {
  if (state.gameOver) return;        // handled by showCoin / renderBoard
  if (state.current === HUMAN) {
    elTurn.textContent = 'Your turn (Blue)';
    elTurn.className = 'human-turn';
    elThinking.classList.add('hidden');
    elTurn.classList.remove('hidden');
  } else {
    elTurn.textContent = 'Computer (Red)';
    elTurn.className = 'computer-turn';
    elThinking.classList.remove('hidden');
    elTurn.classList.add('hidden');
  }
}

/** Show the coin reward overlay when the game ends. */
function showCoinOverlay(winner) {
  elCoinOverlay.classList.remove('hidden');

  if (winner === HUMAN) {
    elWinMsg.textContent  = '🎉 Blue wins — coin awarded!';
    elWinMsg.className    = 'blue-wins';
    soundWin();
  } else if (winner === COMP) {
    elWinMsg.textContent  = 'Red wins — coin awarded!';
    elWinMsg.className    = 'red-wins';
    soundWin();
  } else {
    // Draw – no coin
    elWinMsg.textContent  = "It's a Draw!";
    elWinMsg.className    = 'draw-msg';
    // Hide the coin for draw
    document.getElementById('coin').style.display = 'none';
    soundDraw();
  }
}

/* ============================================================
   GAME FLOW
   ============================================================ */

/** Reset everything and start a new game. */
function newGame() {
  state.board    = createBoard();
  state.current  = HUMAN;
  state.gameOver = false;
  state.history  = [];
  state.locked   = false;
  state.aiDepth  = parseInt(elDepthSel.value, 10);

  // Reset coin overlay
  elCoinOverlay.classList.add('hidden');
  document.getElementById('coin').style.display = '';

  // Re-enable status
  elTurn.classList.remove('hidden');
  elThinking.classList.add('hidden');
  elTurn.className = 'human-turn';

  renderBoard();
  renderStatus();
}

/**
 * Handle a human move in `col`.
 * Guards against: game over, locked (AI thinking), full column.
 */
function handleHumanMove(col) {
  if (state.locked || state.gameOver) return;
  if (state.current !== HUMAN) return;

  const row = getDropRow(state.board, col);
  if (row === -1) return;                          // column full

  // Place disc
  state.board[row][col] = HUMAN;
  state.history.push({ row, col, player: HUMAN });
  soundDrop();

  const winCells = findWin(state.board, HUMAN);
  if (winCells) {
    state.gameOver = true;
    renderBoard(winCells);
    setTimeout(() => showCoinOverlay(HUMAN), 600);
    return;
  }

  if (isBoardFull(state.board)) {
    state.gameOver = true;
    renderBoard();
    setTimeout(() => showCoinOverlay(null), 400);
    return;
  }

  // Hand off to computer
  state.current = COMP;
  state.locked  = true;
  renderBoard();
  renderStatus();

  // Give browser a frame to paint the "thinking" indicator
  setTimeout(runComputerMove, 60);
}

/** Execute the AI move (called after a small timeout for UI responsiveness). */
function runComputerMove() {
  const col = getBestMove(state.board, state.aiDepth);

  const row = getDropRow(state.board, col);
  state.board[row][col] = COMP;
  state.history.push({ row, col, player: COMP });
  soundDrop();

  const winCells = findWin(state.board, COMP);
  if (winCells) {
    state.gameOver = true;
    state.locked   = false;
    renderBoard(winCells);
    setTimeout(() => showCoinOverlay(COMP), 600);
    return;
  }

  if (isBoardFull(state.board)) {
    state.gameOver = true;
    state.locked   = false;
    renderBoard();
    setTimeout(() => showCoinOverlay(null), 400);
    return;
  }

  state.current = HUMAN;
  state.locked  = false;
  renderBoard();
  renderStatus();
}

/**
 * Undo the last human move AND the computer's reply (if any).
 * Only works if it's currently the human's turn.
 */
function undoMove() {
  if (state.locked || state.gameOver) return;
  if (state.current !== HUMAN) return;
  if (state.history.length === 0) return;

  // Undo computer move (if it exists)
  if (state.history.length >= 2 &&
      state.history[state.history.length - 1].player === COMP) {
    const last = state.history.pop();
    state.board[last.row][last.col] = EMPTY;
  }

  // Undo human move
  if (state.history.length > 0 &&
      state.history[state.history.length - 1].player === HUMAN) {
    const last = state.history.pop();
    state.board[last.row][last.col] = EMPTY;
  }

  soundUndo();
  renderBoard();
  renderStatus();
}

/* ============================================================
   EVENT WIRING
   ============================================================ */

elBtnNew.addEventListener('click', newGame);
elBtnUndo.addEventListener('click', undoMove);
elBtnAgain.addEventListener('click', newGame);

elDepthSel.addEventListener('change', () => {
  state.aiDepth = parseInt(elDepthSel.value, 10);
});

/* ============================================================
   INIT
   ============================================================ */

buildBoardDOM();
newGame();
