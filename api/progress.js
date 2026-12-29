import { kv } from '@vercel/kv';
/// <reference path="../js/types.js" />

const PROGRESS_KEY = 'valerie_math_progress';
const DEFAULT_UNLOCKED = ['mult-intro', 'mult-1digit', 'add-sub', '4-place-value', '4-add-sub-estimation', '4-multiply-1digit'];
const SESSION_STATES = ['normal', 'struggling', 'cruising', 'fatigued'];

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
    if (!isPlainObject(value)) {
        return {
            streak: 0,
            mastered: false,
            firstMasteredAt: null,
            totalCorrect: 0,
            totalWrong: 0,
            difficulty: 1,
            lastAttempt: null,
            wrongAnswers: [],
            misconceptions: {},
            consecutiveCorrect: 0,
            consecutiveWrong: 0
        };
    }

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

function normalizeDaily(value) {
    const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
    if (!isPlainObject(value)) {
        return { date: null, answeredToday: 0, correctToday: 0, goal: 20, goalCelebrated: false, recentDays: [] };
    }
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

function normalizeBosses(value) {
    const bosses = {};
    if (!isPlainObject(value)) return bosses;
    Object.entries(value).forEach(([unitId, boss]) => {
        if (unitId.length === 0 || !isPlainObject(boss)) return;
        bosses[unitId] = {
            wins: toNonNegativeInteger(boss.wins),
            attempts: toNonNegativeInteger(boss.attempts),
            bestMs: typeof boss.bestMs === 'number' && Number.isFinite(boss.bestMs) && boss.bestMs > 0 ? Math.round(boss.bestMs) : null,
            bestHearts: clampInteger(boss.bestHearts, 0, 3)
        };
    });
    return bosses;
}

const FACT_KEY = /^(?:[+\-x]:\d:\d|\/:\d:[1-9])$/; // no dividing by 0
const FACT_MODES = ['+', '-', 'x', '/', 'mix'];
const isIsoDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

function normalizeFacts(value) {
    const facts = {
        stats: {},
        everMastered: [],
        daily: { date: null, ms: 0, rounds: {}, goalsPaid: 0, celebrated: false, nudged: false },
        goalDays: [],
        roundTimes: {},
        sprintBest: {},
        boss: { wins: 0, attempts: 0, bestMs: null }
    };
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

function normalizeSettings(value) {
    const factMinutes = isPlainObject(value) && [3, 5, 10, 15].includes(value.factMinutes) ? value.factMinutes : 5;
    return { factMinutes };
}

const cleanText = (value, max) => (typeof value === 'string' ? [...value.trim()].slice(0, max).join('') : '');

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
        .slice(0, 20);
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

function normalizeSession(value) {
    const defaultSession = {
        currentStreak: 0,
        questionsAnswered: 0,
        correctThisSession: 0,
        wrongThisSession: 0,
        startTime: null,
        recentResults: [],
        sessionState: 'normal',
        lastSessionMessage: null
    };
    if (!isPlainObject(value)) return defaultSession;

    return {
        currentStreak: toNonNegativeInteger(value.currentStreak),
        questionsAnswered: toNonNegativeInteger(value.questionsAnswered),
        correctThisSession: toNonNegativeInteger(value.correctThisSession),
        wrongThisSession: toNonNegativeInteger(value.wrongThisSession),
        startTime: toTimestampOrNull(value.startTime),
        recentResults: Array.isArray(value.recentResults) ? value.recentResults.filter(v => typeof v === 'boolean').slice(-20) : [],
        sessionState: SESSION_STATES.includes(value.sessionState) ? value.sessionState : 'normal',
        lastSessionMessage: typeof value.lastSessionMessage === 'string' ? value.lastSessionMessage : null
    };
}

/**
 * Normalize untrusted API input into the stored progress payload.
 *
 * @param {unknown} value
 * @returns {ProgressState|null}
 */
function normalizeProgressPayload(value) {
    if (!isPlainObject(value)) return null;
    const hasProgressShape = ['units', 'skills', 'weaknessQueue', 'totalStars', 'unlockedUnits', 'session']
        .some(key => Object.prototype.hasOwnProperty.call(value, key));
    if (!hasProgressShape) return null;

    const units = {};
    if (isPlainObject(value.units)) {
        Object.entries(value.units).forEach(([unitId, unitProgress]) => {
            if (typeof unitId === 'string' && unitId.length > 0) {
                units[unitId] = normalizeUnitProgress(unitProgress);
            }
        });
    }

    const skills = {};
    if (isPlainObject(value.skills)) {
        Object.entries(value.skills).forEach(([skillId, skillProgress]) => {
            if (typeof skillId === 'string' && skillId.length > 0) {
                skills[skillId] = normalizeSkillProgress(skillProgress);
            }
        });
    }

    const unlockedUnits = Array.isArray(value.unlockedUnits)
        ? value.unlockedUnits.filter(unitId => typeof unitId === 'string' && unitId.length > 0)
        : [];

    return {
        units,
        skills,
        weaknessQueue: normalizeWeaknessQueue(value.weaknessQueue),
        totalStars: toNonNegativeInteger(value.totalStars),
        unlockedUnits: [...new Set([...DEFAULT_UNLOCKED, ...unlockedUnits])],
        updatedAt: toNonNegativeInteger(value.updatedAt, 0),
        daily: normalizeDaily(value.daily),
        session: normalizeSession(value.session),
        bosses: normalizeBosses(value.bosses),
        storySeen: Array.isArray(value.storySeen)
            ? [...new Set(value.storySeen.filter(key => typeof key === 'string' && key.length > 0 && key.length < 64))].slice(0, 100)
            : [],
        facts: normalizeFacts(value.facts),
        settings: normalizeSettings(value.settings),
        rewards: normalizeRewards(value.rewards)
    };
}

/**
 * GET returns the stored ProgressState or null.
 * POST stores a ProgressState-compatible payload.
 */
export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method === 'GET') {
        try {
            const data = await kv.get(PROGRESS_KEY);
            return res.status(200).json(normalizeProgressPayload(data) ?? null);
        } catch (e) {
            return res.status(500).json({ error: 'Failed to load progress' });
        }
    }

    if (req.method === 'POST') {
        let body = req.body;
        if (typeof body === 'string') {
            try {
                body = JSON.parse(body);
            } catch (e) {
                return res.status(400).json({ error: 'Invalid progress payload' });
            }
        }

        try {
            const progress = normalizeProgressPayload(body);
            if (!progress) {
                return res.status(400).json({ error: 'Invalid progress payload' });
            }

            await kv.set(PROGRESS_KEY, progress);
            return res.status(200).json({ ok: true });
        } catch (e) {
            return res.status(500).json({ error: 'Failed to save progress' });
        }
    }

    return res.status(405).end();
}
