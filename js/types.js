/*
 * Shared JSDoc contracts for the vanilla JavaScript app.
 * This file is intentionally documentation-only; it is not loaded by index.html.
 */

/**
 * @typedef {number|string|boolean|null} AnswerValue
 */

/**
 * @typedef {'multiple-choice'|'input'|'grid-click'|'fraction-click'|'true-false'} QuestionType
 */

/**
 * @typedef {'practice'|'visual'|'worked-example'} ExerciseModality
 */

/**
 * @typedef {Object} QuestionOption
 * @property {string} label
 * @property {AnswerValue} value
 */

/**
 * A generated question consumed by Engine.renderQuestion.
 *
 * @typedef {Object} ExerciseQuestion
 * @property {QuestionType} type
 * @property {string} [questionText]
 * @property {string} [subText]
 * @property {string} [visual]
 * @property {string} [visualClass]
 * @property {(element: HTMLElement) => void} [visualInit]
 * @property {AnswerValue} answer
 * @property {(QuestionOption|AnswerValue)[]} [options]
 * @property {string} [inputPrefix]
 * @property {string} [inputSuffix]
 * @property {string} [hint1]
 * @property {string} [hint2]
 * @property {string} [hint3]
 * @property {string} [workedExample]
 * @property {(userAnswer: AnswerValue) => boolean} [checkAnswer]
 * @property {(userAnswer: AnswerValue, correctAnswer: AnswerValue, question: ExerciseQuestion) => string|null} [diagnose]
 * @property {Object.<string, string>} [misconceptionHints]
 * @property {string} [skillId]
 * @property {number} [gridRows]
 * @property {number} [gridCols]
 * @property {number} [targetCount]
 * @property {number} [parts]
 * @property {number} [targetNumerator]
 * @property {number} [targetDenominator]
 */

/**
 * @typedef {Object} ExerciseDefinition
 * @property {string} skillId
 * @property {string} [_sourceUnitId]
 * @property {(difficulty: number, modality: ExerciseModality) => ExerciseQuestion} generate
 */

/**
 * @typedef {'swim'|'gd'|'craft'|'monster'|'dance'} MathUnitTheme
 */

/**
 * @typedef {Object} MathUnit
 * @property {string} id
 * @property {string} title
 * @property {string} [icon]
 * @property {MathUnitTheme} theme
 * @property {string} [description]
 * @property {number} exerciseCount
 * @property {() => ExerciseDefinition[]} getExercises
 */

/**
 * Navigation callbacks supplied by App so Engine can avoid direct App coupling.
 *
 * @typedef {Object} EngineNavigation
 * @property {(id: string) => void} showScreen
 * @property {() => MathUnit[]} getAllUnits
 * @property {() => void} showMap
 * @property {() => void} repeatLastPractice
 * @property {(unit: MathUnit) => string} resultsExtras extra results-screen buttons (HTML) for a finished unit round
 * @property {(unit: MathUnit) => string} unitProgress what's left to open the next unit (HTML)
 */

/**
 * @typedef {{ kind: 'weakness' } | { kind: 'mult', table: number|'mixed' }} PracticeSelection
 */

/**
 * @typedef {'normal'|'struggling'|'cruising'|'fatigued'} SessionState
 */

/**
 * @typedef {Object} SessionSnapshot
 * @property {number} currentStreak
 * @property {number} questionsAnswered
 * @property {number} correctThisSession
 * @property {number} wrongThisSession
 * @property {number|null} startTime
 * @property {boolean[]} recentResults
 * @property {SessionState} sessionState
 * @property {SessionState|null} lastSessionMessage
 */

/**
 * @typedef {Object} WrongAnswerRecord
 * @property {AnswerValue} userAnswer
 * @property {AnswerValue} correctAnswer
 * @property {number} timestamp
 */

/**
 * @typedef {Object} SkillProgress
 * @property {number} streak first-try right answers in a row
 * @property {boolean} mastered three in a row; a miss clears it
 * @property {number|null} firstMasteredAt when it was first mastered; never cleared
 * @property {number} totalCorrect first-try right answers
 * @property {number} totalWrong
 * @property {1|2|3} difficulty
 * @property {number|null} lastAttempt
 * @property {WrongAnswerRecord[]} wrongAnswers
 * @property {Object.<string, number>} misconceptions
 * @property {number} consecutiveCorrect
 * @property {number} consecutiveWrong
 */

/**
 * @typedef {Object} UnitProgress
 * @property {number[]} completed
 * @property {Object.<string, number>} stars
 */

/**
 * @typedef {Object} WeaknessQueueItem
 * @property {string} skillId
 * @property {string} unitId
 * @property {number} addedAt
 */

/**
 * Stored locally and synced as the /api/progress payload.
 *
 * @typedef {Object} ProgressState
 * @property {Object.<string, UnitProgress>} units
 * @property {Object.<string, SkillProgress>} skills
 * @property {WeaknessQueueItem[]} weaknessQueue
 * @property {number} totalStars
 * @property {string[]} unlockedUnits
 * @property {number} updatedAt ms timestamp of the last save; resolves cross-device / offline conflicts
 * @property {DailyProgress} daily
 * @property {SessionSnapshot} session
 * @property {Object.<string, BossProgress>} bosses boss battle record per unit id
 * @property {string[]} storySeen story scenes already shown (e.g. 'prologue-3rd')
 * @property {FactsState} facts Fact Dash progress
 * @property {ParentSettings} settings
 * @property {RewardsState|null} rewards null until js/rewards.js first uses it
 */

/**
 * @typedef {Object} ParentSettings
 * @property {3|5|10|15} factMinutes daily Fact Dash goal
 */

/**
 * @typedef {Object} RewardItem
 * @property {string} id
 * @property {string} emoji
 * @property {string} name
 * @property {number} cost price in stars
 */

/**
 * @typedef {Object} RewardsState
 * @property {number} balance stars in the jar
 * @property {number} lifetime stars ever earned
 * @property {Object.<string, number>} days stars earned per day, last 14 days
 * @property {RewardItem[]} items
 * @property {string|null} goalId the reward she is saving for
 * @property {{emoji: string, name: string, cost: number, at: number}[]} claims newest first
 */

/** @typedef {'x'|'/'|'+'|'-'} FactOp */
/** @typedef {FactOp|'mix'} FactMode */

/**
 * A small goal for one Fact Dash round.
 *
 * @typedef {Object} RoundGoal
 * @property {'streak'|'fast'|'tricky'|'master'|'ghost'} kind
 * @property {number} target
 * @property {string} text
 * @property {string[]} [keys] the facts that count, for 'tricky'
 */

/**
 * One single-digit fact. Subtraction and division facts are the inverse of a
 * family: key '-:8:7' is 15 − 7 = 8 and '/:8:7' is 56 ÷ 7 = 8.
 *
 * @typedef {Object} Fact
 * @property {string} key 'x:7:8', '/:8:7', '+:6:7', '-:8:7'
 * @property {FactOp} op
 * @property {number} a
 * @property {number} b
 * @property {number} left the first number shown
 * @property {number} right the second number shown
 * @property {number} answer
 * @property {string} text e.g. '7 × 8'
 * @property {string} tip strategy shown after a miss
 */

/**
 * @typedef {Object} FactsState
 * @property {Object.<string, number[]>} stats per fact: [fastHits, fastDays, lastFastDay, lastSeenDay, attempts, correct, lastMs]
 * @property {string[]} everMastered facts mastered at least once
 * @property {{date: string|null, ms: number, rounds: Object.<string, number>, goalsPaid: number, celebrated: boolean, nudged: boolean}} daily
 * @property {string[]} goalDays dates the daily goal was reached
 * @property {Object.<string, number[]>} roundTimes last 5 round times per mode, in ms
 * @property {Object.<string, number>} sprintBest best 60-second sprint score per mode
 * @property {{wins: number, attempts: number, bestMs: number|null}} boss fact boss record
 */

/**
 * @typedef {Object} BossProgress
 * @property {number} wins
 * @property {number} attempts
 * @property {number|null} bestMs fastest winning battle, in ms of answering time
 * @property {number} bestHearts most hearts left in a win (3 = flawless)
 */

/**
 * @typedef {Object} WorldStory
 * @property {string} title
 * @property {{name: string, emoji: string}} guide
 * @property {{name: string, emoji: string}} villain
 * @property {{name: string, plural: string, emoji: string}} item
 * @property {string[]} prologue
 * @property {string[]} finale
 */

/**
 * Persisted per-day goal tracking (unlike the per-visit session).
 *
 * @typedef {Object} DailyProgress
 * @property {string|null} date 'YYYY-MM-DD' the counters belong to
 * @property {number} answeredToday
 * @property {number} correctToday
 * @property {number} goal questions/day that count as "done for today"
 * @property {boolean} goalCelebrated whether today's finish-line band has shown
 * @property {string[]} recentDays dates practiced; the 7 most recent drive the dots
 */

/**
 * @typedef {Object} SessionMessage
 * @property {SessionState} type
 * @property {string} text
 * @property {string} icon
 */
