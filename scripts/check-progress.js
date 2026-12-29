#!/usr/bin/env node
/* Checks the rules that decide what counts as learning: first-try mastery, what
   opens the next unit, what earns stars, and that saves survive. Runs the real
   app code (js/adaptive.js, js/rewards.js, js/facts.js) and the real server
   code (api/progress.js) without a browser. */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(rootDir, file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

const DAY_MS = 86400000;

/**
 * The app's data layer with a save already in localStorage, offline, and a clock
 * the test can move.
 * @param {unknown} [saved]
 */
async function openApp(saved) {
    const clock = { offset: 0 };
    class TestDate extends Date {
        constructor(...args) { super(...(args.length ? args : [Date.now() + clock.offset])); }
        static now() { return Date.now() + clock.offset; }
    }
    const storage = saved === undefined ? {} : { valerie_math_progress: JSON.stringify(saved) };
    const context = vm.createContext({
        console, Math, Date: TestDate, clearTimeout() {}, setTimeout() {},
        fetch: () => Promise.reject(new Error('offline')),
        localStorage: { getItem: key => storage[key] ?? null, setItem: (key, value) => { storage[key] = value; } },
        Engine: { escapeHtml: String, Utils: {} }
    });
    for (const file of ['js/adaptive.js', 'js/skill-names.js', 'js/rewards.js', 'js/facts.js']) {
        vm.runInContext(read(file), context, { filename: file });
    }
    vm.runInContext('globalThis.app = { Adaptive, SkillNames, Rewards, Facts };', context);
    await context.app.Adaptive.load();
    return { ...context.app, clock, saved: () => JSON.parse(storage.valerie_math_progress) };
}

/** The server's cleanup of a saved payload. */
function loadServer() {
    const code = read('api/progress.js')
        .replace(/^import .*$/m, '')
        .replace('export default async function', 'async function');
    const context = vm.createContext({ console });
    vm.runInContext(`${code}\n;globalThis.normalize = normalizeProgressPayload;`, context, { filename: 'api/progress.js' });
    return payload => plain(context.normalize(plain(payload)));
}

function loadUnits() {
    const context = vm.createContext({ console, Engine: { Utils: new Proxy({}, { get: () => () => 0 }) } });
    const appCode = read('js/app.js');
    const names = [...appCode.matchAll(/const UNITS_(?:3RD|4TH) = \[([^\]]+)\]/g)]
        .flatMap(match => match[1].split(',').map(name => name.trim()).filter(Boolean));
    for (const file of fs.readdirSync(path.join(rootDir, 'js/units'))) {
        vm.runInContext(read(`js/units/${file}`), context, { filename: file });
    }
    return vm.runInContext(`[${names.join(',')}]`, context);
}

/** A save from before stars were spendable: rounds and stars per unit, no rewards or settings. */
function oldSave(units) {
    const [first, second] = units;
    const skillIds = first.getExercises().map(ex => ex.skillId);
    const skill = extra => ({
        streak: 0, mastered: false, totalCorrect: 5, totalWrong: 2, difficulty: 2, lastAttempt: 1762000000000,
        wrongAnswers: [], misconceptions: {}, consecutiveCorrect: 0, consecutiveWrong: 0, ...extra
    });
    return {
        units: { [first.id]: { completed: [0, 1, 2, 3], stars: { 0: 3, 1: 2, 2: 3, 3: 1 } }, [second.id]: { completed: [0], stars: { 0: 3 } } },
        skills: { [skillIds[0]]: skill({ streak: 4, mastered: true }), [skillIds[1]]: skill({ streak: 1 }) },
        weaknessQueue: [{ skillId: skillIds[1], unitId: first.id, addedAt: 1762000000000 }],
        totalStars: 12,
        unlockedUnits: ['mult-intro', 'mult-1digit', 'add-sub', 'division', 'fractions'],
        updatedAt: 1762000000000,
        daily: { date: '2026-11-01', answeredToday: 9, correctToday: 7, goal: 20, goalCelebrated: false, recentDays: ['2026-11-01'] },
        session: {},
        bosses: { [first.id]: { wins: 1, attempts: 2, bestMs: 61000, bestHearts: 2 } },
        storySeen: ['prologue-3rd'],
        facts: {
            stats: { 'x:7:8': [4, 3, 20758, 20758, 9, 8, 1400], '+:6:7': [0, 0, 0, 20758, 2, 1, 4100] },
            daily: { date: '2026-11-01', ms: 240000, rounds: { x: 2 }, celebrated: false },
            goalDays: ['2026-10-31'],
            sprintBest: { x: 14 },
            boss: { wins: 1, attempts: 1, bestMs: 44000 }
        }
    };
}

/** @type {[string, () => Promise<void>|void][]} */
const checks = [];
const check = (name, run) => checks.push([name, run]);

const units = loadUnits();
const normalizeOnServer = loadServer();
const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

check('every skill has a name, and every name has a skill', async () => {
    const { SkillNames } = await openApp();
    const ids = units.flatMap(unit => unit.getExercises().map(ex => ex.skillId));
    assert.equal(new Set(ids).size, ids.length, 'skill IDs must be unique across units');
    assert.deepEqual(Object.keys(SkillNames).sort(), [...ids].sort());
});

check('only first tries build mastery, and the star bonus pays once', async () => {
    const { Adaptive } = await openApp();
    for (let i = 0; i < 5; i++) Adaptive.recordCorrect('s', 'u', false);
    assert.equal(Adaptive.getState().skills.s.streak, 0);
    assert.equal(Adaptive.getState().skills.s.mastered, false);
    const master = () => [1, 2, 3].map(() => Adaptive.recordCorrect('s', 'u', true).newlyMastered);
    assert.deepEqual(master(), [false, false, true]);
    Adaptive.recordWrong('s', 'u', 1, { answer: 2 }, true);
    assert.equal(Adaptive.getState().skills.s.mastered, false);
    assert.deepEqual(master(), [false, false, false]);
    assert.equal(Adaptive.getState().skills.s.mastered, true);
});

check('the next unit opens for 60% of skills or a boss win, never for rounds', async () => {
    const [unit, next] = units.slice(2, 4); // the last unit that starts open, and the first locked one
    const ids = unit.getExercises().map(ex => ex.skillId);
    const needed = Math.ceil(ids.length * 0.6);
    const master = (Adaptive, id) => [1, 2, 3].forEach(() => Adaptive.recordCorrect(id, unit.id, true));
    const opens = Adaptive => plain(Adaptive.checkUnlocks(units).map(u => u.id));

    let { Adaptive } = await openApp();
    for (let i = 0; i < 20; i++) Adaptive.recordRound(unit.id);
    ids.slice(0, needed - 1).forEach(id => master(Adaptive, id));
    assert.deepEqual(opens(Adaptive), []);
    assert.equal(Adaptive.isUnitUnlocked(next.id), false);
    master(Adaptive, ids[needed - 1]);
    assert.deepEqual(opens(Adaptive), [next.id]);
    ids.forEach(id => Adaptive.recordWrong(id, unit.id, 1, { answer: 2 }, true));
    Adaptive.checkUnlocks(units);
    assert.equal(Adaptive.isUnitUnlocked(next.id), true, 'an open unit must not lock again');
    assert.equal(Adaptive.getUnitMastery(unit).mastered, needed, 'mastered once keeps counting');
    assert.equal(Adaptive.getUnitMastery(unit).complete, false);

    ({ Adaptive } = await openApp());
    Adaptive.recordBossResult(unit.id, { won: false, ms: 1000, hearts: 0 });
    assert.deepEqual(opens(Adaptive), []);
    Adaptive.recordBossResult(unit.id, { won: true, ms: 1000, hearts: 1 });
    assert.deepEqual(opens(Adaptive), [next.id]);
});

check('an old save keeps everything she earned', async () => {
    const before = oldSave(units);
    const { Adaptive, Rewards, Facts } = await openApp(before);
    assert.equal(Rewards.balance(), 12, 'the jar starts from the stars she has');
    before.unlockedUnits.forEach(id => assert.equal(Adaptive.isUnitUnlocked(id), true));
    assert.equal(Adaptive.getUnitMastery(units[0]).mastered, 1);
    assert.equal(Adaptive.isBossUnlocked(units[1].id), true);
    assert.equal(Adaptive.getBoss(units[0].id).wins, 1);
    assert.deepEqual(plain(Facts.stats()), before.facts.stats);
    assert.equal(Facts.sprintBest('x'), 14);
    assert.equal(Facts.goalMinutes(), 5);
    // A fact mastered before this update doesn't pay when it's answered again
    Facts.recordAnswer(Facts.byKey('x:7:8'), false, 1000);
    assert.equal(Rewards.balance(), 12);
});

check('each fact earns its star once', async () => {
    const { Facts, Rewards, clock } = await openApp();
    const fact = Facts.byKey('/:8:7');
    const fast = () => Facts.recordAnswer(fact, true, 1500);
    assert.deepEqual(plain(fast()), { newlyMastered: false, stars: 0 });
    clock.offset += DAY_MS;
    assert.deepEqual(plain(fast()), { newlyMastered: true, stars: 1 });
    Facts.recordAnswer(fact, false, 1500);
    fast(); fast();
    clock.offset += DAY_MS;
    assert.deepEqual(plain(fast()), { newlyMastered: true, stars: 0 });
    assert.equal(Rewards.balance(), 1);
});

check("today's minutes and round goals can't be farmed", async () => {
    const { Adaptive, Facts, Rewards, clock } = await openApp();
    const practice = minutes => Array.from({ length: minutes * 2 }, () => Facts.addTime(30000).reachedNow).filter(Boolean).length;
    assert.equal(practice(5), 1);
    assert.equal(Rewards.balance(), Rewards.STARS.factDay);
    Adaptive.updateSettings({ factMinutes: 10 });
    assert.equal(Facts.goalReachedToday(), true, 'a goal met today stays met');
    assert.equal(practice(10), 0, 'raising the goal must not pay twice');
    const paid = Array.from({ length: 6 }, () => Facts.payGoal());
    assert.deepEqual(paid, [2, 2, 2, 0, 0, 0]);
    clock.offset += DAY_MS;
    assert.equal(Facts.payGoal(), 2, 'round goals pay again the next day');
    assert.equal(practice(5), 0);
    assert.equal(practice(5), 1, 'the new 10-minute goal applies the next day');
});

check('Fact Dash takes turns between × and ÷, and adds + or − only when she needs it', async () => {
    const { Facts } = await openApp();
    const play = n => Array.from({ length: n }, () => { const op = Facts.recommendOp(); Facts.noteRound(op); return op; });
    assert.deepEqual(play(4).sort(), ['/', '/', 'x', 'x']);
    Facts.recordAnswer(Facts.byKey('-:8:7'), false, 2000);
    assert.equal(play(3).includes('-'), true);
});

check('the guide mentions Fact Dash once a day', async () => {
    const { Adaptive, Facts, clock } = await openApp();
    assert.deepEqual([Facts.takeNudge(), Facts.takeNudge()], [true, false]);
    assert.deepEqual(plain(Adaptive.getState().daily.recentDays), [], 'a reminder is not practice');
    clock.offset += DAY_MS;
    Facts.addTime(1000);
    assert.equal(Facts.takeNudge(), false, 'no reminder once she has started');
});

check('the ghost is her best recent round', async () => {
    const { Facts } = await openApp();
    assert.equal(Facts.ghostMs('x'), null);
    [50000, 80000, 90000, 85000, 95000].forEach(ms => Facts.recordRoundTime('x', ms));
    assert.equal(Facts.ghostMs('x'), 50000);
    Facts.recordRoundTime('x', 88000);
    assert.equal(Facts.ghostMs('x'), 80000, 'one lucky round should age out');
    assert.equal(Facts.ghostMs('/'), null);
});

check('the browser and the server clean a save the same way', async () => {
    // Play a little of everything on top of the old save, then add rewards data
    const { Adaptive, Facts, Rewards, saved } = await openApp(oldSave(units));
    ['pat-number', 'pat-shape'].forEach(id => [1, 2, 3].forEach(() => Adaptive.recordCorrect(id, 'patterns', true)));
    Adaptive.recordWrong('pat-shape', 'patterns', 4, { answer: 5 }, true);
    Facts.recordAnswer(Facts.byKey('/:8:7'), true, 1500);
    Facts.recordRoundTime('mix', 70000);
    Facts.payGoal();
    Facts.takeNudge();
    Rewards.earn(5);
    Adaptive.updateSettings({ factMinutes: 15 });
    const played = saved();
    played.rewards.goalId = 'movie';
    played.rewards.claims = [{ emoji: '👨‍👩‍👧‍👦', name: 'Family game night', cost: 100, at: 1766000000000 }];

    const malformed = {
        units: [], skills: { a: { firstMasteredAt: 'x', mastered: 'yes', difficulty: 99 }, b: { mastered: true } }, unlockedUnits: ['x', 7],
        settings: { factMinutes: 7 },
        facts: {
            stats: { '/:8:0': [1, 1, 1, 1, 1, 1, 1], '/:8:7': [1, 1, 1, 1, 1, 1, 1], '%:1:1': [] },
            everMastered: ['/:8:0', '/:8:7', '/:8:7', 3], roundTimes: { x: [1, -4, 'a', 2, 3, 4, 5, 6], '%': [1] },
            daily: { date: today(), ms: -4, goalsPaid: 'x', nudged: 1 }
        },
        rewards: {
            balance: -3, lifetime: 'x', goalId: 'gone', days: { nope: 4, '2026-12-01': 3.7 },
            items: [{ id: 'ok', name: '  Ice cream  ', emoji: '👨‍👩‍👧‍👦👨‍👩‍👧‍👦', cost: 0 }, { id: 'ok', name: 'Duplicate', cost: 5 },
                { id: 'BAD ID', name: 'x', cost: 5 }, { id: 'no-name', name: ' ', cost: 5 }, null, 'x'],
            claims: [{ name: 'Movie', cost: 1e9, at: 'x' }, { cost: 4 }]
        }
    };

    for (const [label, payload] of [['old save', oldSave(units)], ['played save', played], ['malformed save', malformed]]) {
        const app = await openApp(payload);
        app.Facts.stats(); // rolls today's facts over, as opening the app does
        const onClient = plain(app.Adaptive.getState());
        const onServer = normalizeOnServer(onClient);
        // Each side starts from the raw payload; per-visit and per-day counters reset on the client by design
        const direct = normalizeOnServer(payload);
        for (const field of ['units', 'skills', 'weaknessQueue', 'totalStars', 'unlockedUnits', 'bosses', 'storySeen', 'settings', 'rewards']) {
            assert.deepEqual(onClient[field], direct[field], `${label}: ${field} differs between browser and server`);
        }
        const { daily: clientDaily, ...clientFacts } = onClient.facts;
        const { daily: serverDaily, ...serverFacts } = direct.facts;
        assert.deepEqual(clientFacts, serverFacts, `${label}: facts differ between browser and server`);
        assert.deepEqual(Object.keys(clientDaily).sort(), Object.keys(serverDaily).sort(), `${label}: daily fact fields differ`);
        assert.deepEqual(onServer, { ...onClient, session: onServer.session }, `${label}: saving to the server loses something`);
    }

    const { rewards } = normalizeOnServer(malformed);
    assert.deepEqual(rewards.items.map(item => [item.id, item.name, item.cost]), [['ok', 'Ice cream', 1]]);
    assert.deepEqual([rewards.balance, rewards.goalId, rewards.days], [0, null, { '2026-12-01': 3 }]);
});

check('a backup restores everything', async () => {
    const { Adaptive, Facts, Rewards } = await openApp(oldSave(units));
    Rewards.earn(7);
    Facts.recordRoundTime('x', 61000);
    Adaptive.updateSettings({ factMinutes: 3 });
    const backup = plain(Adaptive.exportSnapshot());
    const other = await openApp();
    const result = await other.Adaptive.importSnapshot(backup);
    assert.equal(result.ok, true);
    assert.deepEqual(plain(other.Adaptive.exportSnapshot().progress), backup.progress);
    assert.equal(other.Rewards.balance(), 19);

    // A backup from before the star jar starts the jar from its stars
    const { rewards, settings, ...older } = plain((await openApp(oldSave(units))).Adaptive.exportSnapshot().progress);
    assert.equal(rewards, undefined);
    const restored = await openApp();
    await restored.Adaptive.importSnapshot(older);
    assert.equal(restored.Rewards.balance(), 12);
});

(async () => {
    let failed = 0;
    for (const [name, run] of checks) {
        try {
            await run();
        } catch (error) {
            failed++;
            console.error(`✗ ${name}\n  ${error.message.replace(/\n/g, '\n  ')}`);
        }
    }
    if (failed > 0) {
        console.error(`${failed} of ${checks.length} progress checks failed.`);
        process.exit(1);
    }
    console.log(`Progress OK: ${checks.length} checks on mastery, unlocks, stars, rewards and saves passed.`);
})();
