const DEFAULT_ROSTER = [
  '#19 Maudu',
  '#26 Margot',
  '#27 Auden',
  '#33 Cyrus',
  '#35 Chapel',
  '#38 Nicolas',
  '#41 August',
  '#44 Theodore',
  '#46 John'
];

let roster = [];
let oppGoals = 0;
let pointer = 0;
let shiftNumber = 1;
let currentLine = [];
let history = [];
let shiftGoalsByShift = new Map();
let skatersCount = 4;

function initFromStorage() {
  const rawRoster = typeof localStorage !== 'undefined' ? localStorage.getItem('hockeyRoster') : null;
  const saved = rawRoster ? JSON.parse(rawRoster) : null;
  roster = Array.isArray(saved)
    ? saved.map(p => typeof p === 'string'
        ? { name: p, goals: 0, plusMinus: 0 }
        : { name: p.name, goals: p.goals || 0, plusMinus: p.plusMinus || 0 })
    : DEFAULT_ROSTER.map(name => ({ name, goals: 0, plusMinus: 0 }));

  const rawOpp = typeof localStorage !== 'undefined' ? localStorage.getItem('hockeyOppGoals') : null;
  oppGoals = parseInt(rawOpp) || 0;
  pointer = 0;
  shiftNumber = 1;
  currentLine = [];
  history = [];
  shiftGoalsByShift = new Map();
  skatersCount = 4;
  syncCurrentLine();
}

function getCurrentShiftGoals() {
  if (!shiftGoalsByShift.has(shiftNumber)) {
    shiftGoalsByShift.set(shiftNumber, new Map());
  }
  return shiftGoalsByShift.get(shiftNumber);
}

function save() {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem('hockeyRoster', JSON.stringify(roster));
  localStorage.setItem('hockeyOppGoals', oppGoals.toString());
}

function getSlice(start, count) {
  if (roster.length === 0) return [];
  const result = [];
  const limit = Math.min(count, roster.length);
  for (let i = 0; i < limit; i++) {
    result.push(roster[(start + i) % roster.length]);
  }
  return result;
}

function getSkatersCount() {
  if (typeof document !== 'undefined') {
    const el = document.getElementById('skatersCount');
    if (el) skatersCount = parseInt(el.value);
  }
  return skatersCount;
}

function setSkatersCount(count) {
  skatersCount = count;
  if (typeof document !== 'undefined') {
    const el = document.getElementById('skatersCount');
    if (el) el.value = String(count);
  }
  handleCountChange();
}

function syncCurrentLine() {
  currentLine = getSlice(pointer, getSkatersCount());
}

function recordHistory() {
  history.push({ line: [...currentLine], pointer: pointer, shiftNumber: shiftNumber });
}

function handleCountChange() {
  syncCurrentLine();
  render();
}

function scorePlayerGoal(player) {
  player.goals++;
  const sGoalsMap = getCurrentShiftGoals();
  sGoalsMap.set(player, (sGoalsMap.get(player) || 0) + 1);
  currentLine.forEach(p => { p.plusMinus++; });
  save();
  render();
}

function removePlayerGoal(player) {
  const sGoalsMap = getCurrentShiftGoals();
  const sGoals = sGoalsMap.get(player) || 0;
  if (player.goals <= 0 || sGoals <= 0) return;
  player.goals--;
  sGoalsMap.set(player, sGoals - 1);
  currentLine.forEach(p => { p.plusMinus--; });
  save();
  render();
}

function adjustPlayerGoal(index, delta) {
  if (roster[index].goals + delta >= 0) {
    roster[index].goals += delta;
    save();
    render();
  }
}

function adjustPlayerPlusMinus(index, delta) {
  roster[index].plusMinus += delta;
  save();
  render();
}

function changeOppScore(delta) {
  if (oppGoals + delta >= 0) {
    oppGoals += delta;
    currentLine.forEach(p => { p.plusMinus -= delta; });
    save();
    render();
  }
}

function resetGame() {
  if (!confirm('Start a new game? This resets all goals and +/- to 0 and returns to Shift #1.')) return;
  roster.forEach(p => { p.goals = 0; p.plusMinus = 0; });
  oppGoals = 0;
  pointer = 0;
  shiftNumber = 1;
  history = [];
  shiftGoalsByShift.clear();
  syncCurrentLine();
  save();
  render();
}

function addPlayer(nameArg) {
  let name = '';
  let input = null;
  if (typeof nameArg === 'string') {
    name = nameArg.trim();
  } else if (typeof document !== 'undefined') {
    input = document.getElementById('playerName');
    name = input ? input.value.trim() : '';
  }
  if (name) {
    roster.push({ name: name, goals: 0, plusMinus: 0 });
    if (input) input.value = '';
    if (currentLine.length < getSkatersCount()) syncCurrentLine();
    save();
    render();
  }
}

function startEditPlayer(index, nameSpan) {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'edit-name-input';
  input.value = roster[index].name;

  let finished = false;
  const finishEdit = (commit) => {
    if (finished) return;
    finished = true;
    const updatedName = input.value.trim();
    if (commit && updatedName) {
      roster[index].name = updatedName;
      save();
    }
    render();
  };

  input.onkeydown = (e) => {
    if (e.key === 'Enter') finishEdit(true);
    if (e.key === 'Escape') finishEdit(false);
  };
  input.onblur = () => finishEdit(true);

  nameSpan.replaceWith(input);
  input.focus();
  input.select();
}

function removePlayer(index) {
  const removed = roster[index];
  roster.splice(index, 1);
  if (pointer >= roster.length) pointer = 0;
  if (currentLine.includes(removed)) syncCurrentLine();
  save();
  render();
}

function randomizeRoster() {
  if (roster.length < 2) return;
  recordHistory();
  for (let i = roster.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [roster[i], roster[j]] = [roster[j], roster[i]];
  }
  pointer = 0;
  shiftGoalsByShift.clear();
  syncCurrentLine();
  save();
  render();
}

function nextShift() {
  if (roster.length === 0) return;
  recordHistory();
  const count = getSkatersCount();
  pointer = (pointer + count) % roster.length;
  shiftNumber++;
  syncCurrentLine();
  render();
}

function prevShift() {
  if (history.length === 0) return;
  const previous = history.pop();
  currentLine = previous.line;
  pointer = previous.pointer;
  shiftNumber = previous.shiftNumber;
  render();
}

function formatPlusMinus(val) {
  return val > 0 ? '+' + val : val.toString();
}

function formatStatsExport(format) {
  const usTotal = roster.reduce((sum, p) => sum + p.goals, 0);
  const dateStr = new Date().toLocaleDateString();

  if (format === 'sheets') {
    const lines = [
      'Game Summary (' + dateStr + ')',
      'Mite Gold\t' + usTotal + '\tOpponent\t' + oppGoals,
      '',
      'Player\tGoals\t+/-'
    ];
    roster.forEach(p => {
      lines.push(p.name + '\t' + p.goals + '\t' + formatPlusMinus(p.plusMinus));
    });
    return lines.join('\n');
  }

  const lines = [
    '### 🏒 Game Summary (' + dateStr + ')',
    '**Final Score:** Mite Gold **' + usTotal + '** - Opponent **' + oppGoals + '**',
    '',
    '| Player | Goals | +/- |',
    '| :--- | :---: | :---: |'
  ];
  roster.forEach(p => {
    lines.push('| ' + p.name + ' | ' + p.goals + ' | ' + formatPlusMinus(p.plusMinus) + ' |');
  });
  return lines.join('\n');
}

function exportStats(format, btnElement) {
  copyText(formatStatsExport(format), btnElement);
}

function copyText(text, btnElement) {
  const originalText = btnElement.innerText;
  const confirmCopy = () => {
    btnElement.innerText = '✅ Copied!';
    setTimeout(() => { btnElement.innerText = originalText; }, 1800);
  };

  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(confirmCopy).catch(() => fallbackCopy(text, confirmCopy));
  } else {
    fallbackCopy(text, confirmCopy);
  }
}

function fallbackCopy(text, callback) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
  callback();
}

function render() {
  if (typeof document === 'undefined') return;
  const count = getSkatersCount();
  document.getElementById('usScore').innerText = roster.reduce((sum, p) => sum + p.goals, 0);
  document.getElementById('oppScore').innerText = oppGoals;
  document.getElementById('shiftNum').innerText = shiftNumber;
  document.getElementById('rosterCount').innerText = roster.length;
  document.getElementById('prevBtn').disabled = history.length === 0;

  const onIceContainer = document.getElementById('onIce');
  onIceContainer.innerHTML = '';
  currentLine.forEach(player => {
    const badge = document.createElement('div');
    badge.className = 'player-badge';
    badge.onclick = () => scorePlayerGoal(player);

    const nameSpan = document.createElement('span');
    nameSpan.innerText = player.name;
    badge.appendChild(nameSpan);

    const sGoals = getCurrentShiftGoals().get(player) || 0;
    if (sGoals > 0) {
      const goalControls = document.createElement('div');
      goalControls.className = 'goal-controls';

      const pill = document.createElement('span');
      pill.className = 'goal-pill';
      pill.innerText = '🚨 ' + sGoals;

      const undoBtn = document.createElement('button');
      undoBtn.type = 'button';
      undoBtn.className = 'goal-undo-btn';
      undoBtn.title = 'Remove goal on this shift';
      undoBtn.innerText = '−';
      undoBtn.onclick = (e) => {
        e.stopPropagation();
        removePlayerGoal(player);
      };

      goalControls.append(pill, undoBtn);
      badge.appendChild(goalControls);
    }
    onIceContainer.appendChild(badge);
  });

  const upNextContainer = document.getElementById('upNext');
  upNextContainer.innerHTML = '';
  const nextStart = (pointer + count) % (roster.length || 1);
  getSlice(nextStart, count).forEach(player => {
    const div = document.createElement('div');
    div.className = 'next-badge';
    div.innerText = player.name;
    upNextContainer.appendChild(div);
  });

  const rosterContainer = document.getElementById('rosterList');
  rosterContainer.innerHTML = '';
  roster.forEach((player, i) => {
    const row = document.createElement('div');
    row.className = 'roster-item';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'player-name';
    nameSpan.title = 'Tap to edit name';
    nameSpan.innerText = player.name;
    nameSpan.onclick = () => startEditPlayer(i, nameSpan);
    row.appendChild(nameSpan);

    const rightDiv = document.createElement('div');
    rightDiv.className = 'roster-right';

    const goalGroup = document.createElement('div');
    goalGroup.className = 'stat-group';

    const gMinus = document.createElement('button');
    gMinus.className = 'btn-mini';
    gMinus.innerText = '-';
    gMinus.disabled = player.goals === 0;
    gMinus.onclick = () => adjustPlayerGoal(i, -1);

    const gLabel = document.createElement('span');
    gLabel.className = 'stat-label stat-goals';
    gLabel.innerText = 'G: ' + player.goals;

    const gPlus = document.createElement('button');
    gPlus.className = 'btn-mini';
    gPlus.innerText = '+';
    gPlus.onclick = () => adjustPlayerGoal(i, 1);

    goalGroup.append(gMinus, gLabel, gPlus);
    rightDiv.appendChild(goalGroup);

    const pmGroup = document.createElement('div');
    pmGroup.className = 'stat-group';

    const pmMinus = document.createElement('button');
    pmMinus.className = 'btn-mini';
    pmMinus.innerText = '-';
    pmMinus.onclick = () => adjustPlayerPlusMinus(i, -1);

    const pmLabel = document.createElement('span');
    const pmClass = player.plusMinus > 0 ? 'stat-plus' : (player.plusMinus < 0 ? 'stat-minus' : 'stat-even');
    pmLabel.className = 'stat-label ' + pmClass;
    pmLabel.innerText = formatPlusMinus(player.plusMinus);

    const pmPlus = document.createElement('button');
    pmPlus.className = 'btn-mini';
    pmPlus.innerText = '+';
    pmPlus.onclick = () => adjustPlayerPlusMinus(i, 1);

    pmGroup.append(pmMinus, pmLabel, pmPlus);
    rightDiv.appendChild(pmGroup);

    const remBtn = document.createElement('button');
    remBtn.className = 'remove-btn';
    remBtn.innerText = '✕';
    remBtn.title = 'Remove player';
    remBtn.onclick = () => removePlayer(i);
    rightDiv.appendChild(remBtn);

    row.appendChild(rightDiv);
    rosterContainer.appendChild(row);
  });
}

if (typeof document !== 'undefined') {
  initFromStorage();
  render();
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    initFromStorage,
    getState: () => ({ roster, oppGoals, pointer, shiftNumber, currentLine, history, shiftGoalsByShift, skatersCount }),
    getCurrentShiftGoals,
    save,
    getSlice,
    syncCurrentLine,
    getSkatersCount,
    setSkatersCount,
    handleCountChange,
    scorePlayerGoal,
    removePlayerGoal,
    adjustPlayerGoal,
    adjustPlayerPlusMinus,
    changeOppScore,
    resetGame,
    addPlayer,
    removePlayer,
    randomizeRoster,
    nextShift,
    prevShift,
    formatPlusMinus,
    formatStatsExport
  };
}
