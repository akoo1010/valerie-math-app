/* ===== ADAPTIVE LEARNING SYSTEM ===== */
/* Tracks mastery, manages difficulty, and builds practice queues */
/// <reference path="./types.js" />

const Adaptive = (() => {
    const STORAGE_KEY = 'valerie_math_progress';
    const MASTERY_STREAK = 3; // first-try correct in a row to master
    const UNLOCK_SHARE = 0.6; // share of a unit's skills to master (or beat its boss) to open the next unit
    const DIFFICULTY_UP_THRESHOLD = 3; // correct in a row → harder
    const DIFFICULTY_DOWN_THRESHOLD = 2; // wrong in a row → easier

    /**
     * Per-visit session tracking. Built fresh every time — spreading a shared default
     * object would alias `recentResults`, leaking results across session resets.
     * @returns {SessionSnapshot}
     */
    function freshSession() {
        return {
            currentStreak: 0,
            questionsAnswered: 0,
            correctThisSession: 0,
            wrongThisSession: 0,
            startTime: null,
            recentResults: [],       // sliding window of last 20 booleans
            sessionState: 'normal',  // 'normal' | 'struggling' | 'cruising' | 'fatigued'
            lastSessionMessage: null
        };
    }

    /**
     * Per-day goal tracking. Unlike the session (per-visit, discarded on load),
     * this persists so "today" survives a reload and drives the day-dots.
     * @returns {DailyProgress}
     */
    function freshDaily() {
        return {
            date: null,          // 'YYYY-MM-DD' the counters below belong to
            answeredToday: 0,
            correctToday: 0,
            goal: 20,            // questions/day that count as "done for today"
            goalCelebrated: false, // so the finish-line band shows once per day
            recentDays: []       // dates practiced; the 7 most recent drive the dots
        };
    }

    /** @returns {SkillProgress} */
    function createDefaultSkill() {
        return {
            streak: 0,
            mastered: false,
            firstMasteredAt: null, // set once and kept: a later miss clears `mastered`, never this
            totalCorrect: 0,
            totalWrong: 0,
            difficulty: 1, // 1 = easy, 2 = medium, 3 = hard
            lastAttempt: null,
            wrongAnswers: [],   // [{ userAnswer, correctAnswer, timestamp }] capped at 20
            misconceptions: {}, // { 'label': count }
            consecutiveCorrect: 0, // resets when difficulty bumps up
            consecutiveWrong: 0    // resets when difficulty bumps down
        };
    }

    const FACT_MINUTE_CHOICES = [3, 5, 10, 15];

    /** Choices a grown-up makes on the "For grown-ups" page. @returns {ParentSettings} */
    function createDefaultSettings() {
        return { factMinutes: 5 };
    }

    /** @returns {ParentSettings} */
    function normalizeSettings(value) {
        const settings = createDefaultSettings();
        if (isPlainObject(value) && FACT_MINUTE_CHOICES.includes(value.factMinutes)) settings.factMinutes = value.factMinutes;
        return settings;
    }

    const MAX_REWARDS = 20;
    // Counts whole characters, so an emoji is never cut in half
    const cleanText = (value, max) => (typeof value === 'string' ? [...value.trim()].slice(0, max).join('') : '');

    /**
     * Star jar and reward list. Null means "never set up", so js/rewards.js can
     * start the jar from the stars she already earned and add the starter rewards.
     * @returns {RewardsState|null}
     */
    function normalizeRewards(value) {
        if (!isPlainObject(value)) return null;
        const seen = new Set();
        const items = (Array.isArray(value.items) ? value.items : [])
            .filter(isPlainObject)
            .map(item => ({
                id: cleanText(item.id, 24),
                emoji: cleanText(item.emoji, 8) || '🎁',
                name: cleanText(item.name, 60),
                cost: clampInteger(item.cost, 1, 9999)
            }))
            .filter(item => /^[a-z0-9-]+$/.test(item.id) && item.name.length > 0 && !seen.has(item.id) && seen.add(item.id))
            .slice(0, MAX_REWARDS);
        const claims = (Array.isArray(value.claims) ? value.claims : [])
            .filter(isPlainObject)
            .map(claim => ({
                emoji: cleanText(claim.emoji, 8) || '🎁',
                name: cleanText(claim.name, 60),
                cost: clampInteger(claim.cost, 1, 9999),
                at: toNonNegativeInteger(claim.at)
            }))
            .filter(claim => claim.name.length > 0)
            .slice(0, 50);
        const days = {};
        if (isPlainObject(value.days)) {
            Object.keys(value.days).filter(isIsoDate).sort().slice(-14)
                .forEach(day => { days[day] = toNonNegativeInteger(value.days[day]); });
        }
        const balance = toNonNegativeInteger(value.balance);
        return {
            balance,
            lifetime: Math.max(balance, toNonNegativeInteger(value.lifetime)),
            days,
            items,
            goalId: items.some(item => item.id === value.goalId) ? value.goalId : null,
            claims
        };
    }

    const DEFAULT_UNLOCKED = ['mult-intro', 'mult-1digit', 'add-sub', '4-place-value', '4-add-sub-estimation', '4-multiply-1digit'];

    /** @returns {BossProgress} */
    function createDefaultBoss() {
        return { wins: 0, attempts: 0, bestMs: null, bestHearts: 0 };
    }

    /** Fact Dash progress: per-fact stats, today's minutes, personal bests. @returns {FactsState} */
    function createDefaultFacts() {
        return {
            stats: {},           // { 'x:7:8': [fastHits, fastDays, lastFastDay, lastSeenDay, attempts, correct, lastMs] }
            everMastered: [],    // keys of facts mastered at least once (each earns its star only once)
            daily: { date: null, ms: 0, rounds: {}, goalsPaid: 0, celebrated: false, nudged: false },
            goalDays: [],        // dates the daily goal was reached (drives the streak)
            roundTimes: {},      // { 'x': [61000, …] } last few round times per mode; the best one is the ghost
            sprintBest: {},      // { '+': 23, 'x': 18, mix: 20 }
            boss: { wins: 0, attempts: 0, bestMs: null }
        };
    }

    /** @returns {ProgressState} */
    function createDefaultState() {
        return {
            units: {},
            skills: {},
            weaknessQueue: [],
            totalStars: 0, // stars from before the star jar; the jar starts from this
            unlockedUnits: [...DEFAULT_UNLOCKED],
            updatedAt: 0, // ms timestamp of the last save; used to resolve device/offline conflicts
            daily: freshDaily(),
            session: freshSession(),
            bosses: {},   // { unitId: BossProgress }
            storySeen: [], // story scenes already shown, e.g. 'prologue-3rd'
            facts: createDefaultFacts(),
            settings: createDefaultSettings(),
            rewards: null  // star jar + reward list; created on first use by js/rewards.js
        };
    }

    /** @type {ProgressState} */
    let state = createDefaultState();

    let _saveTimer = null;
    // False until load() settles. The splash stays interactive while the cloud
    // copy is fetched, so an answer given in that window would otherwise persist
    // the empty default state with a fresh updatedAt — which load() then picks as
    // "newest" and pushes to the server, wiping her real progress.
    let _loaded = false;

    function isPlainObject(value) {
        return value !== null && typeof value === 'object' && !Array.isArray(value);
    }

    function clampInteger(value, min, max) {
        if (typeof value !== 'number' || !Number.isFinite(value)) return min;
        const n = Math.trunc(value);
        return Math.min(max, Math.max(min, n));
    }

    function toNonNegativeInteger(value, fallback = 0) {
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return fallback;
        return Math.trunc(value);
    }

    function toTimestampOrNull(value) {
        return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
    }

    function isAnswerValue(value) {
        return value == null || typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean';
    }

    function normalizeStringArray(value) {
        if (!Array.isArray(value)) return [];
        return [...new Set(value.filter(item => typeof item === 'string' && item.length > 0))];
    }

    function normalizeUnitProgress(value) {
        if (!isPlainObject(value)) {
            return { completed: [], stars: {} };
        }

        const completed = Array.isArray(value.completed)
            ? [...new Set(value.completed.map(n => toNonNegativeInteger(n, -1)).filter(n => n >= 0))]
            : [];

        const stars = {};
        if (isPlainObject(value.stars)) {
            Object.entries(value.stars).forEach(([exerciseIndex, starCount]) => {
                if (/^\d+$/.test(exerciseIndex)) {
                    stars[exerciseIndex] = clampInteger(starCount, 0, 3);
                }
            });
        }

        return {
            completed,
            stars
        };
    }

    function normalizeSkillProgress(value) {
        if (!isPlainObject(value)) return createDefaultSkill();

        const wrongAnswers = Array.isArray(value.wrongAnswers)
            ? value.wrongAnswers
                .filter(record => (
                    isPlainObject(record) &&
                    isAnswerValue(record.userAnswer) &&
                    isAnswerValue(record.correctAnswer) &&
                    typeof record.timestamp === 'number' &&
                    Number.isFinite(record.timestamp)
                ))
                .slice(-20)
                .map(record => ({
                    userAnswer: record.userAnswer,
                    correctAnswer: record.correctAnswer,
                    timestamp: record.timestamp
                }))
            : [];

        const misconceptions = {};
        if (isPlainObject(value.misconceptions)) {
            Object.entries(value.misconceptions).forEach(([label, count]) => {
                if (typeof label === 'string' && label.length > 0) {
                    misconceptions[label] = toNonNegativeInteger(count);
                }
            });
        }

        const lastAttempt = toTimestampOrNull(value.lastAttempt);
        const mastered = value.mastered === true;
        return {
            streak: toNonNegativeInteger(value.streak),
            mastered,
            // Saves from before this field existed: mastered now means mastered at some point
            firstMasteredAt: toTimestampOrNull(value.firstMasteredAt) ?? (mastered ? lastAttempt ?? 0 : null),
            totalCorrect: toNonNegativeInteger(value.totalCorrect),
            totalWrong: toNonNegativeInteger(value.totalWrong),
            difficulty: clampInteger(value.difficulty, 1, 3),
            lastAttempt,
            wrongAnswers,
            misconceptions,
            consecutiveCorrect: toNonNegativeInteger(value.consecutiveCorrect),
            consecutiveWrong: toNonNegativeInteger(value.consecutiveWrong)
        };
    }

    function normalizeWeaknessQueue(value) {
        if (!Array.isArray(value)) return [];
        const seen = new Set();
        return value
            .filter(item => (
                isPlainObject(item) &&
                typeof item.skillId === 'string' &&
                item.skillId.length > 0 &&
                typeof item.unitId === 'string' &&
                item.unitId.length > 0
            ))
            .filter(item => {
                if (seen.has(item.skillId)) return false;
                seen.add(item.skillId);
                return true;
            })
            .map(item => ({
                skillId: item.skillId,
                unitId: item.unitId,
                addedAt: toNonNegativeInteger(item.addedAt, Date.now())
            }));
    }

    /** @returns {BossProgress} */
    function normalizeBossProgress(value) {
        if (!isPlainObject(value)) return createDefaultBoss();
        const bestMs = typeof value.bestMs === 'number' && Number.isFinite(value.bestMs) && value.bestMs > 0
            ? Math.round(value.bestMs) : null;
        return {
            wins: toNonNegativeInteger(value.wins),
            attempts: toNonNegativeInteger(value.attempts),
            bestMs,
            bestHearts: clampInteger(value.bestHearts, 0, 3)
        };
    }

    const FACT_KEY = /^(?:[+\-x]:\d:\d|\/:\d:[1-9])$/; // no dividing by 0
    const FACT_MODES = ['+', '-', 'x', '/', 'mix'];
    const isIsoDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

    /** @returns {FactsState} */
    function normalizeFacts(value) {
        const facts = createDefaultFacts();
        if (!isPlainObject(value)) return facts;
        if (isPlainObject(value.stats)) {
            Object.entries(value.stats).forEach(([key, s]) => {
                if (FACT_KEY.test(key) && Array.isArray(s) && s.length === 7
                    && s.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0)) {
                    facts.stats[key] = s.map(n => Math.min(Math.trunc(n), 1e9));
                }
            });
        }
        if (isPlainObject(value.daily)) {
            facts.daily.date = isIsoDate(value.daily.date) ? value.daily.date : null;
            facts.daily.ms = toNonNegativeInteger(value.daily.ms);
            facts.daily.celebrated = value.daily.celebrated === true;
            facts.daily.nudged = value.daily.nudged === true;
            facts.daily.goalsPaid = toNonNegativeInteger(value.daily.goalsPaid);
            if (isPlainObject(value.daily.rounds)) {
                FACT_MODES.forEach(m => {
                    const n = toNonNegativeInteger(value.daily.rounds[m]);
                    if (n > 0) facts.daily.rounds[m] = n;
                });
            }
        }
        facts.goalDays = Array.isArray(value.goalDays) ? [...new Set(value.goalDays.filter(isIsoDate))].slice(-60) : [];
        facts.everMastered = Array.isArray(value.everMastered)
            ? [...new Set(value.everMastered.filter(key => typeof key === 'string' && FACT_KEY.test(key)))] : [];
        if (isPlainObject(value.roundTimes)) {
            FACT_MODES.forEach(m => {
                const times = Array.isArray(value.roundTimes[m])
                    ? value.roundTimes[m].map(n => toNonNegativeInteger(n)).filter(n => n > 0).slice(-5) : [];
                if (times.length) facts.roundTimes[m] = times;
            });
        }
        if (isPlainObject(value.sprintBest)) {
            FACT_MODES.forEach(m => {
                const n = toNonNegativeInteger(value.sprintBest[m]);
                if (n > 0) facts.sprintBest[m] = n;
            });
        }
        if (isPlainObject(value.boss)) {
            facts.boss = {
                wins: toNonNegativeInteger(value.boss.wins),
                attempts: toNonNegativeInteger(value.boss.attempts),
                bestMs: typeof value.boss.bestMs === 'number' && Number.isFinite(value.boss.bestMs) && value.boss.bestMs > 0
                    ? Math.round(value.boss.bestMs) : null
            };
        }
        return facts;
    }

    function normalizeDaily(value) {
        if (!isPlainObject(value)) return freshDaily();
        const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
        const recentDays = Array.isArray(value.recentDays)
            ? [...new Set(value.recentDays.filter(isDate))].slice(-30)
            : [];
        return {
            date: isDate(value.date) ? value.date : null,
            answeredToday: toNonNegativeInteger(value.answeredToday),
            correctToday: toNonNegativeInteger(value.correctToday),
            goal: (typeof value.goal === 'number' && Number.isFinite(value.goal) && value.goal > 0)
                ? clampInteger(value.goal, 5, 100) : 20,
            goalCelebrated: value.goalCelebrated === true,
            recentDays
        };
    }

    function normalizeSession(value) {
        if (!isPlainObject(value)) return freshSession();
        const sessionState = ['normal', 'struggling', 'cruising', 'fatigued'].includes(value.sessionState)
            ? value.sessionState
            : 'normal';

        return {
            currentStreak: toNonNegativeInteger(value.currentStreak),
            questionsAnswered: toNonNegativeInteger(value.questionsAnswered),
            correctThisSession: toNonNegativeInteger(value.correctThisSession),
            wrongThisSession: toNonNegativeInteger(value.wrongThisSession),
            startTime: toTimestampOrNull(value.startTime),
            recentResults: Array.isArray(value.recentResults) ? value.recentResults.filter(v => typeof v === 'boolean').slice(-20) : [],
            sessionState,
            lastSessionMessage: typeof value.lastSessionMessage === 'string' ? value.lastSessionMessage : null
        };
    }

    /**
     * Convert unknown persisted JSON into the exact progress shape the app uses.
     * @param {unknown} value
     * @returns {ProgressState|null}
     */
    function normalizeProgressState(value) {
        if (!isPlainObject(value)) return null;
        const hasProgressShape = ['units', 'skills', 'weaknessQueue', 'totalStars', 'unlockedUnits', 'session']
            .some(key => Object.prototype.hasOwnProperty.call(value, key));
        if (!hasProgressShape) return null;

        const normalized = createDefaultState();

        if (isPlainObject(value.units)) {
            Object.entries(value.units).forEach(([unitId, unitProgress]) => {
                if (typeof unitId === 'string' && unitId.length > 0) {
                    normalized.units[unitId] = normalizeUnitProgress(unitProgress);
                }
            });
        }

        if (isPlainObject(value.skills)) {
            Object.entries(value.skills).forEach(([skillId, skillProgress]) => {
                if (typeof skillId === 'string' && skillId.length > 0) {
                    normalized.skills[skillId] = normalizeSkillProgress(skillProgress);
                }
            });
        }

        normalized.weaknessQueue = normalizeWeaknessQueue(value.weaknessQueue);
        normalized.totalStars = toNonNegativeInteger(value.totalStars);
        normalized.unlockedUnits = [...new Set([...DEFAULT_UNLOCKED, ...normalizeStringArray(value.unlockedUnits)])];
        normalized.updatedAt = toNonNegativeInteger(value.updatedAt, 0);
        normalized.daily = normalizeDaily(value.daily);
        normalized.session = normalizeSession(value.session);

        if (isPlainObject(value.bosses)) {
            Object.entries(value.bosses).forEach(([unitId, boss]) => {
                if (unitId.length > 0) normalized.bosses[unitId] = normalizeBossProgress(boss);
            });
        }
        normalized.storySeen = normalizeStringArray(value.storySeen);
        normalized.facts = normalizeFacts(value.facts);
        normalized.settings = normalizeSettings(value.settings);
        normalized.rewards = normalizeRewards(value.rewards);

        return normalized;
    }

    function save() {
        if (!_loaded) return; // see _loaded: never persist the pre-load placeholder state
        state.updatedAt = Date.now(); // stamp before persisting so both copies carry the same recency
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch (e) { /* quota exceeded */ }

        // Debounce API sync: wait 1s after last save to batch rapid updates
        clearTimeout(_saveTimer);
        _saveTimer = setTimeout(() => {
            fetch('/api/progress', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(state)
            }).catch(() => { /* ignore network errors */ });
        }, 1000);
    }

    /** @returns {Promise<ProgressState|null>} */
    async function loadFromServer() {
        // Time-box the load so a hanging or captive network can't freeze boot.
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 3000) : null;
        try {
            const res = await fetch('/api/progress', controller ? { signal: controller.signal } : undefined);
            if (res.ok) {
                return normalizeProgressState(await res.json());
            }
        } catch (e) { /* network error or 3s timeout */ }
        finally {
            if (timer) clearTimeout(timer);
        }
        return null;
    }

    /** @returns {ProgressState|null} */
    function loadFromLocal() {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            if (saved) return normalizeProgressState(JSON.parse(saved));
        } catch (e) { /* parse error */ }
        return null;
    }

    /**
     * Push the current in-memory state up to the API immediately, bypassing the
     * save debounce. Used on load when the local copy is newer than the server's
     * (e.g. an offline session whose debounced POSTs never reached KV) so the
     * server catches up instead of overwriting local progress on the next visit.
     */
    function syncUp() {
        try {
            fetch('/api/progress', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(state)
            }).catch(() => { /* ignore network errors */ });
        } catch (e) { /* ignore */ }
    }

    /**
     * Resolve progress from BOTH the API and localStorage, keeping whichever was
     * written most recently (by `updatedAt`). This prevents a stale server copy
     * from clobbering an offline session's progress — and vice versa. Resolves
     * once the winning copy is applied.
     *
     * @returns {Promise<void>}
     */
    async function load() {
        const serverState = await loadFromServer();
        const localState = loadFromLocal();

        const localNewer = !!localState &&
            (!serverState || (localState.updatedAt || 0) > (serverState.updatedAt || 0));
        const chosen = localNewer ? localState : (serverState || localState);

        if (chosen) {
            state = chosen;
            // Mirror the winning copy into localStorage.
            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* quota */ }
            // Local was ahead of the server — bring the server up to date.
            if (localNewer) syncUp();
        }

        state.session = freshSession();
        rolloverDaily(); // start "today" fresh if the saved copy is from a previous day
        _loaded = true;
    }

    /**
     * @param {string} skillId
     * @returns {SkillProgress}
     */
    function getSkill(skillId) {
        if (!state.skills[skillId]) {
            state.skills[skillId] = createDefaultSkill();
        }
        return state.skills[skillId];
    }

    /**
     * Fade the scaffold: decrement the skill's largest misconception count (and
     * drop it at zero). Called on every correct answer so a recovered skill can
     * graduate back out of 'visual' / 'worked-example' modality instead of being
     * pinned there permanently by an increment-only counter.
     *
     * @param {SkillProgress} skill
     */
    function decayTopMisconception(skill) {
        const m = skill.misconceptions;
        let top = null, topCount = 0;
        for (const label in m) {
            if (m[label] > topCount) { top = label; topCount = m[label]; }
        }
        if (top) {
            if (m[top] <= 1) delete m[top];
            else m[top] -= 1;
        }
    }

    /**
     * @param {string} unitId
     * @returns {UnitProgress}
     */
    function getUnit(unitId) {
        if (!state.units[unitId]) {
            state.units[unitId] = {
                completed: [],
                stars: {}
            };
        }
        return state.units[unitId];
    }

    /** @type {Object.<string, string[]>} */
    const _unitSkillIds = {};

    /** @param {MathUnit} unit */
    function unitSkillIds(unit) {
        return _unitSkillIds[unit.id] || (_unitSkillIds[unit.id] = unit.getExercises().map(ex => ex.skillId));
    }

    // --- Misconception Detection ---
    /**
     * @param {AnswerValue} userAnswer
     * @param {AnswerValue} correctAnswer
     * @param {string} skillId
     * @returns {string|null}
     */
    function detectGenericMisconception(userAnswer, correctAnswer, skillId) {
        if (typeof userAnswer !== 'number' || typeof correctAnswer !== 'number') return null;
        // Only label errors we can actually verify from (userAnswer, correctAnswer)
        // alone. The old 'added-instead-of-multiplied' / 'reversed-division'
        // branches fired on ANY undershoot / any nonzero wrong answer without
        // checking the operands, mislabelling most misses — units that can check
        // the operands return those labels from their own diagnose() instead.
        if (Math.abs(userAnswer - correctAnswer) === 1) return 'off-by-one';
        if (userAnswer === correctAnswer * 10 || userAnswer * 10 === correctAnswer) return 'place-value';
        return null;
    }

    // --- Session State Machine ---
    function updateSessionState() {
        const s = state.session;
        const total = s.questionsAnswered;
        const accuracy = total > 0 ? s.correctThisSession / total : 1;
        const recent = s.recentResults;

        if (total < 4) { s.sessionState = 'normal'; return; }

        if (accuracy < 0.5) { s.sessionState = 'struggling'; return; }
        if (accuracy >= 0.9 && total >= 5) { s.sessionState = 'cruising'; return; }

        if (recent.length >= 10) {
            const firstHalf = recent.slice(0, 5);
            const lastFive = recent.slice(-5);
            const firstAcc = firstHalf.filter(Boolean).length / firstHalf.length;
            const lastAcc = lastFive.filter(Boolean).length / lastFive.length;
            if (firstAcc - lastAcc >= 0.3) { s.sessionState = 'fatigued'; return; }
        }

        s.sessionState = 'normal';
    }

    // Local calendar date as 'YYYY-MM-DD'.
    function todayStr() {
        const d = new Date();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${d.getFullYear()}-${m}-${day}`;
    }

    // Reset today's counters when the calendar day changes. Does not persist by
    // itself — the caller saves, or the next save picks it up.
    function rolloverDaily() {
        const daily = state.daily;
        const today = todayStr();
        if (daily.date !== today) {
            daily.date = today;
            daily.answeredToday = 0;
            daily.correctToday = 0;
            daily.goalCelebrated = false;
        }
    }

    // Start today's Fact Dash minutes fresh when the calendar day changes.
    function rolloverFacts() {
        const today = todayStr();
        if (state.facts.daily.date !== today) {
            state.facts.daily = { date: today, ms: 0, rounds: {}, goalsPaid: 0, celebrated: false, nudged: false };
        }
    }

    // Count today as a practiced day (the 7 day-dots on the map).
    function notePracticeDay() {
        rolloverDaily();
        const daily = state.daily;
        if (!daily.recentDays.includes(daily.date)) {
            daily.recentDays.push(daily.date);
            if (daily.recentDays.length > 30) daily.recentDays = daily.recentDays.slice(-30);
        }
    }

    function recordSessionResult(isCorrect) {
        const session = state.session;
        session.currentStreak = isCorrect ? session.currentStreak + 1 : 0;
        session.questionsAnswered++;
        if (isCorrect) {
            session.correctThisSession++;
        } else {
            session.wrongThisSession++;
        }
        if (!session.startTime) session.startTime = Date.now();
        session.recentResults.push(isCorrect);
        if (session.recentResults.length > 20) session.recentResults.shift();
        updateSessionState();
    }

    return {
        load,
        /** True once saved progress has been loaded (cloud or local). */
        isLoaded() { return _loaded; },
        /** @returns {ProgressState} */
        getState() { return state; },

        /**
         * Record a correct answer for a skill.
         *
         * @param {string} skillId
         * @param {string} unitId
         * @param {boolean} [isFirstAttempt] false when she got it right on a retry
         * @returns {{streak: number, mastered: boolean, difficulty: number, newlyMastered: boolean}}
         *   newlyMastered is true only the first time ever, so its star bonus pays once
         */
        recordCorrect(skillId, unitId, isFirstAttempt = true) {
            const skill = getSkill(skillId);
            skill.lastAttempt = Date.now();

            // Fixing an answer on a retry is good learning, but it says little about
            // whether she knows the skill (on multiple choice it can be a guess). The
            // first try already recorded the miss, so a retry changes nothing here.
            if (!isFirstAttempt) {
                save();
                return { streak: skill.streak, mastered: skill.mastered, difficulty: skill.difficulty, newlyMastered: false };
            }

            skill.streak++;
            skill.consecutiveCorrect++;
            skill.consecutiveWrong = 0;
            skill.totalCorrect++;
            recordSessionResult(true);

            // Fade any logged misconception so scaffolding lifts as she recovers.
            decayTopMisconception(skill);

            // Check mastery
            let newlyMastered = false;
            if (skill.streak >= MASTERY_STREAK) {
                skill.mastered = true;
                if (skill.firstMasteredAt === null) {
                    skill.firstMasteredAt = Date.now();
                    newlyMastered = true;
                }
            }

            // Difficulty scaling up — only when threshold met, then reset the consecutive counter
            if (skill.consecutiveCorrect >= DIFFICULTY_UP_THRESHOLD && skill.difficulty < 3) {
                skill.difficulty++;
                skill.consecutiveCorrect = 0;
            }

            // Remove from weakness queue if mastered
            if (skill.mastered) {
                state.weaknessQueue = state.weaknessQueue.filter(q => q.skillId !== skillId);
            }

            save();
            return {
                streak: skill.streak,
                mastered: skill.mastered,
                difficulty: skill.difficulty,
                newlyMastered
            };
        },

        /**
         * Record a wrong answer and update misconception tracking.
         *
         * @param {string} skillId
         * @param {string} unitId
         * @param {AnswerValue} userAnswer
         * @param {ExerciseQuestion} questionData
         */
        recordWrong(skillId, unitId, userAnswer, questionData, isFirstAttempt = true) {
            const skill = getSkill(skillId);

            // Only the FIRST wrong attempt on a question mutates adaptive state.
            // The engine allows up to 3 attempts per question and re-invokes this
            // on each; counting every retry would record one miss as several
            // distinct wrongs — demoting difficulty mid-question, inflating
            // totalWrong/misconception counts, and tripping the scaffold-modality
            // escalations off a single bad guess. Retries return the current
            // snapshot without changing anything.
            if (!isFirstAttempt) {
                return {
                    streak: skill.streak,
                    difficulty: skill.difficulty,
                    hintLevel: Math.min(skill.totalWrong, 3),
                    misconceptions: skill.misconceptions,
                    lastMisconception: null
                };
            }

            skill.streak = 0; // Reset streak
            skill.consecutiveCorrect = 0;
            skill.consecutiveWrong++;
            skill.totalWrong++;
            skill.mastered = false;
            skill.lastAttempt = Date.now();
            recordSessionResult(false);

            // Misconception detection. `label` is hoisted so it can be returned
            // to the engine, which uses the misconception diagnosed on THIS answer
            // to pick a targeted hint (rather than the skill's all-time favorite).
            let label = null;
            if (userAnswer !== undefined && questionData) {
                skill.wrongAnswers.push({
                    userAnswer,
                    correctAnswer: questionData.answer,
                    timestamp: Date.now()
                });
                if (skill.wrongAnswers.length > 20) {
                    skill.wrongAnswers = skill.wrongAnswers.slice(-20);
                }

                // Use exercise-specific diagnose if provided, else generic
                if (questionData.diagnose) {
                    label = questionData.diagnose(userAnswer, questionData.answer, questionData);
                } else {
                    label = detectGenericMisconception(userAnswer, questionData.answer, skillId);
                }
                if (label) {
                    skill.misconceptions[label] = (skill.misconceptions[label] || 0) + 1;
                }
            }

            // Difficulty scaling down — only on consecutive wrongs, reset counter on bump
            if (skill.consecutiveWrong >= DIFFICULTY_DOWN_THRESHOLD && skill.difficulty > 1) {
                skill.difficulty--;
                skill.consecutiveWrong = 0;
            }

            // Add to weakness queue (avoid duplicates).
            // Skip free-practice modes (e.g. multiplication tables) — they don't belong to a unit.
            const exists = state.weaknessQueue.some(q => q.skillId === skillId);
            if (!exists && !skillId.startsWith('mult-tables')) {
                state.weaknessQueue.push({
                    skillId,
                    unitId,
                    addedAt: Date.now()
                });
            }

            save();
            return {
                streak: 0,
                difficulty: skill.difficulty,
                hintLevel: Math.min(skill.totalWrong, 3),
                misconceptions: skill.misconceptions,
                lastMisconception: label
            };
        },

        // Get current difficulty for a skill
        getDifficulty(skillId) {
            return getSkill(skillId).difficulty;
        },

        /** Count a finished round of a unit (the first one wakes its boss). */
        recordRound(unitId) {
            const { completed } = getUnit(unitId);
            let next = completed.length;
            while (completed.includes(next)) next++;
            if (completed.length < 99) completed.push(next);
            save();
        },

        /** Rounds of this unit she has finished. */
        getRoundsPlayed(unitId) {
            return state.units[unitId] ? state.units[unitId].completed.length : 0;
        },

        // Check if a unit is unlocked
        isUnitUnlocked(unitId) {
            return state.unlockedUnits.includes(unitId);
        },

        /**
         * Open the next unit once she has shown she knows this one: its boss is
         * beaten, or enough of its skills are mastered. Finishing rounds alone
         * doesn't count, and a unit that is already open never locks again.
         *
         * @param {MathUnit[]} allUnits in map order
         * @returns {MathUnit[]} units opened by this call
         */
        checkUnlocks(allUnits) {
            const opened = [];
            for (let i = 0; i < allUnits.length - 1; i++) {
                const unit = allUnits[i], next = allUnits[i + 1];
                if (!state.unlockedUnits.includes(unit.id) || state.unlockedUnits.includes(next.id)) continue;
                const progress = this.getUnitMastery(unit);
                if (progress.mastered >= progress.needed || this.getBoss(unit.id).wins > 0) {
                    state.unlockedUnits.push(next.id);
                    opened.push(next);
                }
            }
            if (opened.length) save();
            return opened;
        },

        /**
         * How much of a unit she knows. A skill she mastered once keeps counting
         * after a later miss, but shows as 'refresh' until she masters it again.
         *
         * @param {MathUnit} unit
         * @returns {{mastered: number, total: number, needed: number, percent: number, complete: boolean, skills: {id: string, streak: number, status: 'mastered'|'refresh'|'learning'}[]}}
         */
        getUnitMastery(unit) {
            const skills = unitSkillIds(unit).map(id => {
                const skill = state.skills[id];
                const status = skill && skill.mastered ? 'mastered'
                    : skill && skill.firstMasteredAt !== null ? 'refresh' : 'learning';
                return { id, streak: skill ? Math.min(skill.streak, MASTERY_STREAK) : 0, status };
            });
            const mastered = skills.filter(s => s.status !== 'learning').length;
            return {
                mastered,
                total: skills.length,
                needed: Math.ceil(skills.length * UNLOCK_SHARE),
                percent: Math.round((mastered / skills.length) * 100),
                complete: skills.every(s => s.status === 'mastered'),
                skills
            };
        },

        /** @returns {WeaknessQueueItem[]} */
        getWeaknessQueue() {
            return [...state.weaknessQueue];
        },

        // --- Settings and rewards (js/rewards.js owns the rules) ---

        /** @returns {ParentSettings} */
        getSettings() { return { ...state.settings }; },

        /** @param {Partial<ParentSettings>} patch invalid values fall back to the default */
        updateSettings(patch) {
            state.settings = normalizeSettings({ ...state.settings, ...patch });
            save();
        },

        /**
         * Live star jar and reward list. The first call on a save without one starts
         * the jar from the stars she earned before it existed, so nothing is lost.
         *
         * @param {RewardItem[]} starterItems
         * @returns {RewardsState}
         */
        getRewardsState(starterItems) {
            if (!state.rewards) {
                state.rewards = normalizeRewards({
                    balance: state.totalStars, lifetime: state.totalStars, items: starterItems, goalId: null, claims: []
                });
                save();
            }
            return state.rewards;
        },

        /** Persist changes made to the object from getRewardsState (cleaned the same way a load would). */
        commitRewards() {
            state.rewards = normalizeRewards(state.rewards);
            save();
        },

        // --- Daily goal API ---
        /**
         * Count one resolved question toward today's goal. Call once per question
         * (not per attempt). Returns today's progress and whether THIS question
         * tipped her across the goal.
         *
         * @param {boolean} wasCorrect
         */
        recordDailyQuestion(wasCorrect) {
            rolloverDaily();
            const daily = state.daily;
            const before = daily.answeredToday;
            daily.answeredToday++;
            if (wasCorrect) daily.correctToday++;
            if (!daily.recentDays.includes(daily.date)) {
                daily.recentDays.push(daily.date);
                if (daily.recentDays.length > 30) daily.recentDays = daily.recentDays.slice(-30);
            }
            save();
            return {
                answeredToday: daily.answeredToday,
                goal: daily.goal,
                justReached: before < daily.goal && daily.answeredToday >= daily.goal
            };
        },

        /** @returns {{date:string|null, answeredToday:number, correctToday:number, goal:number, goalCelebrated:boolean, reached:boolean}} */
        getDaily() {
            rolloverDaily();
            const d = state.daily;
            return {
                date: d.date,
                answeredToday: d.answeredToday,
                correctToday: d.correctToday,
                goal: d.goal,
                goalCelebrated: d.goalCelebrated,
                reached: d.answeredToday >= d.goal
            };
        },

        // Mark today's goal celebration as shown, so the finish-line band appears once.
        markGoalCelebrated() {
            state.daily.goalCelebrated = true;
            save();
        },

        /**
         * Booleans for the last `n` calendar days (oldest first), true if practiced.
         * @param {number} [n]
         * @returns {boolean[]}
         */
        getRecentDayDots(n = 7) {
            const practiced = new Set(state.daily.recentDays);
            const base = new Date();
            const out = [];
            for (let i = n - 1; i >= 0; i--) {
                const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i);
                const m = String(d.getMonth() + 1).padStart(2, '0');
                const day = String(d.getDate()).padStart(2, '0');
                out.push(practiced.has(`${d.getFullYear()}-${m}-${day}`));
            }
            return out;
        },

        // Get encouragement message based on performance
        getEncouragement(isCorrect) {
            const correct = [
                "Amazing job, Valerie! 🌟",
                "You're a math superstar! ⭐",
                "Nailed it! Keep going! 🎉",
                "Wow, you're so smart! 🧠✨",
                "Perfect, Valerie! 💪",
                "You're on fire! 🔥",
                "Incredible work! 🏆",
                "That's the way to do it! 🎯",
                "You make math look easy! 😎",
                "Brilliant, Valerie! 💎"
            ];
            const incorrect = [
                "Your brain just grew a little! 🧠",
                "Every mistake teaches something new! 🌱",
                "That's how scientists learn — by testing ideas! 🔬",
                "Ooh, interesting! Let's think about this! 🤔",
                "You're training your brain right now! 💪",
                "Great effort! Learning takes practice! 🌟",
                "Not yet — but you're getting closer! 📈",
                "Mistakes are proof you're trying! ✨"
            ];
            const arr = isCorrect ? correct : incorrect;
            return arr[Math.floor(Math.random() * arr.length)];
        },

        // Get recovery message (correct after wrong attempts)
        getRecoveryMessage() {
            const recovery = [
                "You figured it out! That's real learning! 🌟",
                "See? You CAN do it! Persistence pays off! 💪",
                "You didn't give up — and THAT is what matters! 🏆",
                "Your brain just made a new connection! 🧠✨",
                "From tricky to triumph! Amazing! 🎉"
            ];
            return recovery[Math.floor(Math.random() * recovery.length)];
        },

        // Get streak messages
        getStreakMessage() {
            const s = state.session.currentStreak;
            if (s >= 10) return "🔥 UNSTOPPABLE! 10 in a row!";
            if (s >= 7) return "🌟 AMAZING STREAK! 7 in a row!";
            if (s >= 5) return "⚡ On a roll! 5 in a row!";
            if (s >= 3) return "✨ Nice streak! 3 in a row!";
            return null;
        },

        // --- Misconception API ---
        getTopMisconception(skillId) {
            const m = getSkill(skillId).misconceptions;
            let top = null, topCount = 0;
            for (const label in m) {
                if (m[label] > topCount) { top = label; topCount = m[label]; }
            }
            return top;
        },

        // --- Session State API ---
        getSessionState() {
            return state.session.sessionState || 'normal';
        },

        /** @returns {SessionMessage|null} */
        getSessionMessage() {
            const ss = state.session.sessionState;
            const last = state.session.lastSessionMessage;
            if (ss === last) return null;
            state.session.lastSessionMessage = ss;
            switch (ss) {
                case 'struggling':
                    return { type: 'struggling', text: "Let's slow down a bit! You've got this!", icon: '🐢' };
                case 'cruising':
                    return { type: 'cruising', text: "You're doing amazing! Want to try harder ones?", icon: '⭐' };
                case 'fatigued':
                    return { type: 'fatigued', text: "Great work today! Maybe take a short break?", icon: '☕' };
                default:
                    return null;
            }
        },

        // --- Backup API ---
        /**
         * Build a serializable snapshot of everything worth restoring:
         * unit completion, skill mastery, the wrong-answer / misconception
         * "study notes" that drive Practice Zone, and the unlock list.
         * The in-memory session is deliberately omitted — it's per-device.
         *
         * @returns {{ format: 'valerie-math-progress', version: number, exportedAt: string, progress: Omit<ProgressState, 'session'> }}
         */
        exportSnapshot() {
            const progress = {
                units: JSON.parse(JSON.stringify(state.units)),
                skills: JSON.parse(JSON.stringify(state.skills)),
                weaknessQueue: JSON.parse(JSON.stringify(state.weaknessQueue)),
                totalStars: state.totalStars,
                unlockedUnits: [...state.unlockedUnits],
                bosses: JSON.parse(JSON.stringify(state.bosses)),
                storySeen: [...state.storySeen],
                facts: JSON.parse(JSON.stringify(state.facts)),
                settings: { ...state.settings },
                // Left out until the jar exists, so restoring starts it from totalStars
                ...(state.rewards ? { rewards: JSON.parse(JSON.stringify(state.rewards)) } : {})
            };
            return {
                format: 'valerie-math-progress',
                version: 1,
                exportedAt: new Date().toISOString(),
                progress
            };
        },

        /**
         * Restore a snapshot produced by exportSnapshot (or a bare ProgressState).
         * Writes localStorage immediately and POSTs to /api/progress so the
         * restore propagates to Vercel KV — no need to wait on the save debounce.
         *
         * @param {unknown} parsed Parsed JSON from the user-supplied backup file.
         * @returns {Promise<{ ok: true, synced: boolean } | { ok: false, error: string }>}
         */
        async importSnapshot(parsed) {
            const candidate = isPlainObject(parsed) && isPlainObject(parsed.progress)
                ? parsed.progress
                : parsed;
            const normalized = normalizeProgressState(candidate);
            if (!normalized) {
                return { ok: false, error: "That file doesn't look like a Valerie's Math backup." };
            }

            state = normalized;
            state.session = freshSession();
            state.updatedAt = Date.now(); // a restore is the newest write, so it wins on the next load

            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* quota */ }

            // Sync immediately so a reload (or a different browser) sees the restored state.
            let synced = true;
            try {
                const res = await fetch('/api/progress', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(state)
                });
                synced = res.ok;
            } catch (e) {
                synced = false;
            }

            return { ok: true, synced };
        },

        // --- Boss battle & story API ---

        /**
         * Read-only boss record (never materializes an entry).
         * @param {string} unitId
         * @returns {BossProgress}
         */
        getBoss(unitId) {
            return state.bosses[unitId] ? { ...state.bosses[unitId] } : createDefaultBoss();
        },

        /** A unit's boss wakes up once she has finished one round of that unit. */
        isBossUnlocked(unitId) {
            const unit = state.units[unitId];
            return !!unit && unit.completed.length >= 1;
        },

        /**
         * @param {string} unitId
         * @param {{won: boolean, ms: number, hearts: number}} result
         * @returns {{firstWin: boolean, newRecord: boolean, previousBestMs: number|null}}
         */
        recordBossResult(unitId, { won, ms, hearts }) {
            const boss = state.bosses[unitId] || (state.bosses[unitId] = createDefaultBoss());
            boss.attempts++;
            const previousBestMs = boss.bestMs;
            let firstWin = false, newRecord = false;
            if (won) {
                firstWin = boss.wins === 0;
                boss.wins++;
                if (boss.bestMs === null || ms < boss.bestMs) {
                    newRecord = boss.bestMs !== null;
                    boss.bestMs = Math.round(ms);
                }
                boss.bestHearts = Math.max(boss.bestHearts, hearts);
            }
            save();
            return { firstWin, newRecord, previousBestMs };
        },

        /** @param {string[]} unitIds */
        countBossWins(unitIds) {
            return unitIds.filter(id => (state.bosses[id]?.wins || 0) > 0).length;
        },

        /** @param {string} key */
        hasSeenStory(key) {
            return state.storySeen.includes(key);
        },

        /** @param {string} key */
        markStorySeen(key) {
            if (!state.storySeen.includes(key)) {
                state.storySeen.push(key);
                save();
            }
        },

        // --- Fact Dash API (js/facts.js reads and updates this) ---

        /** Live Fact Dash state, with today's counters rolled over. @returns {FactsState} */
        getFactsState() {
            rolloverFacts();
            return state.facts;
        },

        /**
         * Persist Fact Dash changes and count today as a practice day.
         * @param {{practiced?: boolean}} [opts] practiced: false for bookkeeping that isn't practice
         */
        commitFacts({ practiced = true } = {}) {
            if (practiced) notePracticeDay();
            save();
        },

        // --- Modality API ---
        /**
         * @param {string} skillId
         * @returns {ExerciseModality}
         */
        getModality(skillId) {
            const skill = getSkill(skillId);
            const sessionState = state.session.sessionState;

            // Struggling session: always worked-example
            if (sessionState === 'struggling') return 'worked-example';

            // Misconceptions detected: use visual scaffolding
            const misconceptionCount = Object.values(skill.misconceptions || {}).reduce((a, b) => a + b, 0);
            if (misconceptionCount >= 2) return 'visual';

            // Skill has more wrongs than rights: worked-example
            if (skill.totalWrong > skill.totalCorrect && skill.totalWrong >= 3) return 'worked-example';

            return 'practice';
        }
    };
})();
