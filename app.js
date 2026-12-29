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

const scoreBoard = {
  usGoals: 0,
  oppGoals: 0,
  init(rawUs, rawOpp, fallbackUsGoals = 0) {
    this.usGoals = rawUs !== null ? (parseInt(rawUs) || 0) : fallbackUsGoals;
    this.oppGoals = parseInt(rawOpp) || 0;
  },
  save() {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem('hockeyUsGoals', this.usGoals.toString());
    localStorage.setItem('hockeyOppGoals', this.oppGoals.toString());
  },
  reset() {
    this.usGoals = 0;
    this.oppGoals = 0;
  },
  addUsGoal(delta) {
    this.usGoals = Math.max(0, this.usGoals + delta);
  },
  addOppGoal(delta) {
    if (this.oppGoals + delta < 0) return false;
    this.oppGoals += delta;
    return true;
  },
  getScore() {
    return { usGoals: this.usGoals, oppGoals: this.oppGoals };
  }
};

// TODO: Derive player stats (goals, assists, plusMinus) directly from scoreSheet + shiftLineByShift
// as the single source of truth instead of tracking duplicate totals on roster player objects.
const scoreSheet = {
  shiftGoalsByShift: new Map(),
  shiftAssistsByShift: new Map(),
  shiftGaByShift: new Map(),
  shiftGoalTimesByShift: new Map(),
  shiftAssistTimesByShift: new Map(),
  shiftGaTimesByShift: new Map(),
  shiftUnattributedGoalTimesByShift: new Map(),
  clear() {
    this.shiftGoalsByShift.clear();
    this.shiftAssistsByShift.clear();
    this.shiftGaByShift.clear();
    this.shiftGoalTimesByShift.clear();
    this.shiftAssistTimesByShift.clear();
    this.shiftGaTimesByShift.clear();
    this.shiftUnattributedGoalTimesByShift.clear();
  },
  getShiftMap(map, shiftNum) {
    if (!map.has(shiftNum)) map.set(shiftNum, new Map());
    return map.get(shiftNum);
  },
  recordGoal(shiftNum, player, line, timestamp = Date.now()) {
    player.goals++;
    const sGoals = this.getShiftMap(this.shiftGoalsByShift, shiftNum);
    sGoals.set(player, (sGoals.get(player) || 0) + 1);
    const gTimes = this.getShiftMap(this.shiftGoalTimesByShift, shiftNum);
    if (!gTimes.has(player)) gTimes.set(player, []);
    gTimes.get(player).push(timestamp);
    line.forEach(p => { p.plusMinus++; });
  },
  recordUnattributedGoal(shiftNum, line, timestamp = Date.now()) {
    if (!this.shiftUnattributedGoalTimesByShift.has(shiftNum)) {
      this.shiftUnattributedGoalTimesByShift.set(shiftNum, []);
    }
    this.shiftUnattributedGoalTimesByShift.get(shiftNum).push(timestamp);
    if (Array.isArray(line)) line.forEach(p => { p.plusMinus++; });
  },
  removeGoal(shiftNum, player, line) {
    const sGoals = this.getShiftMap(this.shiftGoalsByShift, shiftNum);
    const count = sGoals.get(player) || 0;
    if (player.goals <= 0 || count <= 0) return false;
    player.goals--;
    sGoals.set(player, count - 1);
    const gTimes = this.getShiftMap(this.shiftGoalTimesByShift, shiftNum).get(player);
    if (gTimes && gTimes.length > 0) gTimes.pop();
    line.forEach(p => { p.plusMinus--; });
    return true;
  },
  recordAssist(shiftNum, player, timestamp = Date.now()) {
    player.assists++;
    const sAssists = this.getShiftMap(this.shiftAssistsByShift, shiftNum);
    sAssists.set(player, (sAssists.get(player) || 0) + 1);
    const aTimes = this.getShiftMap(this.shiftAssistTimesByShift, shiftNum);
    if (!aTimes.has(player)) aTimes.set(player, []);
    aTimes.get(player).push(timestamp);
  },
  removeAssist(shiftNum, player) {
    const sAssists = this.getShiftMap(this.shiftAssistsByShift, shiftNum);
    const count = sAssists.get(player) || 0;
    if (player.assists <= 0 || count <= 0) return false;
    player.assists--;
    sAssists.set(player, count - 1);
    const aTimes = this.getShiftMap(this.shiftAssistTimesByShift, shiftNum).get(player);
    if (aTimes && aTimes.length > 0) aTimes.pop();
    return true;
  },
  recordOppGoal(shiftNum, delta, line, timestamp = Date.now()) {
    const prevGa = this.shiftGaByShift.get(shiftNum) || 0;
    this.shiftGaByShift.set(shiftNum, Math.max(0, prevGa + delta));
    if (!this.shiftGaTimesByShift.has(shiftNum)) this.shiftGaTimesByShift.set(shiftNum, []);
    const gaTimes = this.shiftGaTimesByShift.get(shiftNum);
    if (delta > 0) {
      for (let i = 0; i < delta; i++) gaTimes.push(timestamp);
    } else if (delta < 0) {
      for (let i = 0; i < -delta && gaTimes.length > 0; i++) gaTimes.pop();
    }
    line.forEach(p => { p.plusMinus -= delta; });
  },
  getShiftSummary(shiftNum) {
    const goalsMap = this.shiftGoalsByShift.get(shiftNum);
    const assistsMap = this.shiftAssistsByShift.get(shiftNum);
    const goalTimesMap = this.shiftGoalTimesByShift.get(shiftNum);
    const assistTimesMap = this.shiftAssistTimesByShift.get(shiftNum);
    let gf = 0;
    if (goalsMap) goalsMap.forEach(c => { gf += c; });
    const ga = this.shiftGaByShift.get(shiftNum) || 0;
    return {
      gf,
      ga,
      pm: formatPlusMinus(gf - ga),
      goals: formatStatList(goalsMap, goalTimesMap),
      assists: formatStatList(assistsMap, assistTimesMap)
    };
  },
  getEntries(lineByShift = shiftLineByShift) {
    const entries = [];
    const getOnIce = (shiftNum) => {
      const skaters = (lineByShift && lineByShift.get(shiftNum) ? lineByShift.get(shiftNum) : []).map(p => p.name);
      const goalies = (shiftGoaliesByShift.get(shiftNum) || []).map(name => '🥅 ' + name);
      return [...skaters, ...goalies];
    };
    this.shiftGoalTimesByShift.forEach((goalTimesMap, shiftNum) => {
      const assistsMap = this.shiftAssistsByShift.get(shiftNum);
      const shiftAssists = [];
      if (assistsMap) {
        assistsMap.forEach((count, player) => {
          for (let i = 0; i < count; i++) shiftAssists.push(player.name);
        });
      }
      const onIce = getOnIce(shiftNum);
      goalTimesMap.forEach((times, player) => {
        times.forEach(time => {
          entries.push({
            type: 'goal',
            shiftNumber: shiftNum,
            time,
            scorer: player.name,
            assists: shiftAssists.slice(),
            onIce
          });
        });
      });
    });
    this.shiftGaTimesByShift.forEach((times, shiftNum) => {
      const onIce = getOnIce(shiftNum);
      times.forEach(time => {
        entries.push({
          type: 'opp_goal',
          shiftNumber: shiftNum,
          time,
          onIce
        });
      });
    });
    this.shiftUnattributedGoalTimesByShift.forEach((times, shiftNum) => {
      const onIce = getOnIce(shiftNum);
      times.forEach(time => {
        entries.push({
          type: 'goal',
          shiftNumber: shiftNum,
          time,
          scorer: 'Unattributed',
          assists: [],
          onIce
        });
      });
    });
    entries.sort((a, b) => a.time - b.time);
    return entries;
  },
  save(rosterList) {
    if (typeof localStorage === 'undefined') return;
    const serializePlayerMap = (shiftMap) => {
      const out = [];
      shiftMap.forEach((innerMap, shiftNum) => {
        const inner = [];
        innerMap.forEach((val, player) => {
          const idx = rosterList.indexOf(player);
          const key = idx >= 0 ? idx : player.name;
          inner.push([key, val]);
        });
        out.push([shiftNum, inner]);
      });
      return out;
    };
    const data = {
      shiftGoalsByShift: serializePlayerMap(this.shiftGoalsByShift),
      shiftAssistsByShift: serializePlayerMap(this.shiftAssistsByShift),
      shiftGoalTimesByShift: serializePlayerMap(this.shiftGoalTimesByShift),
      shiftAssistTimesByShift: serializePlayerMap(this.shiftAssistTimesByShift),
      shiftGaByShift: Array.from(this.shiftGaByShift.entries()),
      shiftGaTimesByShift: Array.from(this.shiftGaTimesByShift.entries()),
      shiftUnattributedGoalTimesByShift: Array.from(this.shiftUnattributedGoalTimesByShift.entries())
    };
    localStorage.setItem('hockeyScoreSheet', JSON.stringify(data));
  },
  load(raw, rosterList) {
    this.clear();
    if (!raw) return;
    try {
      const data = JSON.parse(raw);
      const nameMap = new Map(rosterList.map(p => [p.name, p]));
      const deserializePlayerMap = (arr, targetMap) => {
        if (!Array.isArray(arr)) return;
        arr.forEach(([shiftNum, inner]) => {
          if (!Array.isArray(inner)) return;
          const m = new Map();
          inner.forEach(([key, val]) => {
            const player = typeof key === 'number' ? rosterList[key] : nameMap.get(key);
            if (player) m.set(player, val);
          });
          targetMap.set(shiftNum, m);
        });
      };
      deserializePlayerMap(data.shiftGoalsByShift, this.shiftGoalsByShift);
      deserializePlayerMap(data.shiftAssistsByShift, this.shiftAssistsByShift);
      deserializePlayerMap(data.shiftGoalTimesByShift, this.shiftGoalTimesByShift);
      deserializePlayerMap(data.shiftAssistTimesByShift, this.shiftAssistTimesByShift);
      if (Array.isArray(data.shiftGaByShift)) {
        data.shiftGaByShift.forEach(([k, v]) => this.shiftGaByShift.set(k, v));
      }
      if (Array.isArray(data.shiftGaTimesByShift)) {
        data.shiftGaTimesByShift.forEach(([k, v]) => this.shiftGaTimesByShift.set(k, v));
      }
      if (Array.isArray(data.shiftUnattributedGoalTimesByShift)) {
        data.shiftUnattributedGoalTimesByShift.forEach(([k, v]) => this.shiftUnattributedGoalTimesByShift.set(k, v));
      }
    } catch (e) {
      this.clear();
    }
  }
};

let roster = [];
let pointer = 0;
let shiftNumber = 1;
let currentLine = [];
let history = [];
let shiftLineByShift = new Map();
let shiftGoaliesByShift = new Map();
let shiftTimesByShift = new Map();
let skatersCount = 4;
let activeModalPlayer = null;
let activeRosterIndex = null;
let usScoreModalOpen = false;
let usGoalAttrModalOpen = false;
let oppScoreModalOpen = false;
let scoreSheetModalOpen = false;
let ssEditModalOpen = false;
let ssEditingEntry = null;
let ssEditScorer = null;
let ssEditAssists = new Set();
let ssAddModalOpen = false;
let ssAddTeam = null;
let ssAddShift = null;
let ssAddScorer = null;
let ssAddAssists = new Set();
let swapModalSourceIndex = null;
let rosterReorderMode = false;
let dragSourceRosterIndex = null;
let selectedUsScorer = null;
let selectedUsAssists = new Set();
let showAllUsScorers = false;
let showAllUsAssists = false;

function initFromStorage() {
  const rawRoster = typeof localStorage !== 'undefined' ? localStorage.getItem('hockeyRoster') : null;
  const saved = rawRoster ? JSON.parse(rawRoster) : null;
  roster = Array.isArray(saved)
    ? saved.map(p => typeof p === 'string'
      ? { name: p, goals: 0, assists: 0, plusMinus: 0 }
      : { name: p.name, goals: p.goals || 0, assists: p.assists || 0, plusMinus: p.plusMinus || 0, benched: !!p.benched, isGoalie: !!p.isGoalie })
    : DEFAULT_ROSTER.map(name => ({ name, goals: 0, assists: 0, plusMinus: 0 }));

  const rawUs = typeof localStorage !== 'undefined' ? localStorage.getItem('hockeyUsGoals') : null;
  const rawOpp = typeof localStorage !== 'undefined' ? localStorage.getItem('hockeyOppGoals') : null;
  scoreBoard.init(rawUs, rawOpp, roster.reduce((sum, p) => sum + p.goals, 0));
  pointer = 0;
  shiftNumber = 1;
  currentLine = [];
  history = [];
  const rawScoreSheet = typeof localStorage !== 'undefined' ? localStorage.getItem('hockeyScoreSheet') : null;
  scoreSheet.load(rawScoreSheet, roster);
  shiftLineByShift = new Map();
  const rawShiftLines = typeof localStorage !== 'undefined' ? localStorage.getItem('hockeyShiftLines') : null;
  if (rawShiftLines) {
    try {
      const parsed = JSON.parse(rawShiftLines);
      if (Array.isArray(parsed)) {
        const nameMap = new Map(roster.map(p => [p.name, p]));
        parsed.forEach(([shiftNum, playerRefs]) => {
          if (!Array.isArray(playerRefs)) return;
          const line = playerRefs
            .map(ref => typeof ref === 'number' ? roster[ref] : nameMap.get(ref))
            .filter(Boolean);
          shiftLineByShift.set(shiftNum, line);
        });
      }
    } catch (e) {
      shiftLineByShift = new Map();
    }
  }
  shiftGoaliesByShift = new Map();
  const rawShiftGoalies = typeof localStorage !== 'undefined' ? localStorage.getItem('hockeyShiftGoalies') : null;
  if (rawShiftGoalies) {
    try {
      const parsedG = JSON.parse(rawShiftGoalies);
      if (Array.isArray(parsedG)) {
        parsedG.forEach(([shiftNum, names]) => {
          if (Array.isArray(names)) shiftGoaliesByShift.set(shiftNum, names);
        });
      }
    } catch (e) {
      shiftGoaliesByShift = new Map();
    }
  }
  shiftTimesByShift = new Map();
  skatersCount = 4;
  activeModalPlayer = null;
  activeRosterIndex = null;
  recordShiftStart(shiftNumber);
  syncCurrentLine();
}

function recordShiftStart(num = shiftNumber, now = Date.now()) {
  if (!shiftTimesByShift.has(num)) {
    shiftTimesByShift.set(num, { start: now, end: null });
  }
  shiftGoaliesByShift.set(num, roster.filter(p => p.isGoalie).map(p => p.name));
}

function recordShiftEnd(num = shiftNumber, now = Date.now()) {
  const entry = shiftTimesByShift.get(num);
  if (entry && entry.end === null) {
    entry.end = now;
  }
}

function getCurrentShiftGoals() {
  return scoreSheet.getShiftMap(scoreSheet.shiftGoalsByShift, shiftNumber);
}

function getCurrentShiftAssists() {
  return scoreSheet.getShiftMap(scoreSheet.shiftAssistsByShift, shiftNumber);
}

function save() {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem('hockeyRoster', JSON.stringify(roster));
  scoreBoard.save();
  scoreSheet.save(roster);
  const serializedLines = Array.from(shiftLineByShift.entries()).map(([shiftNum, line]) => [
    shiftNum,
    line.map(p => {
      const idx = roster.indexOf(p);
      return idx >= 0 ? idx : p.name;
    })
  ]);
  localStorage.setItem('hockeyShiftLines', JSON.stringify(serializedLines));
  localStorage.setItem('hockeyShiftGoalies', JSON.stringify(Array.from(shiftGoaliesByShift.entries())));
}

function getActiveRoster() {
  return roster.filter(p => !p.benched && !p.isGoalie);
}

function getSlice(start, count) {
  const active = getActiveRoster();
  if (active.length === 0) return [];
  const result = [];
  const limit = Math.min(count, active.length);
  for (let i = 0; i < limit; i++) {
    result.push(active[(start + i) % active.length]);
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
  shiftLineByShift.set(shiftNumber, [...currentLine]);
  shiftGoaliesByShift.set(shiftNumber, roster.filter(p => p.isGoalie).map(p => p.name));
}

function recordHistory() {
  history.push({ line: [...currentLine], pointer: pointer, shiftNumber: shiftNumber });
}

function handleCountChange() {
  syncCurrentLine();
  render();
}

function scorePlayerGoal(player) {
  scoreSheet.recordGoal(shiftNumber, player, currentLine);
  scoreBoard.addUsGoal(1);
  save();
  render();
}

function removePlayerGoal(player) {
  if (!scoreSheet.removeGoal(shiftNumber, player, currentLine)) return;
  scoreBoard.addUsGoal(-1);
  save();
  render();
}

function scorePlayerAssist(player) {
  scoreSheet.recordAssist(shiftNumber, player);
  save();
  render();
}

function removePlayerAssist(player) {
  if (!scoreSheet.removeAssist(shiftNumber, player)) return;
  save();
  render();
}

function adjustPlayerGoal(index, delta) {
  if (roster[index].goals + delta >= 0) {
    roster[index].goals += delta;
    scoreBoard.addUsGoal(delta);
    save();
    render();
  }
}

function adjustPlayerAssist(index, delta) {
  if (roster[index].assists + delta >= 0) {
    roster[index].assists += delta;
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
  if (scoreBoard.addOppGoal(delta)) {
    scoreSheet.recordOppGoal(shiftNumber, delta, currentLine);
    save();
    render();
  }
}

function resetGame() {
  if (!confirm('Start a new game? This resets all goals, assists, and +/- to 0 and returns to Shift #1.')) return;
  roster.forEach(p => { p.goals = 0; p.assists = 0; p.plusMinus = 0; });
  scoreBoard.reset();
  pointer = 0;
  shiftNumber = 1;
  history = [];
  scoreSheet.clear();
  activeModalPlayer = null;
  activeRosterIndex = null;
  recordShiftStart(shiftNumber);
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
    roster.push({ name: name, goals: 0, assists: 0, plusMinus: 0 });
    if (input) input.value = '';
    if (currentLine.length < getSkatersCount()) syncCurrentLine();
    save();
    render();
  }
}

function updateRosterPlayerName(index, newName) {
  const trimmed = typeof newName === 'string' ? newName.trim() : '';
  if (!trimmed || index < 0 || index >= roster.length) return false;
  roster[index].name = trimmed;
  save();
  render();
  return true;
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
  scoreSheet.clear();
  shiftLineByShift.clear();
  shiftTimesByShift.clear();
  activeModalPlayer = null;
  activeRosterIndex = null;
  recordShiftStart(shiftNumber);
  syncCurrentLine();
  save();
  render();
}

function nextShift() {
  const active = getActiveRoster();
  if (active.length === 0) return;
  recordHistory();
  const count = getSkatersCount();
  pointer = (pointer + count) % active.length;
  shiftNumber++;
  activeModalPlayer = null;
  syncCurrentLine();
  render();
}

function prevShift() {
  if (history.length === 0) return;
  const previous = history.pop();
  currentLine = previous.line;
  pointer = previous.pointer;
  shiftNumber = previous.shiftNumber;
  activeModalPlayer = null;
  render();
}

function formatPlusMinus(val) {
  return val > 0 ? '+' + val : val.toString();
}

function formatTime(ts) {
  if (ts === null || ts === undefined) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatDuration(ms) {
  if (ms === null || ms === undefined) return '';
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return mins + ':' + String(secs).padStart(2, '0');
}

function formatStatList(statMap, timeMap) {
  if (!statMap) return '';
  const entries = [];
  statMap.forEach((count, player) => {
    if (count > 0) {
      const times = timeMap && timeMap.get(player);
      if (times && times.length > 0) {
        entries.push(player.name + ' (' + times.map(formatTime).join(', ') + ')');
      } else {
        entries.push(count > 1 ? player.name + ' (' + count + ')' : player.name);
      }
    }
  });
  return entries.join(', ');
}

function getShiftExportRows() {
  const shiftNums = Array.from(shiftLineByShift.keys()).sort((a, b) => a - b);
  return shiftNums.map(num => {
    const line = shiftLineByShift.get(num) || [];
    const times = shiftTimesByShift.get(num);
    const start = times && times.start !== null ? formatTime(times.start) : '';
    const end = times && times.end !== null ? formatTime(times.end) : '';
    const duration = times && times.start !== null && times.end !== null ? formatDuration(times.end - times.start) : '';
    const summary = scoreSheet.getShiftSummary(num);
    return {
      shiftNumber: num,
      start,
      end,
      duration,
      players: line.map(p => p.name).join(', '),
      ...summary
    };
  });
}

function formatStatsExport(format) {
  const { usGoals: usTotal, oppGoals } = scoreBoard.getScore();
  const dateStr = new Date().toLocaleDateString();
  const shiftRows = getShiftExportRows();

  if (format === 'sheets') {
    const lines = [
      'Game Summary (' + dateStr + ')',
      'Mite Gold\t' + usTotal + '\tOpponent\t' + oppGoals,
      '',
      'Player\tGoals\tAssists\t+/-'
    ];
    roster.forEach(p => {
      lines.push(p.name + '\t' + p.goals + '\t' + p.assists + '\t' + formatPlusMinus(p.plusMinus));
    });
    lines.push('', 'Shift\tStart\tEnd\tDuration\tPlayers\tGF\tGA\tPM\tGoals\tAssists');
    shiftRows.forEach(s => {
      lines.push(s.shiftNumber + '\t' + s.start + '\t' + s.end + '\t' + s.duration + '\t' + s.players + '\t' + s.gf + '\t' + s.ga + '\t' + s.pm + '\t' + s.goals + '\t' + s.assists);
    });
    return lines.join('\n');
  }

  const lines = [
    '### 🏒 Game Summary (' + dateStr + ')',
    '**Final Score:** Mite Gold **' + usTotal + '** - Opponent **' + oppGoals + '**',
    '',
    '| Player | Goals | Assists | +/- |',
    '| :--- | :---: | :---: | :---: |'
  ];
  roster.forEach(p => {
    lines.push('| ' + p.name + ' | ' + p.goals + ' | ' + p.assists + ' | ' + formatPlusMinus(p.plusMinus) + ' |');
  });
  lines.push('', '#### Shift Summary', '| Shift | Start | End | Duration | Players | GF | GA | PM | Goals | Assists |', '| :---: | :---: | :---: | :---: | :--- | :---: | :---: | :---: | :--- | :--- |');
  shiftRows.forEach(s => {
    lines.push('| ' + s.shiftNumber + ' | ' + (s.start || '—') + ' | ' + (s.end || '—') + ' | ' + (s.duration || '—') + ' | ' + s.players + ' | ' + s.gf + ' | ' + s.ga + ' | ' + s.pm + ' | ' + (s.goals || '—') + ' | ' + (s.assists || '—') + ' |');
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

function openRosterModal(index) {
  if (index < 0 || index >= roster.length) return;
  activeRosterIndex = index;
  renderRosterModal(true);
}

function closeRosterModal() {
  if (typeof document !== 'undefined' && activeRosterIndex !== null) {
    const nameInput = document.getElementById('rosterModalNameInput');
    if (nameInput) {
      const trimmed = nameInput.value.trim();
      if (trimmed && roster[activeRosterIndex] && roster[activeRosterIndex].name !== trimmed) {
        roster[activeRosterIndex].name = trimmed;
        save();
      }
    }
  }
  activeRosterIndex = null;
  renderRosterModal();
  render();
}

function toggleGoaliePlayer(index) {
  if (index < 0 || index >= roster.length) return;
  const nextVal = !roster[index].isGoalie;
  if (nextVal) {
    roster.forEach((p, i) => {
      if (i !== index && p.isGoalie) {
        p.isGoalie = false;
        p.benched = false;
      }
    });
  }
  roster[index].isGoalie = nextVal;
  const active = getActiveRoster();
  if (pointer >= active.length) pointer = 0;
  syncCurrentLine();
  save();
  render();
  renderRosterModal();
}

function modalRosterToggleGoalie() {
  if (activeRosterIndex === null) return;
  toggleGoaliePlayer(activeRosterIndex);
}

function toggleBenchPlayer(index) {
  if (index < 0 || index >= roster.length) return;
  roster[index].benched = !roster[index].benched;
  const active = getActiveRoster();
  if (pointer >= active.length) pointer = 0;
  syncCurrentLine();
  save();
  render();
  renderRosterModal();
}

function modalRosterToggleBench() {
  if (activeRosterIndex === null) return;
  toggleBenchPlayer(activeRosterIndex);
}

function modalRosterAdjustGoal(delta) {
  if (activeRosterIndex === null) return;
  adjustPlayerGoal(activeRosterIndex, delta);
}

function modalRosterAdjustAssist(delta) {
  if (activeRosterIndex === null) return;
  adjustPlayerAssist(activeRosterIndex, delta);
}

function modalRosterAdjustPlusMinus(delta) {
  if (activeRosterIndex === null) return;
  adjustPlayerPlusMinus(activeRosterIndex, delta);
}

function modalRosterRemovePlayer() {
  if (activeRosterIndex === null) return;
  const idx = activeRosterIndex;
  activeRosterIndex = null;
  removePlayer(idx);
}

function renderRosterModal(syncNameInput = false) {
  if (typeof document === 'undefined') return;
  const modal = document.getElementById('rosterModal');
  if (!modal) return;
  if (activeRosterIndex === null || !roster[activeRosterIndex]) {
    modal.classList.add('hidden');
    return;
  }
  const player = roster[activeRosterIndex];
  const nameInput = document.getElementById('rosterModalNameInput');
  if (syncNameInput && nameInput) {
    nameInput.value = player.name;
    nameInput.onblur = () => {
      const trimmed = nameInput.value.trim();
      if (trimmed && roster[activeRosterIndex] && roster[activeRosterIndex].name !== trimmed) {
        roster[activeRosterIndex].name = trimmed;
        save();
        render();
      }
    };
  }
  const goalieBtn = document.getElementById('rosterGoalieBtn');
  if (goalieBtn) {
    goalieBtn.innerText = player.isGoalie ? '🥅 Set as Skater' : '🥅 Mark as Goalie';
  }
  const benchBtn = document.getElementById('rosterBenchBtn');
  if (benchBtn) {
    benchBtn.innerText = player.benched ? '🏒 Unbench Player' : '🪑 Bench Player';
  }
  modal.classList.remove('hidden');
}

function swapPlayers(indexA, indexB) {
  if (indexA < 0 || indexA >= roster.length || indexB < 0 || indexB >= roster.length) return false;
  if (indexA === indexB) return false;
  const temp = roster[indexA];
  roster[indexA] = roster[indexB];
  roster[indexB] = temp;
  syncCurrentLine();
  save();
  render();
  return true;
}

function openSwapModal(rosterIndex) {
  if (rosterIndex < 0 || rosterIndex >= roster.length) return;
  if (roster[rosterIndex].isGoalie) return;
  swapModalSourceIndex = rosterIndex;
  renderSwapModal();
}

function closeSwapModal() {
  swapModalSourceIndex = null;
  renderSwapModal();
}

function confirmSwapPlayer(targetIndex) {
  if (swapModalSourceIndex === null) return;
  swapPlayers(swapModalSourceIndex, targetIndex);
  closeSwapModal();
}

function renderSwapModal() {
  if (typeof document === 'undefined') return;
  const modal = document.getElementById('swapPlayerModal');
  if (!modal) return;
  modal.classList.toggle('hidden', swapModalSourceIndex === null);
  if (swapModalSourceIndex === null) return;

  const sourcePlayer = roster[swapModalSourceIndex];
  const title = document.getElementById('swapPlayerModalTitle');
  if (title && sourcePlayer) {
    title.innerText = 'Swap ' + sourcePlayer.name;
  }

  const container = document.getElementById('swapPlayerChips');
  if (!container) return;
  container.innerHTML = '';
  roster.forEach((p, i) => {
    if (i === swapModalSourceIndex || p.isGoalie || p.benched) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'player-chip';
    btn.innerText = p.name;
    btn.onclick = () => confirmSwapPlayer(i);
    container.appendChild(btn);
  });
}

function toggleRosterReorder() {
  rosterReorderMode = !rosterReorderMode;
  dragSourceRosterIndex = null;
  render();
}

function reorderRoster(fromIndex, toIndex) {
  if (fromIndex === null || toIndex === null) return false;
  if (fromIndex < 0 || fromIndex >= roster.length || toIndex < 0 || toIndex >= roster.length) return false;
  if (fromIndex === toIndex) return false;
  const [moved] = roster.splice(fromIndex, 1);
  roster.splice(toIndex, 0, moved);
  syncCurrentLine();
  save();
  render();
  return true;
}

function render() {
  if (typeof document === 'undefined') return;
  const count = getSkatersCount();
  const { usGoals, oppGoals } = scoreBoard.getScore();
  document.getElementById('usScore').innerText = usGoals;
  document.getElementById('oppScore').innerText = oppGoals;
  document.getElementById('shiftNum').innerText = shiftNumber;
  document.getElementById('rosterCount').innerText = roster.length;
  document.getElementById('prevBtn').disabled = history.length === 0;

  const onIceContainer = document.getElementById('onIce');
  onIceContainer.innerHTML = '';
  currentLine.forEach(player => {
    const badge = document.createElement('div');
    badge.className = 'player-badge';
    badge.onclick = () => openSwapModal(roster.indexOf(player));

    const nameSpan = document.createElement('span');
    nameSpan.innerText = player.name;
    badge.appendChild(nameSpan);
    onIceContainer.appendChild(badge);
  });
  roster.filter(p => p.isGoalie).forEach(goalie => {
    const badge = document.createElement('div');
    badge.className = 'player-badge';

    const nameSpan = document.createElement('span');
    nameSpan.innerText = '🥅 ' + goalie.name;
    badge.appendChild(nameSpan);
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
  const reorderBtn = document.getElementById('btnReorderRoster');
  if (reorderBtn) {
    reorderBtn.innerText = rosterReorderMode ? '✅ Done' : '↕️ Reorder';
    reorderBtn.classList.toggle('active', rosterReorderMode);
  }
  const onIceSet = new Set(currentLine);
  roster.forEach((player, i) => {
    const row = document.createElement('div');
    row.className = 'roster-item'
      + ((onIceSet.has(player) || player.isGoalie) ? ' roster-on-ice' : '')
      + (player.benched ? ' roster-benched' : '')
      + (rosterReorderMode ? ' roster-reordering' : '');
    if (rosterReorderMode) {
      row.draggable = true;
      row.title = 'Drag to reorder';
      row.ondragstart = () => { dragSourceRosterIndex = i; };
      row.ondragover = (e) => {
        e.preventDefault();
        row.classList.add('drag-over');
      };
      row.ondragleave = () => { row.classList.remove('drag-over'); };
      row.ondrop = (e) => {
        e.preventDefault();
        row.classList.remove('drag-over');
        if (dragSourceRosterIndex !== null && dragSourceRosterIndex !== i) {
          reorderRoster(dragSourceRosterIndex, i);
        }
        dragSourceRosterIndex = null;
      };
      row.ondragend = () => { dragSourceRosterIndex = null; };
    } else {
      row.title = 'Tap to edit player';
      row.onclick = () => openRosterModal(i);
    }

    const nameSpan = document.createElement('span');
    nameSpan.className = 'player-name';
    if (rosterReorderMode) {
      const handle = document.createElement('span');
      handle.className = 'drag-handle';
      handle.innerText = '⋮⋮';
      nameSpan.appendChild(handle);
    }
    if (player.isGoalie) {
      const goalieBadge = document.createElement('span');
      goalieBadge.className = 'roster-goalie-badge';
      goalieBadge.innerText = '🥅';
      nameSpan.appendChild(goalieBadge);
    }
    nameSpan.appendChild(document.createTextNode(player.name));
    if (player.benched) {
      const benchBadge = document.createElement('span');
      benchBadge.className = 'roster-benched-badge';
      benchBadge.innerText = 'Benched';
      nameSpan.appendChild(benchBadge);
    }
    row.appendChild(nameSpan);
    rosterContainer.appendChild(row);
  });

  renderRosterModal();
}

if (typeof document !== 'undefined') {
  initFromStorage();
  render();
}

function openUsScoreModal() {
  usScoreModalOpen = true;
  renderUsScoreModal();
}

function closeUsScoreModal() {
  usScoreModalOpen = false;
  closeUsGoalAttrModal();
  renderUsScoreModal();
}

function usScoreModalIncrement() {
  usGoalAttrModalOpen = true;
  selectedUsScorer = null;
  selectedUsAssists = new Set();
  showAllUsScorers = false;
  showAllUsAssists = false;
  renderUsGoalAttrModal();
}

function closeUsGoalAttrModal() {
  usGoalAttrModalOpen = false;
  selectedUsScorer = null;
  selectedUsAssists = new Set();
  showAllUsScorers = false;
  showAllUsAssists = false;
  renderUsGoalAttrModal();
}

function usScoreModalDecrement() {
  scoreBoard.addUsGoal(-1);
  save();
  render();
  closeUsScoreModal();
}

function selectUsScorer(player) {
  selectedUsScorer = selectedUsScorer === player ? null : player;
  if (selectedUsScorer) selectedUsAssists.delete(selectedUsScorer);
  renderUsGoalAttrModal();
}

function toggleUsAssist(player) {
  if (player === selectedUsScorer) return;
  if (selectedUsAssists.has(player)) {
    selectedUsAssists.delete(player);
  } else {
    selectedUsAssists.add(player);
  }
  renderUsGoalAttrModal();
}

function toggleShowAllScorers() {
  showAllUsScorers = !showAllUsScorers;
  renderUsGoalAttrModal();
}

function toggleShowAllAssists() {
  showAllUsAssists = !showAllUsAssists;
  renderUsGoalAttrModal();
}

function confirmUsGoal() {
  if (selectedUsScorer) {
    scoreSheet.recordGoal(shiftNumber, selectedUsScorer, currentLine);
  } else {
    scoreSheet.recordUnattributedGoal(shiftNumber, currentLine);
  }
  scoreBoard.addUsGoal(1);
  selectedUsAssists.forEach(p => {
    scoreSheet.recordAssist(shiftNumber, p);
  });
  save();
  render();
  closeUsScoreModal();
}

function renderUsScoreModal() {
  if (typeof document === 'undefined') return;
  const modal = document.getElementById('usScoreModal');
  if (!modal) return;
  modal.classList.toggle('hidden', !usScoreModalOpen);
  if (!usScoreModalOpen) return;

  const subBtn = document.getElementById('usScoreSubBtn');
  if (subBtn) subBtn.disabled = scoreBoard.usGoals <= 0;
}

function renderUsGoalAttrModal() {
  if (typeof document === 'undefined') return;
  const modal = document.getElementById('usGoalAttrModal');
  if (!modal) return;
  modal.classList.toggle('hidden', !usGoalAttrModalOpen);
  if (!usGoalAttrModalOpen) return;

  const scorerContainer = document.getElementById('usScorerChips');
  const assistContainer = document.getElementById('usAssistChips');
  const otherBtn = document.getElementById('usOtherScorerBtn');
  if (otherBtn) {
    otherBtn.innerText = showAllUsScorers ? 'Show current shift only' : 'Other player...';
  }
  const otherAssistBtn = document.getElementById('usOtherAssistBtn');
  if (otherAssistBtn) {
    otherAssistBtn.innerText = showAllUsAssists ? 'Show current shift only' : 'Other player...';
  }

  if (scorerContainer) {
    scorerContainer.innerHTML = '';
    const candidates = showAllUsScorers ? roster : currentLine;
    candidates.forEach(p => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'player-chip' + (selectedUsScorer === p ? ' selected' : '');
      btn.innerText = p.name;
      btn.onclick = () => selectUsScorer(p);
      scorerContainer.appendChild(btn);
    });
  }

  if (assistContainer) {
    assistContainer.innerHTML = '';
    const assistCandidates = (showAllUsAssists ? roster : currentLine).filter(p => p !== selectedUsScorer);
    assistCandidates.forEach(p => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'player-chip' + (selectedUsAssists.has(p) ? ' selected' : '');
      btn.innerText = p.name;
      btn.onclick = () => toggleUsAssist(p);
      assistContainer.appendChild(btn);
    });
  }
}

function openOppScoreModal() {
  oppScoreModalOpen = true;
  renderOppScoreModal();
}

function closeOppScoreModal() {
  oppScoreModalOpen = false;
  renderOppScoreModal();
}

function oppScoreModalIncrement() {
  changeOppScore(1);
  closeOppScoreModal();
}

function oppScoreModalDecrement() {
  changeOppScore(-1);
  closeOppScoreModal();
}

function renderOppScoreModal() {
  if (typeof document === 'undefined') return;
  const modal = document.getElementById('oppScoreModal');
  if (!modal) return;
  modal.classList.toggle('hidden', !oppScoreModalOpen);
  if (!oppScoreModalOpen) return;

  const subBtn = document.getElementById('oppScoreSubBtn');
  if (subBtn) subBtn.disabled = scoreBoard.oppGoals <= 0;
}

function openScoreSheetModal() {
  scoreSheetModalOpen = true;
  renderScoreSheetModal();
}

function closeScoreSheetModal() {
  scoreSheetModalOpen = false;
  renderScoreSheetModal();
}

function renderScoreSheetModal() {
  if (typeof document === 'undefined') return;
  const modal = document.getElementById('scoreSheetModal');
  if (!modal) return;
  modal.classList.toggle('hidden', !scoreSheetModalOpen);
  if (!scoreSheetModalOpen) return;

  const list = document.getElementById('scoreSheetList');
  if (!list) return;
  list.innerHTML = '';

  const entries = scoreSheet.getEntries();
  if (entries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'scoresheet-empty';
    empty.innerText = 'No scoring events recorded yet.';
    list.appendChild(empty);
    return;
  }

  entries.forEach(entry => {
    const item = document.createElement('div');
    item.className = 'scoresheet-item' + (entry.type !== 'opp_goal' ? ' scoresheet-item-us' : '');
    item.title = 'Tap to edit goal';
    item.onclick = () => openScoreSheetEditModal(entry);

    const header = document.createElement('div');
    header.className = 'scoresheet-item-header';
    const shiftSpan = document.createElement('span');
    shiftSpan.innerText = entry.shiftNumber ? 'Shift #' + entry.shiftNumber : 'No shift';
    const timeSpan = document.createElement('span');
    timeSpan.innerText = formatTime(entry.time);
    header.appendChild(shiftSpan);
    header.appendChild(timeSpan);
    item.appendChild(header);

    const scorerDiv = document.createElement('div');
    scorerDiv.className = 'scoresheet-item-scorer';
    if (entry.type === 'opp_goal') {
      scorerDiv.innerText = '🚨 Opponent Goal';
      item.appendChild(scorerDiv);
    } else {
      scorerDiv.innerText = '🚨 Goal: ' + entry.scorer;
      item.appendChild(scorerDiv);

      if (entry.assists.length > 0) {
        const assistsDiv = document.createElement('div');
        assistsDiv.className = 'scoresheet-item-assists';
        assistsDiv.innerText = '🍎 Assists: ' + entry.assists.join(', ');
        item.appendChild(assistsDiv);
      }
    }

    if (entry.onIce && entry.onIce.length > 0) {
      const onIceDiv = document.createElement('div');
      onIceDiv.className = 'scoresheet-item-assists';
      onIceDiv.innerText = 'On ice: ' + entry.onIce.join(', ');
      item.appendChild(onIceDiv);
    }

    list.appendChild(item);
  });
}

function findPlayerByName(name) {
  return roster.find(p => p.name === name) || null;
}

function removeGoalEntry(entry) {
  if (!entry) return false;
  const shiftNum = entry.shiftNumber;
  const line = shiftLineByShift.get(shiftNum) || [];

  if (entry.type === 'opp_goal') {
    if (!scoreBoard.addOppGoal(-1)) return false;
    const prevGa = scoreSheet.shiftGaByShift.get(shiftNum) || 0;
    scoreSheet.shiftGaByShift.set(shiftNum, Math.max(0, prevGa - 1));
    const gaTimes = scoreSheet.shiftGaTimesByShift.get(shiftNum);
    if (gaTimes) {
      const idx = gaTimes.indexOf(entry.time);
      if (idx >= 0) gaTimes.splice(idx, 1);
      else if (gaTimes.length > 0) gaTimes.pop();
    }
    line.forEach(p => { p.plusMinus++; });
    save();
    render();
    renderScoreSheetModal();
    return true;
  }

  // Team goal (attributed or unattributed)
  if (entry.scorer === 'Unattributed') {
    const uTimes = scoreSheet.shiftUnattributedGoalTimesByShift.get(shiftNum);
    if (uTimes) {
      const idx = uTimes.indexOf(entry.time);
      if (idx >= 0) uTimes.splice(idx, 1);
      else if (uTimes.length > 0) uTimes.pop();
    }
    line.forEach(p => { p.plusMinus--; });
  } else {
    const scorer = findPlayerByName(entry.scorer);
    if (scorer) {
      scoreSheet.removeGoal(shiftNum, scorer, line);
    } else {
      line.forEach(p => { p.plusMinus--; });
    }
    // Remove associated shift assists listed on entry
    if (Array.isArray(entry.assists)) {
      entry.assists.forEach(aName => {
        const aPlayer = findPlayerByName(aName);
        if (aPlayer) scoreSheet.removeAssist(shiftNum, aPlayer);
      });
    }
  }
  scoreBoard.addUsGoal(-1);
  save();
  render();
  renderScoreSheetModal();
  return true;
}

function updateGoalEntry(entry, newScorer, newAssists) {
  if (!entry || entry.type !== 'goal') return false;
  const shiftNum = entry.shiftNumber;
  const ts = entry.time;
  const line = shiftLineByShift.get(shiftNum) || [];

  // Remove old entry first (without double-rendering)
  if (entry.scorer === 'Unattributed') {
    const uTimes = scoreSheet.shiftUnattributedGoalTimesByShift.get(shiftNum);
    if (uTimes) {
      const idx = uTimes.indexOf(ts);
      if (idx >= 0) uTimes.splice(idx, 1);
    }
    line.forEach(p => { p.plusMinus--; });
  } else {
    const oldScorer = findPlayerByName(entry.scorer);
    if (oldScorer) scoreSheet.removeGoal(shiftNum, oldScorer, line);
    else line.forEach(p => { p.plusMinus--; });
    if (Array.isArray(entry.assists)) {
      entry.assists.forEach(aName => {
        const aPlayer = findPlayerByName(aName);
        if (aPlayer) scoreSheet.removeAssist(shiftNum, aPlayer);
      });
    }
  }

  // Record updated entry with same shift & timestamp
  if (newScorer) {
    scoreSheet.recordGoal(shiftNum, newScorer, line, ts);
  } else {
    scoreSheet.recordUnattributedGoal(shiftNum, line, ts);
  }
  if (Array.isArray(newAssists)) {
    newAssists.forEach(aPlayer => {
      if (aPlayer && aPlayer !== newScorer) {
        scoreSheet.recordAssist(shiftNum, aPlayer, ts);
      }
    });
  }

  save();
  render();
  renderScoreSheetModal();
  return true;
}

function addScoreSheetGoal(team, targetShift, scorer, assists) {
  if (team !== 'us' && team !== 'opp') return false;
  const shiftNum = targetShift || null;
  const line = shiftNum ? (shiftLineByShift.get(shiftNum) || (shiftNum === shiftNumber ? currentLine : [])) : [];
  const ts = Date.now();

  if (team === 'opp') {
    scoreBoard.addOppGoal(1);
    scoreSheet.recordOppGoal(shiftNum, 1, line, ts);
  } else {
    if (scorer) {
      scoreSheet.recordGoal(shiftNum, scorer, line, ts);
    } else {
      scoreSheet.recordUnattributedGoal(shiftNum, line, ts);
    }
    scoreBoard.addUsGoal(1);
    if (Array.isArray(assists)) {
      assists.forEach(aPlayer => {
        if (aPlayer && aPlayer !== scorer) {
          scoreSheet.recordAssist(shiftNum, aPlayer, ts);
        }
      });
    }
  }

  save();
  render();
  renderScoreSheetModal();
  return true;
}

function openScoreSheetEditModal(entry) {
  if (!entry) return;
  ssEditingEntry = entry;
  ssEditScorer = entry.type === 'goal' && entry.scorer !== 'Unattributed' ? findPlayerByName(entry.scorer) : null;
  ssEditAssists = new Set(
    entry.type === 'goal' && Array.isArray(entry.assists)
      ? entry.assists.map(findPlayerByName).filter(Boolean)
      : []
  );
  ssEditModalOpen = true;
  renderScoreSheetEditModal();
}

function closeScoreSheetEditModal() {
  ssEditModalOpen = false;
  ssEditingEntry = null;
  ssEditScorer = null;
  ssEditAssists = new Set();
  renderScoreSheetEditModal();
}

function selectSsEditScorer(player) {
  ssEditScorer = ssEditScorer === player ? null : player;
  if (ssEditScorer) ssEditAssists.delete(ssEditScorer);
  renderScoreSheetEditModal();
}

function toggleSsEditAssist(player) {
  if (player === ssEditScorer) return;
  if (ssEditAssists.has(player)) ssEditAssists.delete(player);
  else ssEditAssists.add(player);
  renderScoreSheetEditModal();
}

function saveScoreSheetEdit() {
  if (ssEditingEntry && ssEditingEntry.type === 'goal') {
    updateGoalEntry(ssEditingEntry, ssEditScorer, Array.from(ssEditAssists));
  }
  closeScoreSheetEditModal();
}

function removeCurrentScoreSheetEntry() {
  if (ssEditingEntry) {
    removeGoalEntry(ssEditingEntry);
  }
  closeScoreSheetEditModal();
}

function renderScoreSheetEditModal() {
  if (typeof document === 'undefined') return;
  const modal = document.getElementById('scoreSheetEditModal');
  if (!modal) return;
  modal.classList.toggle('hidden', !ssEditModalOpen);
  if (!ssEditModalOpen || !ssEditingEntry) return;

  const title = document.getElementById('scoreSheetEditModalTitle');
  if (title) {
    title.innerText = ssEditingEntry.type === 'opp_goal'
      ? 'Edit Opponent Goal (Shift #' + ssEditingEntry.shiftNumber + ')'
      : 'Edit Goal (Shift #' + ssEditingEntry.shiftNumber + ')';
  }
  const usFields = document.getElementById('ssEditUsFields');
  const saveBtn = document.getElementById('ssEditSaveBtn');
  if (usFields) usFields.classList.toggle('hidden', ssEditingEntry.type === 'opp_goal');
  if (saveBtn) saveBtn.classList.toggle('hidden', ssEditingEntry.type === 'opp_goal');

  if (ssEditingEntry.type !== 'goal') return;

  const scorerContainer = document.getElementById('ssEditScorerChips');
  if (scorerContainer) {
    scorerContainer.innerHTML = '';
    roster.forEach(p => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'player-chip' + (ssEditScorer === p ? ' selected' : '');
      btn.innerText = p.name;
      btn.onclick = () => selectSsEditScorer(p);
      scorerContainer.appendChild(btn);
    });
  }

  const assistContainer = document.getElementById('ssEditAssistChips');
  if (assistContainer) {
    assistContainer.innerHTML = '';
    roster.filter(p => p !== ssEditScorer).forEach(p => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'player-chip' + (ssEditAssists.has(p) ? ' selected' : '');
      btn.innerText = p.name;
      btn.onclick = () => toggleSsEditAssist(p);
      assistContainer.appendChild(btn);
    });
  }
}

function openScoreSheetAddModal() {
  ssAddModalOpen = true;
  ssAddTeam = null;
  ssAddShift = null;
  ssAddScorer = null;
  ssAddAssists = new Set();
  renderScoreSheetAddModal();
}

function closeScoreSheetAddModal() {
  ssAddModalOpen = false;
  ssAddTeam = null;
  ssAddShift = null;
  ssAddScorer = null;
  ssAddAssists = new Set();
  renderScoreSheetAddModal();
}

function selectScoreSheetAddTeam(team) {
  ssAddTeam = team;
  if (team !== 'us') {
    ssAddScorer = null;
    ssAddAssists = new Set();
  }
  renderScoreSheetAddModal();
}

function setScoreSheetAddShift(val) {
  ssAddShift = val ? parseInt(val) : null;
  renderScoreSheetAddModal();
}

function selectSsAddScorer(player) {
  ssAddScorer = ssAddScorer === player ? null : player;
  if (ssAddScorer) ssAddAssists.delete(ssAddScorer);
  renderScoreSheetAddModal();
}

function toggleSsAddAssist(player) {
  if (player === ssAddScorer) return;
  if (ssAddAssists.has(player)) ssAddAssists.delete(player);
  else ssAddAssists.add(player);
  renderScoreSheetAddModal();
}

function confirmScoreSheetAddGoal() {
  if (!ssAddTeam) return;
  addScoreSheetGoal(ssAddTeam, ssAddShift, ssAddScorer, Array.from(ssAddAssists));
  closeScoreSheetAddModal();
}

function renderScoreSheetAddModal() {
  if (typeof document === 'undefined') return;
  const modal = document.getElementById('scoreSheetAddModal');
  if (!modal) return;
  modal.classList.toggle('hidden', !ssAddModalOpen);
  if (!ssAddModalOpen) return;

  const usBtn = document.getElementById('ssAddTeamUs');
  const oppBtn = document.getElementById('ssAddTeamOpp');
  if (usBtn) usBtn.classList.toggle('selected', ssAddTeam === 'us');
  if (oppBtn) oppBtn.classList.toggle('selected', ssAddTeam === 'opp');

  const saveBtn = document.getElementById('ssAddSaveBtn');
  if (saveBtn) saveBtn.disabled = !ssAddTeam;

  const usFields = document.getElementById('ssAddUsFields');
  if (usFields) usFields.classList.toggle('hidden', ssAddTeam !== 'us');

  const shiftSelect = document.getElementById('ssAddShiftSelect');
  if (shiftSelect) {
    shiftSelect.innerHTML = '';
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.innerText = 'Select shift (optional)';
    if (ssAddShift === null) noneOpt.selected = true;
    shiftSelect.appendChild(noneOpt);
    const shiftSet = new Set(Array.from(shiftLineByShift.keys()));
    shiftSet.add(shiftNumber);
    const sorted = Array.from(shiftSet).sort((a, b) => a - b);
    sorted.forEach(num => {
      const opt = document.createElement('option');
      opt.value = num.toString();
      opt.innerText = 'Shift #' + num + (num === shiftNumber ? ' (current)' : '');
      if (num === ssAddShift) opt.selected = true;
      shiftSelect.appendChild(opt);
    });
  }

  const onIcePreview = document.getElementById('ssAddShiftOnIce');
  if (onIcePreview) {
    const skaters = ssAddShift !== null
      ? (shiftLineByShift.get(ssAddShift) || (ssAddShift === shiftNumber ? currentLine : [])).map(p => p.name)
      : [];
    const goalies = ssAddShift !== null
      ? (shiftGoaliesByShift.get(ssAddShift) || []).map(name => '🥅 ' + name)
      : [];
    const allNames = [...skaters, ...goalies];
    if (allNames.length > 0) {
      onIcePreview.innerText = 'On ice: ' + allNames.join(', ');
      onIcePreview.classList.remove('hidden');
    } else {
      onIcePreview.innerText = '';
      onIcePreview.classList.add('hidden');
    }
  }

  if (ssAddTeam !== 'us') return;

  const scorerContainer = document.getElementById('ssAddScorerChips');
  if (scorerContainer) {
    scorerContainer.innerHTML = '';
    roster.forEach(p => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'player-chip' + (ssAddScorer === p ? ' selected' : '');
      btn.innerText = p.name;
      btn.onclick = () => selectSsAddScorer(p);
      scorerContainer.appendChild(btn);
    });
  }

  const assistContainer = document.getElementById('ssAddAssistChips');
  if (assistContainer) {
    assistContainer.innerHTML = '';
    roster.filter(p => p !== ssAddScorer).forEach(p => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'player-chip' + (ssAddAssists.has(p) ? ' selected' : '');
      btn.innerText = p.name;
      btn.onclick = () => toggleSsAddAssist(p);
      assistContainer.appendChild(btn);
    });
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    initFromStorage,
    getState: () => ({
      roster, oppGoals: scoreBoard.oppGoals, pointer, shiftNumber, currentLine, history,
      shiftGoalsByShift: scoreSheet.shiftGoalsByShift,
      shiftAssistsByShift: scoreSheet.shiftAssistsByShift,
      shiftTimesByShift,
      shiftGoalTimesByShift: scoreSheet.shiftGoalTimesByShift,
      shiftAssistTimesByShift: scoreSheet.shiftAssistTimesByShift,
      skatersCount, activeModalPlayer, activeRosterIndex,
      usScoreModalOpen, usGoalAttrModalOpen, oppScoreModalOpen, scoreSheetModalOpen, selectedUsScorer,
      selectedUsAssists: Array.from(selectedUsAssists), showAllUsScorers, showAllUsAssists
    }),
    scoreBoard, scoreSheet,
    getCurrentShiftGoals,
    getCurrentShiftAssists,
    formatTime,
    formatDuration,
    save,
    getSlice,
    syncCurrentLine,
    getSkatersCount,
    setSkatersCount,
    handleCountChange,
    scorePlayerGoal,
    removePlayerGoal,
    scorePlayerAssist,
    removePlayerAssist,
    adjustPlayerGoal,
    adjustPlayerAssist,
    adjustPlayerPlusMinus,
    changeOppScore,
    resetGame,
    addPlayer,
    updateRosterPlayerName,
    removePlayer,
    randomizeRoster,
    nextShift,
    prevShift,
    openRosterModal,
    closeRosterModal,
    modalRosterAdjustGoal,
    modalRosterAdjustAssist,
    modalRosterAdjustPlusMinus,
    modalRosterRemovePlayer,
    toggleBenchPlayer,
    modalRosterToggleBench,
    toggleGoaliePlayer,
    modalRosterToggleGoalie,
    swapPlayers,
    openSwapModal,
    closeSwapModal,
    confirmSwapPlayer,
    toggleRosterReorder,
    reorderRoster,
    formatPlusMinus,
    formatStatsExport,
    openUsScoreModal,
    closeUsScoreModal,
    closeUsGoalAttrModal,
    openOppScoreModal,
    closeOppScoreModal,
    openScoreSheetModal,
    closeScoreSheetModal,
    removeGoalEntry,
    updateGoalEntry,
    addScoreSheetGoal,
    openScoreSheetEditModal,
    closeScoreSheetEditModal,
    saveScoreSheetEdit,
    removeCurrentScoreSheetEntry,
    openScoreSheetAddModal,
    closeScoreSheetAddModal,
    selectScoreSheetAddTeam,
    confirmScoreSheetAddGoal,
    oppScoreModalIncrement,
    oppScoreModalDecrement,
    usScoreModalIncrement,
    usScoreModalDecrement,
    selectUsScorer,
    toggleUsAssist,
    toggleShowAllScorers,
    toggleShowAllAssists,
    confirmUsGoal
  };
}
