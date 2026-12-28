import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

import { isSkyGeneratedName } from "../workers/game-stats/src/social-profile-names.mjs";

import { readHomeScript } from "./helpers/home-scripts.mjs";

const root = new URL("../", import.meta.url);

const extractSource = (source, startMarker, endMarker) => {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(start, -1, `Missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `Missing source marker: ${endMarker}`);
  return source.slice(start, end).trim();
};

const jsonClone = (value) => JSON.parse(JSON.stringify(value));

const waitFor = async (predicate, message) => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail(message);
};

test("empty and normalized stats cover every player rank, record, and global Top 3", async () => {
  const source = await readHomeScript("gameStats");
  const dataSource = extractSource(
    source,
    "const createGameStatsEmptyMinesweeperWins =",
    "\n\nconst createGameStatsEventId",
  );
  const context = vm.createContext({ URLSearchParams });

  vm.runInContext(
    [
      'const GAME_STATS_ROHIN_NEKO_AVATAR_ICON = "assets/neko-assets/sprites/yawn1.png";',
      "const GAME_STATS_MAX_NAME_REROLLS = 10;",
      'const GAME_STATS_DIFFICULTIES = Object.freeze(["beginner", "intermediate", "expert"]);',
      'const GAME_STATS_SUDOKU_DIFFICULTIES = Object.freeze(["easy", "medium", "hard", "expert", "master", "extreme"]);',
      'const GAME_STATS_SNAKE_BOARD_SIZES = Object.freeze(["10", "16", "20", "24"]);',
      'const GAME_STATS_HINT_BUCKETS = Object.freeze(["noHints", "withHints"]);',
      dataSource,
      "globalThis.createEmptyGameStatsDataForTest = createEmptyGameStatsData;",
      "globalThis.normalizeGameStatsDataForTest = normalizeGameStatsData;",
    ].join("\n"),
    context,
  );

  const minesweeperDifficulties = ["beginner", "intermediate", "expert"];
  const snakeBoardSizes = ["10", "16", "20", "24"];
  const sudokuDifficulties = ["easy", "medium", "hard", "expert", "master", "extreme"];
  const currentPlayerId = "player-current-record";
  const icon = "assets/app-icons/ico/user_card.ico";
  const createEntry = (category, index, metric, playerId = `player-public-${index}`) => ({
    eventId: `event-${category}-${index}`,
    playerId,
    name: playerId === currentPlayerId ? "Current Player" : `Public ${index}`,
    icon,
    metric,
    metricKind: category.startsWith("snake") ? "score" : "seconds",
    occurredAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
  });
  const ascendingTopFive = (category) =>
    Array.from({ length: 5 }, (_, index) => createEntry(category, index + 1, index + 10));
  const descendingTopFive = (category) =>
    Array.from({ length: 5 }, (_, index) => createEntry(category, index + 1, 50 - index));
  const playerRank = { rank: 7, totalPlayers: 12 };

  const empty = jsonClone(context.createEmptyGameStatsDataForTest());
  const normalizedEmpty = jsonClone(context.normalizeGameStatsDataForTest({}));
  assert.equal(normalizedEmpty.acknowledgementsAvailable, false);
  const legacyAcknowledgments = jsonClone(
    context.normalizeGameStatsDataForTest({
      eventIds: ["event-legacy-confirmed", "event-legacy-confirmed", "invalid"],
    }),
  );
  assert.equal(legacyAcknowledgments.acknowledgementsAvailable, true);
  assert.deepEqual(legacyAcknowledgments.acknowledgedEventIds, ["event-legacy-confirmed"]);
  const modernAcknowledgments = jsonClone(
    context.normalizeGameStatsDataForTest({
      eventIds: ["event-legacy-confirmed"],
      acknowledgedEventIds: [],
    }),
  );
  assert.equal(modernAcknowledgments.acknowledgementsAvailable, true);
  assert.deepEqual(modernAcknowledgments.acknowledgedEventIds, []);
  for (const data of [empty, normalizedEmpty]) {
    for (const difficulty of minesweeperDifficulties) {
      assert.deepEqual(data.playerRanks.minesweeper[difficulty], {
        rank: null,
        totalPlayers: 0,
      });
      assert.equal(data.playerRecords.minesweeper[difficulty], null);
    }
    assert.deepEqual(data.playerRanks.solitaire, { rank: null, totalPlayers: 0 });
    assert.equal(data.playerRecords.solitaire, null);
    for (const size of snakeBoardSizes) {
      assert.deepEqual(data.playerRanks.snake[size], { rank: null, totalPlayers: 0 });
      assert.equal(data.playerRecords.snake[size], null);
    }
    for (const difficulty of sudokuDifficulties) {
      assert.deepEqual(data.playerRanks.sudoku[difficulty], {
        rank: null,
        totalPlayers: 0,
      });
      assert.equal(data.playerRecords.sudoku[difficulty], null);
    }
  }

  const rawData = {
    generatedAt: "2026-07-25T00:00:00.000Z",
    playerTotals: {
      minesweeper: {
        wins: { beginner: 9, intermediate: "invalid", expert: -2 },
      },
      solitaire: { wins: 12.9 },
      snake: {
        totalGamesPlayed: 17,
        gamesPlayed: { 10: 4, 16: 5, 20: null, 24: -1 },
      },
      sudoku: {
        wins: {
          easy: { noHints: 3, withHints: 2 },
          medium: { noHints: "invalid", withHints: 1 },
        },
      },
    },
    leaderboards: {
      minesweeper: Object.fromEntries(
        minesweeperDifficulties.map((difficulty) => [
          difficulty,
          ascendingTopFive(`minesweeper-${difficulty}`),
        ]),
      ),
      solitaire: descendingTopFive("solitaire"),
      snake: Object.fromEntries(
        snakeBoardSizes.map((size) => [size, descendingTopFive(`snake-${size}`)]),
      ),
      sudoku: Object.fromEntries(
        sudokuDifficulties.map((difficulty) => [
          difficulty,
          ascendingTopFive(`sudoku-${difficulty}`),
        ]),
      ),
    },
    playerRanks: {
      minesweeper: Object.fromEntries(
        minesweeperDifficulties.map((difficulty) => [difficulty, playerRank]),
      ),
      solitaire: playerRank,
      snake: Object.fromEntries(snakeBoardSizes.map((size) => [size, playerRank])),
      sudoku: Object.fromEntries(sudokuDifficulties.map((difficulty) => [difficulty, playerRank])),
    },
    playerRecords: {
      minesweeper: Object.fromEntries(
        minesweeperDifficulties.map((difficulty, index) => [
          difficulty,
          createEntry(`current-minesweeper-${difficulty}`, 1, 90 + index, currentPlayerId),
        ]),
      ),
      solitaire: createEntry("current-solitaire", 1, 5, currentPlayerId),
      snake: Object.fromEntries(
        snakeBoardSizes.map((size, index) => [
          size,
          createEntry(`current-snake-${size}`, 1, 5 + index, currentPlayerId),
        ]),
      ),
      sudoku: Object.fromEntries(
        sudokuDifficulties.map((difficulty, index) => [
          difficulty,
          createEntry(`current-sudoku-${difficulty}`, 1, 90 + index, currentPlayerId),
        ]),
      ),
    },
  };
  const normalized = jsonClone(
    context.normalizeGameStatsDataForTest(rawData, {
      solitaireLeaderboardDirection: "desc",
    }),
  );

  const assertIndependentTopThree = (entries) => {
    assert.equal(entries.length, 3);
    assert.equal(
      entries.some((entry) => entry.playerId === currentPlayerId),
      false,
    );
  };
  assert.deepEqual(normalized.playerTotals.minesweeper.wins, {
    beginner: 9,
    intermediate: 0,
    expert: 0,
  });
  assert.equal(normalized.playerTotals.solitaire.wins, 12);
  assert.deepEqual(normalized.playerTotals.snake, {
    totalGamesPlayed: 17,
    gamesPlayed: { 10: 4, 16: 5, 20: 0, 24: 0 },
  });
  assert.deepEqual(normalized.playerTotals.sudoku.wins.easy, {
    noHints: 3,
    withHints: 2,
  });
  assert.deepEqual(normalized.playerTotals.sudoku.wins.medium, {
    noHints: 0,
    withHints: 1,
  });
  for (const difficulty of minesweeperDifficulties) {
    assertIndependentTopThree(normalized.leaderboards.minesweeper[difficulty]);
    assert.deepEqual(normalized.playerRanks.minesweeper[difficulty], playerRank);
    assert.equal(normalized.playerRecords.minesweeper[difficulty].playerId, currentPlayerId);
  }
  assertIndependentTopThree(normalized.leaderboards.solitaire);
  assert.deepEqual(normalized.playerRanks.solitaire, playerRank);
  assert.equal(normalized.playerRecords.solitaire.playerId, currentPlayerId);
  assert.equal(normalized.playerRecords.solitaire.metric, 5);
  for (const size of snakeBoardSizes) {
    assertIndependentTopThree(normalized.leaderboards.snake[size]);
    assert.deepEqual(normalized.playerRanks.snake[size], playerRank);
    assert.equal(normalized.playerRecords.snake[size].playerId, currentPlayerId);
  }
  for (const difficulty of sudokuDifficulties) {
    assertIndependentTopThree(normalized.leaderboards.sudoku[difficulty]);
    assert.deepEqual(normalized.playerRanks.sudoku[difficulty], playerRank);
    assert.equal(normalized.playerRecords.sudoku[difficulty].playerId, currentPlayerId);
  }
});

test("confirmed events keep every total current until the server acknowledges their ids", async () => {
  const source = await readHomeScript("gameStats");
  const incrementSource = extractSource(
    source,
    "const incrementGameStatsTotals =",
    "\n\nconst applyGameStatsEventToData",
  );
  const confirmationSource = extractSource(
    source,
    "const applyConfirmedGameStatsEventToTotals =",
    "\n\nconst updateGameStatsSudokuBestTime",
  );
  const context = vm.createContext({
    isGameStatsPublishableProfile: (profile) => isSkyGeneratedName(profile?.name),
  });

  vm.runInContext(
    [
      "const normalizeGameStatsEvent = (event) => event ? { ...event } : null;",
      "const createTotals = () => ({",
      "  minesweeper: { wins: { beginner: 0, intermediate: 0, expert: 0 } },",
      "  solitaire: { wins: 0 },",
      "  snake: { totalGamesPlayed: 0, gamesPlayed: { '10': 0, '16': 0, '20': 0, '24': 0 } },",
      "  sudoku: { wins: { easy: { noHints: 0, withHints: 0 } } },",
      "});",
      "const createData = () => ({",
      "  eventIds: [],",
      "  acknowledgedEventIds: [],",
      "  acknowledgementsAvailable: false,",
      "  totals: createTotals(),",
      "  playerTotals: createTotals(),",
      "  leaderboards: { solitaire: [] },",
      "  playerRanks: { solitaire: { rank: null, totalPlayers: 0 } },",
      "  playerRecords: { solitaire: null },",
      "});",
      "const compareGameStatsLeaderboardEntries = (_direction, first, second) => second.metric - first.metric;",
      "const gameStatsConfirmedEvents = new Map();",
      "const GAME_STATS_MAX_PENDING_ACKNOWLEDGMENTS = 32;",
      "let gameStatsGlobalState = createData();",
      "let gameStatsGlobalPlayerTotalsAvailable = true;",
      "let gameStatsProfile = { id: 'player-current' };",
      "gameStatsGlobalState.leaderboards.solitaire.push(",
      "  { playerId: 'player-leading', metric: 0, occurredAt: '2026-01-01T00:00:00.000Z' },",
      "  { playerId: 'player-current', metric: 0, occurredAt: '2026-01-02T00:00:00.000Z' },",
      ");",
      "gameStatsGlobalState.playerRanks.solitaire = { rank: 2, totalPlayers: 2 };",
      incrementSource,
      confirmationSource,
      "globalThis.applyConfirmed = applyConfirmedGameStatsEventToTotals;",
      "globalThis.markConfirmed = markGameStatsEventConfirmed;",
      "globalThis.reconcile = reconcileConfirmedGameStatsEvents;",
      "globalThis.createDataForTest = createData;",
      "globalThis.readState = () => ({ data: gameStatsGlobalState, confirmedIds: [...gameStatsConfirmedEvents.keys()] });",
    ].join("\n"),
    context,
  );

  const currentProfile = {
    id: "player-current",
    name: "Current Player",
    icon: "assets/app-icons/ico/user_card.ico",
  };
  const events = [
    {
      id: "event-confirmed-minesweeper",
      game: "minesweeper",
      difficulty: "beginner",
      profile: currentProfile,
    },
    {
      id: "event-confirmed-solitaire",
      game: "solitaire",
      profile: currentProfile,
    },
    {
      id: "event-confirmed-snake",
      game: "snake",
      boardSize: "16",
      profile: currentProfile,
    },
    {
      id: "event-confirmed-sudoku",
      game: "sudoku",
      difficulty: "easy",
      hintBucket: "noHints",
      profile: currentProfile,
    },
  ];
  assert.equal(context.markConfirmed(null), false);
  events.forEach((event) => {
    assert.equal(context.markConfirmed(event), true);
  });
  assert.equal(context.markConfirmed(events[1]), false);

  let state = jsonClone(context.readState());
  assert.deepEqual(
    state.confirmedIds,
    events.map(({ id }) => id),
  );
  assert.deepEqual(state.data.totals, state.data.playerTotals);
  assert.equal(state.data.totals.minesweeper.wins.beginner, 1);
  assert.equal(state.data.totals.solitaire.wins, 1);
  assert.equal(state.data.totals.snake.totalGamesPlayed, 1);
  assert.equal(state.data.totals.snake.gamesPlayed["16"], 1);
  assert.equal(state.data.totals.sudoku.wins.easy.noHints, 1);
  assert.equal(state.data.playerRecords.solitaire.metric, 1);
  assert.equal(state.data.leaderboards.solitaire[0].playerId, currentProfile.id);
  assert.equal(state.data.leaderboards.solitaire[0].metric, 1);
  assert.equal(state.data.playerRanks.solitaire.rank, 1);

  const unmatchedPlayer = context.createDataForTest();
  context.applyConfirmed(
    unmatchedPlayer,
    {
      id: "event-confirmed-other-player",
      game: "minesweeper",
      difficulty: "beginner",
      profile: { ...currentProfile, id: "player-other" },
    },
    { playerId: currentProfile.id, playerTotalsAvailable: true },
  );
  assert.equal(unmatchedPlayer.totals.minesweeper.wins.beginner, 1);
  assert.equal(unmatchedPlayer.playerTotals.minesweeper.wins.beginner, 0);

  const unavailablePlayerTotals = context.createDataForTest();
  context.applyConfirmed(unavailablePlayerTotals, events[1], {
    playerId: currentProfile.id,
    playerTotalsAvailable: false,
  });
  assert.equal(unavailablePlayerTotals.totals.solitaire.wins, 1);
  assert.equal(unavailablePlayerTotals.playerTotals.solitaire.wins, 0);
  assert.equal(unavailablePlayerTotals.playerRecords.solitaire, null);

  const stale = context.createDataForTest();
  context.reconcile(stale, {
    playerId: currentProfile.id,
    playerTotalsAvailable: true,
    requestedAcknowledgmentIds: events.map(({ id }) => id),
  });
  assert.equal(stale.totals.solitaire.wins, 1);
  assert.equal(stale.playerTotals.solitaire.wins, 1);
  assert.deepEqual(
    jsonClone(context.readState()).confirmedIds,
    events.map(({ id }) => id),
  );

  const partlyAcknowledged = context.createDataForTest();
  partlyAcknowledged.acknowledgementsAvailable = true;
  partlyAcknowledged.acknowledgedEventIds.push(events[0].id, events[1].id);
  partlyAcknowledged.totals.minesweeper.wins.beginner = 1;
  partlyAcknowledged.totals.solitaire.wins = 1;
  partlyAcknowledged.playerTotals.minesweeper.wins.beginner = 1;
  partlyAcknowledged.playerTotals.solitaire.wins = 1;
  context.reconcile(partlyAcknowledged, {
    playerId: currentProfile.id,
    playerTotalsAvailable: true,
    requestedAcknowledgmentIds: events.map(({ id }) => id),
  });
  assert.deepEqual(jsonClone(context.readState()).confirmedIds, [events[2].id, events[3].id]);
  assert.equal(partlyAcknowledged.totals.minesweeper.wins.beginner, 1);
  assert.equal(partlyAcknowledged.totals.solitaire.wins, 1);
  assert.equal(partlyAcknowledged.totals.snake.gamesPlayed["16"], 1);
  assert.equal(partlyAcknowledged.totals.sudoku.wins.easy.noHints, 1);

  const acknowledged = context.createDataForTest();
  acknowledged.acknowledgementsAvailable = true;
  acknowledged.acknowledgedEventIds.push(events[2].id, events[3].id);
  acknowledged.totals.snake.totalGamesPlayed = 1;
  acknowledged.totals.snake.gamesPlayed["16"] = 1;
  acknowledged.totals.sudoku.wins.easy.noHints = 1;
  acknowledged.playerTotals.snake.totalGamesPlayed = 1;
  acknowledged.playerTotals.snake.gamesPlayed["16"] = 1;
  acknowledged.playerTotals.sudoku.wins.easy.noHints = 1;
  context.reconcile(acknowledged, {
    playerId: currentProfile.id,
    playerTotalsAvailable: true,
    requestedAcknowledgmentIds: [events[2].id, events[3].id],
  });
  assert.deepEqual(jsonClone(context.readState()).confirmedIds, []);
  assert.equal(acknowledged.totals.snake.gamesPlayed["16"], 1);
  assert.equal(acknowledged.playerTotals.sudoku.wins.easy.noHints, 1);
  const overflowEvents = Array.from({ length: 40 }, (_, index) => ({
    ...events[0],
    id: `event-confirmed-bound-${index}`,
  }));
  overflowEvents.forEach((event) => {
    context.markConfirmed(event);
  });
  assert.deepEqual(
    jsonClone(context.readState()).confirmedIds,
    overflowEvents.slice(-32).map(({ id }) => id),
  );
});

test("a saved profile is attached to a non-leaderboard Solitaire win without client-only fields", async () => {
  const source = await readHomeScript("gameStats");
  const eventProfileSource = extractSource(
    source,
    "const normalizeGameStatsEventProfile =",
    "\n\nconst normalizeGameStatsLeaderboardEntries",
  );
  const recordEventSource = extractSource(
    source,
    "const gameStatsCanonicalMetricGroups =",
    "\n\nconst formatGameStatsCounter",
  );
  const context = vm.createContext({
    isGameStatsPublishableProfile: (profile) => isSkyGeneratedName(profile?.name),
  });

  vm.runInContext(
    [
      "const normalizeGameStatsProfile = (profile) => profile ? { ...profile } : null;",
      eventProfileSource,
      'let gameStatsProfile = { id: "player-saved-profile", name: "Mira", icon: "assets/app-icons/ico/user_card.ico", rerollCount: 7 };',
      "let gameStatsLocalResetGeneration = 0;",
      "const gameStatsLocalState = {};",
      "const gameStatsGlobalState = {};",
      "let queuedSubmission = null;",
      "let appliedEvent = null;",
      "let saveCalls = 0;",
      "let syncCalls = 0;",
      "let resolveSession;",
      "const pendingSession = new Promise((resolve) => { resolveSession = resolve; });",
      "const normalizeGameStatsEvent = (event) => event ? { ...event } : null;",
      "const gameStatsEventBeatsPersonalRecord = () => false;",
      "const gameStatsEventQualifiesForLeaderboard = () => false;",
      'const requestGameStatsProfile = async () => { throw new Error("saved profiles must not prompt"); };',
      "const applyGameStatsEventToData = (_data, event) => { appliedEvent = { ...event }; return true; };",
      "const updateGameStatsSudokuBestTime = () => {};",
      "const getGameStatsSession = async () => pendingSession;",
      "const isGameStatsSessionExpired = (session) => new Date(session?.expiresAt || '').getTime() <= Date.now();",
      "const queueGameStatsSubmission = (event, session) => { queuedSubmission = { event: { ...event }, session }; };",
      "const saveGameStatsLocalState = () => { saveCalls += 1; };",
      'let gameStatsSyncMessage = "";',
      'let gameStatsSyncState = "initial";',
      "const renderGameStatsWindows = () => {};",
      "const setGameStatsSyncState = (state, { message = '' } = {}) => { gameStatsSyncState = state; gameStatsSyncMessage = message; };",
      "const syncQueuedGameStats = async () => { syncCalls += 1; };",
      "const playGameStatsRecordHandoff = async () => {};",
      recordEventSource,
      "globalThis.recordGameStatsEventForTest = recordGameStatsEvent;",
      'globalThis.resolveSessionForTest = () => resolveSession({ session: { id: "session-solitaire", token: "token-solitaire", expiresAt: new Date(Date.now() + 60_000).toISOString() }, status: 201 });',
      "globalThis.readRecordState = () => ({ appliedEvent, queuedSubmission, saveCalls, syncCalls });",
    ].join("\n"),
    context,
  );

  const recordPromise = context.recordGameStatsEventForTest(
    {
      id: "event-solitaire-saved-profile",
      game: "solitaire",
      type: "win",
      occurredAt: new Date().toISOString(),
      metric: 88,
      metricKind: "moves",
    },
    "solitaire-session",
  );

  const expectedProfile = {
    id: "player-saved-profile",
    name: "Mira",
    icon: "assets/app-icons/ico/user_card.ico",
  };
  const pendingState = jsonClone(context.readRecordState());
  assert.deepEqual(pendingState.appliedEvent.profile, expectedProfile);
  assert.equal(pendingState.saveCalls, 1);
  assert.equal(pendingState.queuedSubmission, null);

  context.resolveSessionForTest();
  await recordPromise;
  const state = jsonClone(context.readRecordState());

  assert.deepEqual(state.appliedEvent.profile, expectedProfile);
  assert.deepEqual(state.queuedSubmission.event.profile, expectedProfile);
  assert.equal(state.queuedSubmission.event.profile.rerollCount, undefined);
  assert.equal(state.saveCalls, 1);
  assert.equal(state.syncCalls, 1);
});

test("queue sync strips profile metadata, removes legacy entries, refreshes, and preserves warnings", async () => {
  const source = await readHomeScript("gameStats");
  const eventProfileSource = extractSource(
    source,
    "const normalizeGameStatsEventProfile =",
    "\n\nconst normalizeGameStatsLeaderboardEntries",
  );
  const syncSource = extractSource(
    source,
    "const refreshGameStatsGlobalState =",
    "\n\nconst recordGameStatsEvent",
  );
  const context = vm.createContext({ URLSearchParams });

  vm.runInContext(
    [
      "const normalizeGameStatsProfile = (profile) => profile ? { ...profile } : null;",
      eventProfileSource,
      'let gameStatsProfile = { id: "player-saved-profile", name: "Mira", icon: "assets/app-icons/ico/user_card.ico", rerollCount: 7 };',
      "let gameStatsGlobalState = null;",
      'let gameStatsSyncMessage = "";',
      'let gameStatsSyncState = "initial";',
      "let gameStatsSyncInProgress = false;",
      "let gameStatsSyncRequested = false;",
      "let gameStatsSyncPromise = null;",
      "let gameStatsManualRefreshInProgress = false;",
      'const GAME_STATS_API_PROTOCOL = "2";',
      "const GAME_STATS_MAX_PENDING_ACKNOWLEDGMENTS = 32;",
      "const gameStatsConfirmedEvents = new Map();",
      `let gameStatsSubmissionQueue = ${JSON.stringify([
        {
          event: {
            id: "event-solitaire-publish",
            game: "solitaire",
            type: "win",
            occurredAt: new Date().toISOString(),
            metric: 88,
            metricKind: "moves",
            profile: {
              id: "player-saved-profile",
              name: "Mira",
              icon: "assets/app-icons/ico/user_card.ico",
              rerollCount: 7,
            },
          },
          session: {
            id: "session-solitaire-publish",
            token: "token-solitaire-publish",
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
          },
        },
        {
          event: {
            id: "event-solitaire-legacy",
            game: "solitaire",
            type: "win",
            occurredAt: new Date().toISOString(),
            metric: 99,
            metricKind: "moves",
            profile: {
              id: "player-saved-profile",
              name: "Mira",
              icon: "assets/app-icons/ico/user_card.ico",
              rerollCount: 7,
            },
          },
          session: null,
        },
      ])};`,
      "const eventRequests = [];",
      "const statsPaths = [];",
      "let saveCalls = 0;",
      "let renderCalls = 0;",
      "const isGameStatsBackendConfigured = () => true;",
      "const fetchGameStatsApi = async (path, options) => {",
      '  if (path === "/events") {',
      "    eventRequests.push(JSON.parse(options.body));",
      "    return { ok: true, status: 201, json: async () => ({ ok: true, applied: true }) };",
      "  }",
      "  statsPaths.push(path);",
      '  return { ok: true, status: 200, json: async () => ({ marker: "fresh-global-stats" }) };',
      "};",
      "const readGameStatsApiJson = async (response) => response.json();",
      "const normalizeGameStatsData = (payload) => ({ ...payload });",
      "const reconcileConfirmedGameStatsEvents = (data) => data;",
      "const markGameStatsEventConfirmed = () => {};",
      "const getAdministratorEventHeaders = () => ({});",
      "const isGameStatsSessionExpired = (session) => new Date(session?.expiresAt || '').getTime() <= Date.now();",
      'const GAME_STATS_ROHIN_NEKO_PROFILE = { id: "player-rohin-neko" };',
      "const saveGameStatsSubmissionQueue = () => { saveCalls += 1; };",
      "const renderGameStatsWindows = () => { renderCalls += 1; };",
      "const setGameStatsSyncState = (state, { message = '' } = {}) => {",
      "  gameStatsSyncState = state;",
      "  gameStatsSyncMessage = message || (state === 'ready' ? 'Global stats are up to date.' : state);",
      "  renderGameStatsWindows();",
      "};",
      source.slice(
        source.indexOf("const GAME_STATS_PROFILE_NAME_BLOCKLIST ="),
        source.indexOf("const GAME_STATS_SKY_NAME_GENERATOR_URL"),
      ),
      "const isGameStatsAdministratorProfile = () => false;",
      syncSource,
      "globalThis.syncQueuedGameStatsForTest = syncQueuedGameStats;",
      "globalThis.readSyncState = () => ({ gameStatsSubmissionQueue, gameStatsGlobalState, gameStatsSyncMessage, gameStatsSyncState, gameStatsSyncInProgress, eventRequests, statsPaths, saveCalls, renderCalls });",
    ].join("\n"),
    context,
  );

  await context.syncQueuedGameStatsForTest();

  const state = jsonClone(context.readSyncState());
  assert.deepEqual(state.gameStatsSubmissionQueue, []);
  assert.equal(state.gameStatsSyncInProgress, false);
  assert.equal(state.eventRequests.length, 1);
  assert.deepEqual(state.eventRequests[0].event.profile, {
    id: "player-saved-profile",
    name: "Mira",
    icon: "assets/app-icons/ico/user_card.ico",
  });
  assert.equal(state.eventRequests[0].event.profile.rerollCount, undefined);
  assert.deepEqual(state.statsPaths, ["/stats?protocol=2&playerId=player-saved-profile&fresh=1"]);
  assert.deepEqual(state.gameStatsGlobalState, { marker: "fresh-global-stats" });
  assert.equal(state.gameStatsSyncState, "ready");
  assert.equal(
    state.gameStatsSyncMessage,
    "Local stats are saved. A result without a verified game session cannot be published.",
  );
  assert.equal(state.saveCalls, 1);
  assert.equal(state.renderCalls, 4);
});

test("an overlapping sync coalesces and discards a response for the prior profile", async () => {
  const source = await readHomeScript("gameStats");
  const syncSource = extractSource(
    source,
    "const refreshGameStatsGlobalState =",
    "\n\nconst recordGameStatsEvent",
  );
  const context = vm.createContext({ URLSearchParams });

  vm.runInContext(
    [
      "let gameStatsProfile = null;",
      "let gameStatsGlobalState = null;",
      'let gameStatsSyncMessage = "";',
      'let gameStatsSyncState = "initial";',
      "let gameStatsSyncInProgress = false;",
      "let gameStatsSyncRequested = false;",
      "let gameStatsSyncPromise = null;",
      "let gameStatsManualRefreshInProgress = false;",
      'const GAME_STATS_API_PROTOCOL = "2";',
      "const GAME_STATS_MAX_PENDING_ACKNOWLEDGMENTS = 32;",
      "const gameStatsConfirmedEvents = new Map();",
      "let gameStatsSubmissionQueue = [];",
      "const statsPaths = [];",
      "const pendingStatsResponses = [];",
      "let saveCalls = 0;",
      "let renderCalls = 0;",
      "let reconcileCalls = 0;",
      "const isGameStatsBackendConfigured = () => true;",
      "const fetchGameStatsApi = async (path) => {",
      "  statsPaths.push(path);",
      "  return new Promise((resolve) => {",
      "    pendingStatsResponses.push(() => resolve({",
      "      ok: true,",
      "      status: 200,",
      "      json: async () => ({ marker: `fresh-global-stats-${statsPaths.length}` }),",
      "    }));",
      "  });",
      "};",
      "const readGameStatsApiJson = async (response) => response.json();",
      "const normalizeGameStatsData = (payload) => ({ ...payload });",
      "const reconcileConfirmedGameStatsEvents = (data) => { reconcileCalls += 1; return data; };",
      "const markGameStatsEventConfirmed = () => {};",
      "const saveGameStatsSubmissionQueue = () => { saveCalls += 1; };",
      "const renderGameStatsWindows = () => { renderCalls += 1; };",
      "const setGameStatsSyncState = (state, { message = '' } = {}) => {",
      "  gameStatsSyncState = state;",
      "  gameStatsSyncMessage = message || state;",
      "  renderGameStatsWindows();",
      "};",
      source.slice(
        source.indexOf("const GAME_STATS_PROFILE_NAME_BLOCKLIST ="),
        source.indexOf("const GAME_STATS_SKY_NAME_GENERATOR_URL"),
      ),
      "const isGameStatsAdministratorProfile = () => false;",
      syncSource,
      "globalThis.syncQueuedGameStatsForTest = syncQueuedGameStats;",
      "globalThis.resolveNextStatsResponse = () => pendingStatsResponses.shift()?.();",
      "globalThis.setProfileForTest = (profile) => { gameStatsProfile = profile; };",
      "globalThis.refreshForTest = refreshGameStatsGlobalState;",
      "globalThis.setPendingForTest = (ids) => { gameStatsConfirmedEvents.clear(); ids.forEach(id => gameStatsConfirmedEvents.set(id, {})); };",
      "globalThis.readSyncState = () => ({ gameStatsGlobalState, gameStatsSyncInProgress, gameStatsSyncRequested, statsPaths, pendingResponseCount: pendingStatsResponses.length, reconcileCalls, saveCalls, renderCalls });",
    ].join("\n"),
    context,
  );

  const firstSync = context.syncQueuedGameStatsForTest();
  await waitFor(
    () => context.readSyncState().pendingResponseCount === 1,
    "the first sync should wait for its global stats refresh",
  );

  const overlappingSync = context.syncQueuedGameStatsForTest();
  assert.equal(overlappingSync, firstSync);
  let state = jsonClone(context.readSyncState());
  assert.equal(state.gameStatsSyncInProgress, true);
  assert.equal(state.gameStatsSyncRequested, true);
  assert.deepEqual(state.statsPaths, ["/stats?protocol=2"]);

  context.setProfileForTest({ id: "player-switched-profile" });
  context.resolveNextStatsResponse();
  await waitFor(
    () => context.readSyncState().statsPaths.length === 2,
    "the overlapping request should start one coalesced sync rerun",
  );

  state = jsonClone(context.readSyncState());
  assert.equal(state.gameStatsSyncInProgress, true);
  assert.equal(state.gameStatsSyncRequested, false);
  assert.equal(state.pendingResponseCount, 1);
  assert.equal(state.reconcileCalls, 0);
  assert.equal(state.gameStatsGlobalState, null);

  context.resolveNextStatsResponse();
  await Promise.all([firstSync, overlappingSync]);

  state = jsonClone(context.readSyncState());
  assert.deepEqual(state.statsPaths, [
    "/stats?protocol=2",
    "/stats?protocol=2&playerId=player-switched-profile",
  ]);
  assert.equal(state.gameStatsSyncInProgress, false);
  assert.equal(state.gameStatsSyncRequested, false);
  assert.equal(state.pendingResponseCount, 0);
  assert.equal(state.reconcileCalls, 1);
  assert.deepEqual(state.gameStatsGlobalState, { marker: "fresh-global-stats-2" });
  assert.equal(state.saveCalls, 2);
  assert.equal(state.renderCalls, 6);
  const overflowIds = Array.from({ length: 40 }, (_, index) => `event-request-bound-${index}`);
  context.setPendingForTest(overflowIds);
  const freshRead = context.refreshForTest({ fresh: true });
  await waitFor(
    () => context.readSyncState().pendingResponseCount === 1,
    "the bounded request should be awaiting its response",
  );
  const query = new URL(context.readSyncState().statsPaths.at(-1), "https://stats.test")
    .searchParams;
  assert.deepEqual(query.getAll("pendingEventId"), overflowIds.slice(-32));
  assert.equal(query.get("fresh"), "1");
  context.resolveNextStatsResponse();
  await freshRead;
});
