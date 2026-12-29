const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../app.js');

function createStorageMock(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    }
  };
}

let confirmReturnValue = true;

beforeEach(() => {
  global.localStorage = createStorageMock();
  confirmReturnValue = true;
  global.confirm = () => confirmReturnValue;
  app.initFromStorage();
});

describe('Suite 1: Initialization & localStorage Persistence', () => {
  it('loads default 9-player roster, oppGoals=0, and 4v4 format when localStorage is empty', () => {
    const state = app.getState();
    assert.equal(state.roster.length, 9);
    assert.equal(state.roster[0].name, '#19 Maudu');
    assert.equal(state.roster[8].name, '#46 John');
    for (const player of state.roster) {
      assert.equal(player.goals, 0);
      assert.equal(player.assists, 0);
      assert.equal(player.plusMinus, 0);
    }
    assert.equal(state.oppGoals, 0);
    assert.equal(state.skatersCount, 4);
    assert.equal(state.shiftNumber, 1);
    assert.equal(state.pointer, 0);
    assert.equal(state.currentLine.length, 4);
    assert.deepEqual(state.currentLine.map(p => p.name), [
      '#19 Maudu', '#26 Margot', '#27 Auden', '#33 Cyrus'
    ]);
  });

  it('migrates legacy string array roster from localStorage', () => {
    global.localStorage = createStorageMock({
      hockeyRoster: JSON.stringify(['#10 Alex', '#12 Sam'])
    });
    app.initFromStorage();

    const { roster, currentLine } = app.getState();
    assert.deepEqual(roster, [
      { name: '#10 Alex', goals: 0, assists: 0, plusMinus: 0 },
      { name: '#12 Sam', goals: 0, assists: 0, plusMinus: 0 }
    ]);
    assert.equal(currentLine.length, 2);
  });

  it('hydrates saved object roster and oppGoals, defaulting missing stat fields to 0', () => {
    global.localStorage = createStorageMock({
      hockeyRoster: JSON.stringify([
        { name: '#1 A', goals: 2, assists: 1, plusMinus: -1 },
        { name: '#2 B' }
      ]),
      hockeyOppGoals: '3'
    });
    app.initFromStorage();

    const { roster, oppGoals } = app.getState();
    assert.deepEqual(roster, [
      { name: '#1 A', goals: 2, assists: 1, plusMinus: -1, benched: false, isGoalie: false },
      { name: '#2 B', goals: 0, assists: 0, plusMinus: 0, benched: false, isGoalie: false }
    ]);
    assert.equal(oppGoals, 3);
  });

  it('persists roster and oppGoals to localStorage on mutations', () => {
    const { currentLine } = app.getState();
    app.scorePlayerGoal(currentLine[0]);
    app.changeOppScore(1);

    const savedRoster = JSON.parse(global.localStorage.getItem('hockeyRoster'));
    assert.equal(savedRoster[0].goals, 1);
    assert.equal(savedRoster[0].plusMinus, 0);
    assert.equal(global.localStorage.getItem('hockeyOppGoals'), '1');
  });
});

describe('Suite 2: Shift Rotation, Line Slicing & History Navigation', () => {
  it('handles getSlice edge cases (empty roster, count > length, wrap-around)', () => {
    assert.deepEqual(app.getSlice(0, 15).length, 9);
    const wrapped = app.getSlice(7, 4);
    assert.deepEqual(wrapped.map(p => p.name), [
      '#44 Theodore', '#46 John', '#19 Maudu', '#26 Margot'
    ]);

    global.localStorage = createStorageMock({ hockeyRoster: JSON.stringify([]) });
    app.initFromStorage();
    assert.deepEqual(app.getSlice(0, 4), []);
  });

  it('updates currentLine immediately when switching skatersCount between 3, 4, and 5', () => {
    app.setSkatersCount(3);
    let state = app.getState();
    assert.equal(state.currentLine.length, 3);
    assert.equal(state.shiftNumber, 1);
    assert.equal(state.pointer, 0);

    app.setSkatersCount(5);
    state = app.getState();
    assert.equal(state.currentLine.length, 5);
    assert.equal(state.shiftNumber, 1);
    assert.equal(state.pointer, 0);
  });

  it('advances pointer modulo roster length and increments shiftNumber on nextShift', () => {
    app.nextShift();
    let state = app.getState();
    assert.equal(state.shiftNumber, 2);
    assert.equal(state.pointer, 4);
    assert.deepEqual(state.currentLine.map(p => p.name), [
      '#35 Chapel', '#38 Nicolas', '#41 August', '#44 Theodore'
    ]);

    app.nextShift();
    state = app.getState();
    assert.equal(state.shiftNumber, 3);
    assert.equal(state.pointer, 8);
    assert.deepEqual(state.currentLine.map(p => p.name), [
      '#46 John', '#19 Maudu', '#26 Margot', '#27 Auden'
    ]);
  });

  it('does nothing on nextShift when roster is empty and on prevShift when history is empty', () => {
    app.prevShift();
    assert.equal(app.getState().shiftNumber, 1);

    global.localStorage = createStorageMock({ hockeyRoster: JSON.stringify([]) });
    app.initFromStorage();
    app.nextShift();
    assert.equal(app.getState().shiftNumber, 1);
    assert.equal(app.getState().history.length, 0);
  });

  it('restores prior shift state on prevShift', () => {
    app.nextShift();
    app.nextShift();
    assert.equal(app.getState().shiftNumber, 3);

    app.prevShift();
    let state = app.getState();
    assert.equal(state.shiftNumber, 2);
    assert.equal(state.pointer, 4);
    assert.deepEqual(state.currentLine.map(p => p.name), [
      '#35 Chapel', '#38 Nicolas', '#41 August', '#44 Theodore'
    ]);

    app.prevShift();
    state = app.getState();
    assert.equal(state.shiftNumber, 1);
    assert.equal(state.pointer, 0);
    assert.equal(state.history.length, 0);
  });

  it('persists per-shift goal and assist counts when navigating back and forward across shifts', () => {
    app.nextShift(); // Shift #2
    app.nextShift(); // Shift #3

    const scorerOnShift3 = app.getState().currentLine[2];
    const assisterOnShift3 = app.getState().currentLine[1];
    app.scorePlayerGoal(scorerOnShift3);
    app.scorePlayerAssist(assisterOnShift3);
    assert.equal(app.getCurrentShiftGoals().get(scorerOnShift3), 1);
    assert.equal(app.getCurrentShiftAssists().get(assisterOnShift3), 1);

    // Go back two shifts to Shift #1
    app.prevShift();
    app.prevShift();
    assert.equal(app.getState().shiftNumber, 1);
    assert.equal(app.getCurrentShiftGoals().get(scorerOnShift3) || 0, 0);
    assert.equal(app.getCurrentShiftAssists().get(assisterOnShift3) || 0, 0);

    // Advance two shifts back to Shift #3
    app.nextShift();
    app.nextShift();
    assert.equal(app.getState().shiftNumber, 3);
    assert.equal(app.getCurrentShiftGoals().get(scorerOnShift3), 1);
    assert.equal(app.getCurrentShiftAssists().get(assisterOnShift3), 1);

    // Advance to Shift #4: fresh shift has no goals or assists
    app.nextShift();
    assert.equal(app.getState().shiftNumber, 4);
    assert.equal(app.getCurrentShiftGoals().get(scorerOnShift3) || 0, 0);
    assert.equal(app.getCurrentShiftAssists().get(assisterOnShift3) || 0, 0);
  });
});

describe('Suite 3: Scoring, Goal Removal & +/- Accounting', () => {
  it('scorePlayerGoal increments scorer goals, shift goals, and +/- for all on-ice players only', () => {
    const { roster, currentLine } = app.getState();
    const scorer = currentLine[1];
    app.scorePlayerGoal(scorer);

    assert.equal(scorer.goals, 1);
    assert.equal(app.getCurrentShiftGoals().get(scorer), 1);
    for (let i = 0; i < 4; i++) {
      assert.equal(roster[i].plusMinus, 1);
    }
    for (let i = 4; i < roster.length; i++) {
      assert.equal(roster[i].plusMinus, 0);
    }
  });

  it('removePlayerGoal decrements scorer goals, shift goals, and +/- for all on-ice players', () => {
    const { roster, currentLine } = app.getState();
    const scorer = currentLine[0];
    app.scorePlayerGoal(scorer);
    app.scorePlayerGoal(scorer);
    app.removePlayerGoal(scorer);

    assert.equal(scorer.goals, 1);
    assert.equal(app.getCurrentShiftGoals().get(scorer), 1);
    for (let i = 0; i < 4; i++) {
      assert.equal(roster[i].plusMinus, 1);
    }
  });

  it('removePlayerGoal does nothing if player has 0 goals or 0 goals on the current shift', () => {
    const { currentLine } = app.getState();
    const p = currentLine[0];
    app.removePlayerGoal(p);
    assert.equal(p.goals, 0);
    assert.equal(p.plusMinus, 0);

    // Score on Shift #1, then advance to Shift #2 where p is also on ice (or manually give goal)
    app.scorePlayerGoal(p);
    app.setSkatersCount(5);
    app.nextShift(); // Shift #2
    // Adjust p's shift #1 goal shouldn't be removable via Shift #2's removePlayerGoal
    const prevGoals = p.goals;
    const prevPM = p.plusMinus;
    app.removePlayerGoal(p);
    assert.equal(p.goals, prevGoals);
    assert.equal(p.plusMinus, prevPM);
  });

  it('changeOppScore updates oppGoals, adjusts on-ice +/- inversely, and clamps at 0', () => {
    const { roster } = app.getState();
    app.changeOppScore(1);
    assert.equal(app.getState().oppGoals, 1);
    for (let i = 0; i < 4; i++) {
      assert.equal(roster[i].plusMinus, -1);
    }
    assert.equal(roster[4].plusMinus, 0);

    app.changeOppScore(-1);
    assert.equal(app.getState().oppGoals, 0);
    for (let i = 0; i < 4; i++) {
      assert.equal(roster[i].plusMinus, 0);
    }

    // Clamp at 0
    app.changeOppScore(-1);
    assert.equal(app.getState().oppGoals, 0);
    assert.equal(roster[0].plusMinus, 0);
  });

  it('scorePlayerAssist and removePlayerAssist update assists without changing goals or +/-', () => {
    const { roster, currentLine } = app.getState();
    const assister = currentLine[2];
    app.scorePlayerAssist(assister);
    app.scorePlayerAssist(assister);

    assert.equal(assister.assists, 2);
    assert.equal(app.getCurrentShiftAssists().get(assister), 2);
    for (const p of roster) {
      assert.equal(p.goals, 0);
      assert.equal(p.plusMinus, 0);
    }

    app.removePlayerAssist(assister);
    assert.equal(assister.assists, 1);
    assert.equal(app.getCurrentShiftAssists().get(assister), 1);

    // Cannot remove previous shift's assist from a new shift
    app.setSkatersCount(5);
    app.nextShift();
    app.removePlayerAssist(assister);
    assert.equal(assister.assists, 1);
  });

  it('adjustPlayerGoal, adjustPlayerAssist, and adjustPlayerPlusMinus adjust individual stats and clamp at 0', () => {
    app.adjustPlayerGoal(0, 2);
    assert.equal(app.getState().roster[0].goals, 2);
    app.adjustPlayerGoal(0, -1);
    assert.equal(app.getState().roster[0].goals, 1);
    app.adjustPlayerGoal(0, -2); // blocked because 1 + (-2) < 0
    assert.equal(app.getState().roster[0].goals, 1);

    app.adjustPlayerAssist(0, 2);
    assert.equal(app.getState().roster[0].assists, 2);
    app.adjustPlayerAssist(0, -1);
    assert.equal(app.getState().roster[0].assists, 1);
    app.adjustPlayerAssist(0, -2);
    assert.equal(app.getState().roster[0].assists, 1);

    app.adjustPlayerPlusMinus(0, -3);
    assert.equal(app.getState().roster[0].plusMinus, -3);
    app.adjustPlayerPlusMinus(0, 5);
    assert.equal(app.getState().roster[0].plusMinus, 2);
  });

  it('resetGame respects confirm cancellation and clears game state when confirmed', () => {
    app.scorePlayerGoal(app.getState().currentLine[0]);
    app.scorePlayerAssist(app.getState().currentLine[1]);
    app.changeOppScore(2);
    app.nextShift();

    confirmReturnValue = false;
    app.resetGame();
    assert.equal(app.getState().shiftNumber, 2);
    assert.equal(app.getState().oppGoals, 2);
    assert.equal(app.getState().roster[0].goals, 1);
    assert.equal(app.getState().roster[1].assists, 1);

    confirmReturnValue = true;
    app.resetGame();
    const state = app.getState();
    assert.equal(state.shiftNumber, 1);
    assert.equal(state.pointer, 0);
    assert.equal(state.oppGoals, 0);
    assert.equal(state.history.length, 0);
    assert.equal(state.shiftGoalsByShift.size, 0);
    assert.equal(state.shiftAssistsByShift.size, 0);
    assert.equal(state.roster.length, 9);
    for (const player of state.roster) {
      assert.equal(player.goals, 0);
      assert.equal(player.assists, 0);
      assert.equal(player.plusMinus, 0);
    }
  });
});

describe('Suite 4: Roster Management', () => {
  it('addPlayer trims whitespace, ignores empty names, and fills short currentLine', () => {
    app.addPlayer('   ');
    assert.equal(app.getState().roster.length, 9);

    app.addPlayer('  #99 Wayne  ');
    assert.equal(app.getState().roster.length, 10);
    assert.deepEqual(app.getState().roster[9], { name: '#99 Wayne', goals: 0, assists: 0, plusMinus: 0 });

    // Test filling currentLine when roster starts smaller than skatersCount
    global.localStorage = createStorageMock({
      hockeyRoster: JSON.stringify([{ name: '#1 A', goals: 0, plusMinus: 0 }])
    });
    app.initFromStorage();
    assert.equal(app.getState().currentLine.length, 1);
    app.addPlayer('#2 B');
    assert.equal(app.getState().currentLine.length, 2);
  });

  it('removePlayer removes player, resets pointer if out-of-bounds, and re-syncs currentLine', () => {
    app.nextShift(); // pointer = 4
    app.nextShift(); // pointer = 8 (on '#46 John')
    assert.equal(app.getState().pointer, 8);

    // Remove last player (index 8) -> pointer >= roster.length -> resets pointer to 0
    app.removePlayer(8);
    const state = app.getState();
    assert.equal(state.roster.length, 8);
    assert.equal(state.pointer, 0);
    assert.equal(state.currentLine.length, 4);
    assert.equal(state.currentLine[0].name, '#19 Maudu');
  });

  it('roster modal edits player name, adjusts goals/assists/plusMinus, removes player, and closes', () => {
    app.openRosterModal(1);
    assert.equal(app.getState().activeRosterIndex, 1);

    assert.equal(app.updateRosterPlayerName(1, '  #26 Maggie  '), true);
    assert.equal(app.updateRosterPlayerName(1, '   '), false);
    assert.equal(app.getState().roster[1].name, '#26 Maggie');

    app.modalRosterAdjustGoal(1);
    app.modalRosterAdjustAssist(1);
    app.modalRosterAdjustPlusMinus(-2);
    assert.equal(app.getState().roster[1].goals, 1);
    assert.equal(app.getState().roster[1].assists, 1);
    assert.equal(app.getState().roster[1].plusMinus, -2);

    app.closeRosterModal();
    assert.equal(app.getState().activeRosterIndex, null);

    app.openRosterModal(1);
    app.modalRosterRemovePlayer();
    assert.equal(app.getState().activeRosterIndex, null);
    assert.equal(app.getState().roster.length, 8);
    assert.equal(app.getState().roster.some(p => p.name === '#26 Maggie'), false);
  });

  it('randomizeRoster preserves all players, resets pointer and shiftGoals, and records history', () => {
    const beforeNames = app.getState().roster.map(p => p.name).sort();
    app.scorePlayerGoal(app.getState().currentLine[0]);
    app.nextShift();

    app.randomizeRoster();
    const state = app.getState();
    const afterNames = state.roster.map(p => p.name).sort();

    assert.deepEqual(afterNames, beforeNames);
    assert.equal(state.pointer, 0);
    assert.equal(state.shiftGoalsByShift.size, 0);
    assert.equal(state.history.length, 2);
    assert.equal(state.currentLine.length, 4);

    // No-op when roster has fewer than 2 players
    global.localStorage = createStorageMock({
      hockeyRoster: JSON.stringify([{ name: '#1 Solo', goals: 0, plusMinus: 0 }])
    });
    app.initFromStorage();
    app.randomizeRoster();
    assert.equal(app.getState().history.length, 0);
  });

  it('removing a player with goals does not decrement the team score (Bug #1)', () => {
    const scorer = app.getState().currentLine[0];
    app.scorePlayerGoal(scorer);
    assert.equal(app.formatStatsExport('sheets').split('\n')[1], 'Mite Gold\t1\tOpponent\t0');

    app.removePlayer(0);
    assert.equal(app.formatStatsExport('sheets').split('\n')[1], 'Mite Gold\t1\tOpponent\t0');
  });

  it('toggleBenchPlayer excludes benched player across multiple shifts and restores to original place', () => {
    const benchedPlayer = app.getState().roster[0];
    app.toggleBenchPlayer(0);

    assert.equal(benchedPlayer.benched, true);
    assert.equal(app.getState().roster.length, 9);
    assert.equal(app.getState().currentLine.length, 4);
    assert.equal(app.getState().currentLine.includes(benchedPlayer), false);

    // Advance through several shifts (wrapping around the active roster)
    for (let i = 0; i < 5; i++) {
      app.nextShift();
      assert.equal(app.getState().currentLine.length, 4);
      assert.equal(app.getState().currentLine.includes(benchedPlayer), false);
    }

    // Restore player and verify they remain at their original roster index (0)
    app.toggleBenchPlayer(0);
    assert.equal(benchedPlayer.benched, false);
    assert.equal(app.getState().roster[0], benchedPlayer);
    assert.equal(app.getState().currentLine.length, 4);

    // Advance until pointer wraps back to 0 and verify they re-enter currentLine
    while (app.getState().pointer !== 0) {
      app.nextShift();
      assert.equal(app.getState().currentLine.length, 4);
    }
    assert.equal(app.getState().currentLine.length, 4);
    assert.equal(app.getState().currentLine[0], benchedPlayer);
  });

  it('toggleGoaliePlayer exempts goalie from shift rotation without removing from roster', () => {
    const goalie = app.getState().roster[0];
    app.toggleGoaliePlayer(0);

    assert.equal(goalie.isGoalie, true);
    assert.equal(app.getState().roster.length, 9);
    assert.equal(app.getState().currentLine.length, 4);
    assert.equal(app.getState().currentLine.includes(goalie), false);

    for (let i = 0; i < 5; i++) {
      app.nextShift();
      assert.equal(app.getState().currentLine.length, 4);
      assert.equal(app.getState().currentLine.includes(goalie), false);
    }

    app.toggleGoaliePlayer(0);
    assert.equal(goalie.isGoalie, false);
  });

  it('persists goalie status and shift goalie snapshots across reloads', () => {
    const firstGoalie = app.getState().roster[0];
    app.toggleGoaliePlayer(0);
    app.nextShift(); // Shift #2 with firstGoalie
    app.scorePlayerGoal(app.getState().currentLine[0]);

    // Reload from localStorage
    app.initFromStorage();
    const reloaded = app.getState().roster[0];
    assert.equal(reloaded.isGoalie, true);
    assert.equal(reloaded.name, firstGoalie.name);

    const entries = app.scoreSheet.getEntries();
    assert.equal(entries.length, 1);
    assert.equal(entries[0].onIce[entries[0].onIce.length - 1], '🥅 ' + firstGoalie.name);
  });

  it('does not alter previous shifts onIce goalie when goalie changes later', () => {
    const firstGoalie = app.getState().roster[0];
    const secondGoalie = app.getState().roster[1];

    // Shift #1 with firstGoalie
    app.toggleGoaliePlayer(0);
    app.scorePlayerGoal(app.getState().currentLine[0]);

    // Advance to Shift #2 and switch goalie to secondGoalie
    app.nextShift();
    app.toggleGoaliePlayer(0);
    app.toggleGoaliePlayer(1);
    app.scorePlayerGoal(app.getState().currentLine[0]);

    const entries = app.scoreSheet.getEntries();
    const shift1Entry = entries.find(e => e.shiftNumber === 1);
    const shift2Entry = entries.find(e => e.shiftNumber === 2);

    assert.equal(shift1Entry.onIce[shift1Entry.onIce.length - 1], '🥅 ' + firstGoalie.name);
    assert.equal(shift2Entry.onIce[shift2Entry.onIce.length - 1], '🥅 ' + secondGoalie.name);
  });

  it('enforces single-goalie invariant by converting previous goalie to active skater', () => {
    const first = app.getState().roster[0];
    const second = app.getState().roster[1];

    app.toggleGoaliePlayer(0);
    assert.equal(first.isGoalie, true);
    assert.equal(!!second.isGoalie, false);

    // Selecting a new goalie automatically converts the previous goalie to an active skater
    app.toggleGoaliePlayer(1);
    assert.equal(first.isGoalie, false);
    assert.equal(first.benched, false);
    assert.equal(second.isGoalie, true);
    assert.equal(app.getState().roster.filter(p => p.isGoalie).length, 1);
  });

  it('swapPlayers exchanges positions in roster and updates currentLine', () => {
    const beforeFirst = app.getState().roster[0];
    const beforeFifth = app.getState().roster[4];

    assert.equal(app.swapPlayers(0, 4), true);
    assert.equal(app.getState().roster[0], beforeFifth);
    assert.equal(app.getState().roster[4], beforeFirst);
    assert.equal(app.getState().currentLine[0], beforeFifth);
    assert.equal(app.getState().currentLine.includes(beforeFirst), false);
  });

  it('reorderRoster moves player to target position and updates currentLine', () => {
    const p0 = app.getState().roster[0];
    const p1 = app.getState().roster[1];
    const p2 = app.getState().roster[2];

    assert.equal(app.reorderRoster(0, 2), true);
    assert.equal(app.getState().roster[0], p1);
    assert.equal(app.getState().roster[1], p2);
    assert.equal(app.getState().roster[2], p0);
  });
});

describe('Suite 5: Formatting & Export Logic', () => {
  it('formatPlusMinus formats positive, zero, and negative values', () => {
    assert.equal(app.formatPlusMinus(3), '+3');
    assert.equal(app.formatPlusMinus(0), '0');
    assert.equal(app.formatPlusMinus(-2), '-2');
  });

  it('formatStatsExport("sheets") outputs TSV summary, player rows, and shift rows', () => {
    app.scorePlayerGoal(app.getState().currentLine[0]);
    app.scorePlayerAssist(app.getState().currentLine[1]);
    app.changeOppScore(2);
    app.nextShift();
    app.scorePlayerGoal(app.getState().currentLine[0]);
    app.scorePlayerGoal(app.getState().currentLine[0]);

    const tsv = app.formatStatsExport('sheets');
    const lines = tsv.split('\n');
    assert.match(lines[0], /^Game Summary \(/);
    assert.equal(lines[1], 'Mite Gold\t3\tOpponent\t2');
    assert.equal(lines[2], '');
    assert.equal(lines[3], 'Player\tGoals\tAssists\t+/-');
    assert.equal(lines[4], '#19 Maudu\t1\t0\t-1');
    assert.equal(lines[5], '#26 Margot\t0\t1\t-1');
    assert.equal(lines[8], '#35 Chapel\t2\t0\t+2');
    assert.equal(lines[13], '');
    assert.equal(lines[14], 'Shift\tStart\tEnd\tDuration\tPlayers\tGF\tGA\tPM\tGoals\tAssists');
    assert.match(lines[15], /^1\t\d{2}:\d{2}:\d{2} [AP]M\t\t\t#19 Maudu, #26 Margot, #27 Auden, #33 Cyrus\t1\t2\t-1\t#19 Maudu \(\d{2}:\d{2}:\d{2} [AP]M\)\t#26 Margot \(\d{2}:\d{2}:\d{2} [AP]M\)$/);
    assert.match(lines[16], /^2\t\t\t\t#35 Chapel, #38 Nicolas, #41 August, #44 Theodore\t2\t0\t\+2\t#35 Chapel \(\d{2}:\d{2}:\d{2} [AP]M, \d{2}:\d{2}:\d{2} [AP]M\)\t$/);
  });

  it('formatStatsExport("markdown") outputs Markdown summary, player table, and shift table', () => {
    app.scorePlayerGoal(app.getState().currentLine[1]);
    app.scorePlayerAssist(app.getState().currentLine[0]);
    app.nextShift();
    app.changeOppScore(1);

    const md = app.formatStatsExport('markdown');
    const lines = md.split('\n');
    assert.match(lines[0], /^### 🏒 Game Summary \(/);
    assert.equal(lines[1], '**Final Score:** Mite Gold **1** - Opponent **1**');
    assert.equal(lines[3], '| Player | Goals | Assists | +/- |');
    assert.equal(lines[4], '| :--- | :---: | :---: | :---: |');
    assert.equal(lines[5], '| #19 Maudu | 0 | 1 | +1 |');
    assert.equal(lines[6], '| #26 Margot | 1 | 0 | +1 |');
    assert.equal(lines[14], '');
    assert.equal(lines[15], '#### Shift Summary');
    assert.equal(lines[16], '| Shift | Start | End | Duration | Players | GF | GA | PM | Goals | Assists |');
    assert.equal(lines[17], '| :---: | :---: | :---: | :---: | :--- | :---: | :---: | :---: | :--- | :--- |');
    assert.match(lines[18], /^\| 1 \| \d{2}:\d{2}:\d{2} [AP]M \| — \| — \| #19 Maudu, #26 Margot, #27 Auden, #33 Cyrus \| 1 \| 0 \| \+1 \| #26 Margot \(\d{2}:\d{2}:\d{2} [AP]M\) \| #19 Maudu \(\d{2}:\d{2}:\d{2} [AP]M\) \|$/);
    assert.equal(lines[19], '| 2 | — | — | — | #35 Chapel, #38 Nicolas, #41 August, #44 Theodore | 0 | 1 | -1 | — | — |');
  });
});

describe('Suite 6: scoreBoard & scoreSheet Abstractions', () => {
  it('scoreBoard initializes, clamps at 0, and resets', () => {
    app.scoreBoard.init('3', '2', 0);
    assert.deepEqual(app.scoreBoard.getScore(), { usGoals: 3, oppGoals: 2 });

    app.scoreBoard.addUsGoal(-5);
    assert.equal(app.scoreBoard.usGoals, 0);

    assert.equal(app.scoreBoard.addOppGoal(-3), false);
    assert.equal(app.scoreBoard.oppGoals, 2);

    app.scoreBoard.reset();
    assert.deepEqual(app.scoreBoard.getScore(), { usGoals: 0, oppGoals: 0 });
  });

  it('scoreSheet records and removes goals, assists, and oppGoals per shift', () => {
    app.scoreSheet.clear();
    const p1 = { name: '#10 Test', goals: 0, assists: 0, plusMinus: 0 };
    const p2 = { name: '#20 Mate', goals: 0, assists: 0, plusMinus: 0 };
    const line = [p1, p2];

    app.scoreSheet.recordGoal(1, p1, line, 1000);
    app.scoreSheet.recordAssist(1, p2, 1000);
    app.scoreSheet.recordOppGoal(1, 1, line);

    assert.equal(p1.goals, 1);
    assert.equal(p2.assists, 1);
    assert.equal(p1.plusMinus, 0);
    assert.equal(p2.plusMinus, 0);

    const summary = app.scoreSheet.getShiftSummary(1);
    assert.equal(summary.gf, 1);
    assert.equal(summary.ga, 1);
    assert.equal(summary.pm, '0');

    assert.equal(app.scoreSheet.removeGoal(1, p1, line), true);
    assert.equal(app.scoreSheet.removeGoal(1, p1, line), false);
    assert.equal(p1.goals, 0);
  });

  it('scoreSheet.getEntries returns sorted goal entries with scorer, time, and assists', () => {
    app.scoreSheet.clear();
    const p1 = { name: '#10 Test', goals: 0, assists: 0, plusMinus: 0 };
    const p2 = { name: '#20 Mate', goals: 0, assists: 0, plusMinus: 0 };
    const line = [p1, p2];

    app.scoreSheet.recordGoal(2, p2, line, 2000);
    app.scoreSheet.recordGoal(1, p1, line, 1000);
    app.scoreSheet.recordAssist(1, p2, 1000);
    app.scoreSheet.recordOppGoal(1, 1, line, 1500);

    const entries = app.scoreSheet.getEntries(new Map([[1, line], [2, line]]));
    assert.equal(entries.length, 3);
    assert.equal(entries[0].type, 'goal');
    assert.equal(entries[0].shiftNumber, 1);
    assert.equal(entries[0].scorer, '#10 Test');
    assert.equal(entries[0].time, 1000);
    assert.deepEqual(entries[0].assists, ['#20 Mate']);
    assert.deepEqual(entries[0].onIce, ['#10 Test', '#20 Mate']);
    assert.equal(entries[1].type, 'opp_goal');
    assert.equal(entries[1].shiftNumber, 1);
    assert.equal(entries[1].time, 1500);
    assert.deepEqual(entries[1].onIce, ['#10 Test', '#20 Mate']);
    assert.equal(entries[2].type, 'goal');
    assert.equal(entries[2].shiftNumber, 2);
    assert.equal(entries[2].scorer, '#20 Mate');
    assert.equal(entries[2].time, 2000);
    assert.deepEqual(entries[2].onIce, ['#10 Test', '#20 Mate']);

    app.openScoreSheetModal();
    assert.equal(app.getState().scoreSheetModalOpen, true);
    app.closeScoreSheetModal();
    assert.equal(app.getState().scoreSheetModalOpen, false);
  });

  it('scoreSheet persists to and hydrates from localStorage', () => {
    const state = app.getState();
    app.scorePlayerGoal(state.currentLine[0]);
    app.scorePlayerAssist(state.currentLine[1]);
    app.changeOppScore(1);

    const beforeCount = app.scoreSheet.getEntries().length;
    assert.equal(beforeCount, 2);

    // Reload from localStorage
    app.initFromStorage();
    const entries = app.scoreSheet.getEntries();
    assert.equal(entries.length, 2);
    assert.equal(entries.some(e => e.type === 'goal' && e.scorer === state.currentLine[0].name), true);
    assert.equal(entries.some(e => e.type === 'opp_goal'), true);
  });

  it('supports editing scorer (including Unattributed), removing, and adding goals via scoresheet', () => {
    const state = app.getState();
    const p1 = state.currentLine[0];
    const p2 = state.currentLine[1];

    // Add a goal directly via scoresheet for "us" team
    app.addScoreSheetGoal('us', 1, p1, [p2]);
    assert.equal(app.scoreBoard.usGoals, 1);
    assert.equal(p1.goals, 1);
    assert.equal(p2.assists, 1);

    // Edit scorer to Unattributed and remove assist
    let entries = app.scoreSheet.getEntries();
    app.updateGoalEntry(entries[0], null, []);
    assert.equal(app.scoreBoard.usGoals, 1);
    assert.equal(p1.goals, 0);
    assert.equal(p2.assists, 0);
    entries = app.scoreSheet.getEntries();
    assert.equal(entries[0].scorer, 'Unattributed');

    // Edit scorer back to p2
    app.updateGoalEntry(entries[0], p2, []);
    assert.equal(p2.goals, 1);
    entries = app.scoreSheet.getEntries();
    assert.equal(entries[0].scorer, p2.name);

    // Remove the goal from scoresheet and verify scoreboard updates
    app.removeGoalEntry(entries[0]);
    assert.equal(app.scoreBoard.usGoals, 0);
    assert.equal(p2.goals, 0);
    assert.equal(app.scoreSheet.getEntries().length, 0);

    // Add opponent goal via scoresheet and remove it
    app.addScoreSheetGoal('opp', 1);
    assert.equal(app.scoreBoard.oppGoals, 1);
    entries = app.scoreSheet.getEntries();
    assert.equal(entries[0].type, 'opp_goal');
    app.removeGoalEntry(entries[0]);
    assert.equal(app.scoreBoard.oppGoals, 0);
    assert.equal(app.scoreSheet.getEntries().length, 0);
  });
});

describe('Suite 7: Home Scoreboard Modal', () => {
  it('decrements home score, clamps at 0, and closes modal', () => {
    app.scoreBoard.init('1', '0', 0);
    app.openUsScoreModal();
    assert.equal(app.getState().usScoreModalOpen, true);

    app.usScoreModalDecrement();
    assert.equal(app.scoreBoard.usGoals, 0);
    assert.equal(app.getState().usScoreModalOpen, false);

    app.openUsScoreModal();
    app.usScoreModalDecrement();
    assert.equal(app.scoreBoard.usGoals, 0);
    assert.equal(app.getState().usScoreModalOpen, false);
  });

  it('opens stacked attribution modal on +1 and attributes scorer and assists', () => {
    const state = app.getState();
    const scorer = state.currentLine[0];
    const assister = state.currentLine[1];

    app.openUsScoreModal();
    app.usScoreModalIncrement();
    assert.equal(app.getState().usGoalAttrModalOpen, true);

    app.selectUsScorer(scorer);
    app.toggleUsAssist(assister);
    app.confirmUsGoal();

    assert.equal(app.scoreBoard.usGoals, 1);
    assert.equal(scorer.goals, 1);
    assert.equal(assister.assists, 1);
    assert.equal(app.getState().usGoalAttrModalOpen, false);
    assert.equal(app.getState().usScoreModalOpen, false);
  });

  it('allows saving an unattributed goal without a scorer', () => {
    app.openUsScoreModal();
    app.usScoreModalIncrement();
    app.confirmUsGoal();

    assert.equal(app.scoreBoard.usGoals, 1);
    assert.equal(app.getState().roster.every(p => p.goals === 0), true);
    const entries = app.scoreSheet.getEntries();
    assert.equal(entries.length, 1);
    assert.equal(entries[0].scorer, 'Unattributed');
  });

  it('records goal on scoresheet when going back a shift with prevShift', () => {
    app.nextShift();
    app.scorePlayerGoal(app.getState().currentLine[0]);
    app.prevShift();
    app.openUsScoreModal();
    app.usScoreModalIncrement();
    app.confirmUsGoal();

    assert.equal(app.scoreBoard.usGoals, 2);
    const entries = app.scoreSheet.getEntries();
    assert.equal(entries.length, 2);
    assert.equal(entries.some(e => e.shiftNumber === 1), true);
    assert.equal(entries.some(e => e.shiftNumber === 2), true);
  });

  it('resets selected scorer and assists when cancelling attribution modal', () => {
    const state = app.getState();
    app.openUsScoreModal();
    app.usScoreModalIncrement();
    app.selectUsScorer(state.currentLine[0]);
    app.toggleUsAssist(state.currentLine[1]);

    app.closeUsGoalAttrModal();
    assert.equal(app.getState().usGoalAttrModalOpen, false);
    assert.equal(app.getState().selectedUsScorer, null);
    assert.deepEqual(app.getState().selectedUsAssists, []);
  });

  it('allows selecting a non-current-line player as goal scorer', () => {
    const state = app.getState();
    const subPlayer = state.roster[6];

    app.openUsScoreModal();
    app.usScoreModalIncrement();
    app.toggleShowAllScorers();
    assert.equal(app.getState().showAllUsScorers, true);

    app.selectUsScorer(subPlayer);
    app.confirmUsGoal();

    assert.equal(app.scoreBoard.usGoals, 1);
    assert.equal(subPlayer.goals, 1);
  });

  it('allows selecting a non-current-line player for an assist', () => {
    const state = app.getState();
    const subAssister = state.roster[7];

    app.openUsScoreModal();
    app.usScoreModalIncrement();
    app.toggleShowAllAssists();
    assert.equal(app.getState().showAllUsAssists, true);

    app.toggleUsAssist(subAssister);
    app.confirmUsGoal();

    assert.equal(app.scoreBoard.usGoals, 1);
    assert.equal(subAssister.assists, 1);
  });

  it('opponent scoreboard modal increments, decrements (clamped at 0), and closes', () => {
    app.openOppScoreModal();
    assert.equal(app.getState().oppScoreModalOpen, true);

    app.oppScoreModalIncrement();
    assert.equal(app.scoreBoard.oppGoals, 1);
    assert.equal(app.getState().oppScoreModalOpen, false);

    app.openOppScoreModal();
    app.oppScoreModalDecrement();
    assert.equal(app.scoreBoard.oppGoals, 0);
    assert.equal(app.getState().oppScoreModalOpen, false);

    app.openOppScoreModal();
    app.oppScoreModalDecrement();
    assert.equal(app.scoreBoard.oppGoals, 0);
    assert.equal(app.getState().oppScoreModalOpen, false);
  });
});
