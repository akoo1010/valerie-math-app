/* ===== EXERCISE ENGINE ===== */
/* Manages exercise flow: question generation, answer validation, feedback, scoring */
/// <reference path="./types.js" />

const Engine = (() => {
    /** @type {MathUnit|null} */
    let currentUnit = null;
    /** @type {ExerciseDefinition[]} */
    let currentExercises = [];
    let currentExIndex = 0;
    /** @type {ExerciseQuestion|null} */
    let currentQuestion = null;
    // Only first tries score. Getting it on a retry still teaches, so it's shown
    // on the results screen, but it doesn't earn stars, medals or mastery.
    let correctCount = 0;
    let fixedCount = 0;
    let roundStars = 0;
    /** @type {string[]} skills mastered for the first time this round */
    let roundMastered = [];
    let unitComplete = false;
    let wrongAttempts = 0;
    /** @type {Set<string>} multiple-choice labels already tried on this question */
    const triedLabels = new Set();
    let answered = false;
    let awaitingFeedback = false;
    /**
     * When set (boss battles), answers go here instead of the normal
     * hint/retry flow: one attempt per question, no feedback bar from the engine.
     * @type {((isCorrect: boolean, userAnswer: AnswerValue, question: ExerciseQuestion) => void)|null}
     */
    let answerInterceptor = null;
    /** @type {EngineNavigation} */
    let navigation = {
        showScreen() {},
        getAllUnits() { return []; },
        showMap() {},
        repeatLastPractice() {},
        resultsExtras() { return ''; },
        unitProgress() { return ''; }
    };

    // --- Utility functions available to unit files ---
    const Utils = {
        rand(min, max) {
            return Math.floor(Math.random() * (max - min + 1)) + min;
        },
        shuffle(arr) {
            const a = [...arr];
            for (let i = a.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [a[i], a[j]] = [a[j], a[i]];
            }
            return a;
        },
        pick(arr) {
            return arr[Math.floor(Math.random() * arr.length)];
        },
        // Generate wrong answers near the correct one
        distractors(correct, count = 3, range = 10) {
            const set = new Set([correct]);
            let attempts = 0;
            while (set.size < count + 1 && attempts < 100) {
                let d = correct + Utils.rand(-range, range);
                if (d < 0) d = Math.abs(d);
                if (d !== correct) set.add(d);
                attempts++;
            }
            set.delete(correct);
            return [...set].slice(0, count);
        },
        // Create multiple choice options
        multipleChoice(correct, numOptions = 4) {
            const range = Math.max(5, Math.ceil(correct * 0.4));
            const wrong = Utils.distractors(correct, numOptions - 1, range);
            const options = Utils.shuffle([correct, ...wrong]);
            return options;
        },
        // Multiple choice where all options must be multiples of `roundTo`
        roundedMultipleChoice(correct, roundTo, numOptions = 4) {
            const distSet = new Set([correct]);
            const offsets = [-3, -2, -1, 1, 2, 3];
            Utils.shuffle(offsets).forEach(o => {
                const d = correct + o * roundTo;
                if (d >= 0) distSet.add(d);
            });
            return Utils.shuffle([...distSet].slice(0, numOptions));
        },
        // Format number with commas
        fmt(n) {
            return n.toLocaleString();
        }
    };

    /** @param {QuestionOption|AnswerValue} value */
    function isQuestionOption(value) {
        return value !== null && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, 'value');
    }

    /** @param {QuestionOption|AnswerValue} option */
    function getOptionLabel(option) {
        return String(isQuestionOption(option) ? (option.label ?? option.value) : option);
    }

    /** @param {QuestionOption|AnswerValue} option */
    function getOptionValue(option) {
        return isQuestionOption(option) ? option.value : option;
    }

    // Round medal by share of first-try right answers (first match wins)
    const MEDALS = [
        { min: 0.9, emoji: '🥇', title: 'Gold medal, Valerie!', party: true },
        { min: 0.7, emoji: '🥈', title: 'Silver medal, Valerie!', party: true },
        { min: 0.4, emoji: '🥉', title: 'Bronze medal, Valerie!', party: false },
        { min: 0, emoji: '💪', title: 'Every try makes you stronger, Valerie!', party: false }
    ];

    /** Escape text for HTML (names and prices typed on the grown-ups page included). */
    function escapeHtml(text) {
        return String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    }

    /**
     * Tries before the answer is shown. Choices get fewer, because three tries on
     * four options is right 75% of the time by guessing, and on two it's always right.
     * @param {ExerciseQuestion} question
     */
    function maxAttempts(question) {
        if (question.type === 'true-false') return 1;
        if (question.type === 'multiple-choice') return question.options && question.options.length <= 2 ? 1 : 2;
        return 3;
    }

    /**
     * Human-readable correct answer (option label, "True"/"False", or the number with its unit).
     * @param {ExerciseQuestion} question
     */
    function describeAnswer(question) {
        if (question.type === 'multiple-choice' && Array.isArray(question.options)) {
            const opt = question.options.find(o => Object.is(getOptionValue(o), question.answer));
            if (opt !== undefined) return getOptionLabel(opt);
        }
        if (question.type === 'true-false') return question.answer ? 'True' : 'False';
        if (question.type === 'grid-click') return `${question.targetCount} tiles`;
        if (question.type === 'fraction-click') return `${question.targetNumerator} of ${question.parts} parts`;
        const n = typeof question.answer === 'number' ? question.answer.toLocaleString() : String(question.answer);
        return `${question.inputPrefix || ''}${n}${question.inputSuffix ? ' ' + question.inputSuffix : ''}`;
    }

    /** Light up the right choice once the answer is given away, so she sees it on the question itself. */
    function revealChoice(question) {
        const label = describeAnswer(question);
        document.querySelectorAll('#exercise-body .btn-answer').forEach(btn => {
            const own = btn.dataset.label || '';
            if (own === label || (question.type === 'true-false' && own.startsWith(label))) btn.classList.add('correct');
        });
    }

    // --- Rendering helpers ---
    /**
     * @param {ExerciseQuestion} question
     * @param {boolean} [isRetry]
     */
    function renderQuestion(question, isRetry = false) {
        const body = document.getElementById('exercise-body');
        body.innerHTML = '';
        body.className = 'exercise-body';
        currentQuestion = question;
        if (!isRetry) {
            wrongAttempts = 0;
            triedLabels.clear();
        }
        answered = false;
        awaitingFeedback = false;

        // Worked example (shown in worked-example modality)
        if (question.workedExample) {
            const weDiv = document.createElement('div');
            weDiv.className = 'worked-example-box';
            weDiv.innerHTML = `
                <div class="worked-example-label">📝 Here's a similar problem, solved:</div>
                <div class="worked-example-content">${question.workedExample}</div>
            `;
            body.appendChild(weDiv);
        }

        // Question text
        if (question.questionText) {
            const qDiv = document.createElement('div');
            qDiv.className = 'exercise-question';
            qDiv.innerHTML = `
                <div class="exercise-question-text">${question.questionText}</div>
                ${question.subText ? `<div class="exercise-question-sub">${question.subText}</div>` : ''}
            `;
            body.appendChild(qDiv);
        }

        // Visual area
        if (question.visual) {
            const vDiv = document.createElement('div');
            vDiv.className = 'exercise-visual';
            if (question.visualClass) vDiv.classList.add(question.visualClass);
            vDiv.innerHTML = question.visual;
            body.appendChild(vDiv);

            // Run visual init if provided
            if (question.visualInit) {
                setTimeout(() => question.visualInit(vDiv), 50);
            }
        }

        // Answer area based on type
        if (question.type === 'multiple-choice') {
            renderMultipleChoice(body, question);
        } else if (question.type === 'input') {
            renderInput(body, question);
        } else if (question.type === 'grid-click') {
            renderGridClick(body, question);
        } else if (question.type === 'fraction-click') {
            renderFractionClick(body, question);
        } else if (question.type === 'true-false') {
            renderTrueFalse(body, question);
        }

        // Animate in
        body.classList.add('stagger-in');
    }

    /**
     * @param {HTMLElement} body
     * @param {ExerciseQuestion} question
     */
    function renderMultipleChoice(body, question) {
        const div = document.createElement('div');
        div.className = 'exercise-answers stagger-in';
        const options = question.options || Utils.multipleChoice(question.answer);
        options.forEach((opt, i) => {
            const btn = document.createElement('button');
            btn.className = 'btn-answer';
            btn.textContent = getOptionLabel(opt);
            btn.dataset.label = getOptionLabel(opt);
            if (i < 9) addKeyHint(btn, String(i + 1));
            if (triedLabels.has(btn.dataset.label)) {
                btn.disabled = true;
                btn.classList.add('disabled', 'tried');
            }
            const value = getOptionValue(opt);
            btn.addEventListener('click', () => {
                AudioManager.click();
                const isCorrect = checkAnswer(value, question);
                if (isCorrect === null) return; // attempt ignored (already answered)
                if (!isCorrect) triedLabels.add(btn.dataset.label);
                // Disable all after answering
                div.querySelectorAll('.btn-answer').forEach(b => b.classList.add('disabled'));
                btn.classList.add(isCorrect ? 'correct' : 'incorrect');
            });
            div.appendChild(btn);
        });
        body.appendChild(div);
    }

    /**
     * Small keyboard badge on an answer button (hidden on touch screens by CSS).
     * @param {HTMLElement} btn
     * @param {string} key
     */
    function addKeyHint(btn, key) {
        const hint = document.createElement('kbd');
        hint.className = 'key-hint';
        hint.textContent = key;
        hint.setAttribute('aria-hidden', 'true');
        btn.appendChild(hint);
    }

    /**
     * @param {() => void} onClick
     * @param {string} [marginTop]
     */
    function createCheckButton(onClick, marginTop) {
        const btn = document.createElement('button');
        btn.className = 'btn btn-primary';
        btn.textContent = 'Check ✓';
        if (marginTop) btn.style.marginTop = marginTop;
        btn.addEventListener('click', onClick);
        return btn;
    }

    /**
     * @param {HTMLElement} body
     * @param {ExerciseQuestion} question
     */
    function renderInput(body, question) {
        const div = document.createElement('div');
        div.className = 'exercise-input-area';
        if (question.inputPrefix) {
            const prefix = document.createElement('span');
            prefix.style.fontSize = '1.3rem';
            prefix.style.fontWeight = '700';
            prefix.textContent = question.inputPrefix;
            div.appendChild(prefix);
        }
        const input = document.createElement('input');
        input.type = 'number';
        input.className = 'input-answer';
        input.id = 'answer-input';
        input.placeholder = '?';
        input.autocomplete = 'off';
        // Show the right on-screen keyboard on tablets/phones (this is the dominant device).
        input.inputMode = Number.isInteger(question.answer) ? 'numeric' : 'decimal';
        input.enterKeyHint = 'go';
        // A focused number input changes its value on scroll-wheel; on desktop that
        // silently rewrites a typed answer when she scrolls the question into view.
        input.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
        div.appendChild(input);

        if (question.inputSuffix) {
            const suffix = document.createElement('span');
            suffix.style.fontSize = '1.3rem';
            suffix.style.fontWeight = '700';
            suffix.textContent = question.inputSuffix;
            div.appendChild(suffix);
        }

        let submitting = false;
        const btn = createCheckButton(() => {
            if (submitting || answered) return;
            const val = parseFloat(input.value);
            if (isNaN(val)) {
                // Don't silently do nothing on an empty field — that reads as broken.
                // Nudge and refocus; costs no attempt.
                input.classList.remove('nudge');
                void input.offsetWidth; // reflow so the animation can restart
                input.classList.add('nudge');
                input.focus();
                return;
            }
            submitting = true;
            btn.disabled = true;
            AudioManager.click();
            const isCorrect = checkAnswer(val, question);
            if (isCorrect !== null) {
                input.classList.add(isCorrect ? 'correct' : 'incorrect');
            }
        });
        div.appendChild(btn);

        // Allow Enter to submit. Critically, stop the SUBMIT keypress from also
        // bubbling to the document-level advance handler — otherwise the same
        // Enter that raises the feedback bar would immediately dismiss it
        // (skipping the celebration on a correct answer, and the hint on a wrong
        // one). Once submitting/answered, let Enter bubble so it advances/retries.
        input.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            if (!submitting && !answered) e.stopPropagation();
            btn.click();
        });

        body.appendChild(div);
        setTimeout(() => input.focus(), 100);
    }

    /**
     * @param {HTMLElement} body
     * @param {ExerciseQuestion} question
     */
    function renderTrueFalse(body, question) {
        const div = document.createElement('div');
        div.className = 'exercise-answers';
        ['True ✅', 'False ❌'].forEach((label, i) => {
            const val = i === 0;
            const btn = document.createElement('button');
            btn.className = 'btn-answer';
            btn.textContent = label;
            btn.dataset.label = label;
            addKeyHint(btn, i === 0 ? 'T' : 'F');
            btn.style.minWidth = '140px';
            btn.style.fontSize = '1.2rem';
            btn.addEventListener('click', () => {
                AudioManager.click();
                const isCorrect = checkAnswer(val, question);
                if (isCorrect === null) return; // attempt ignored (already answered)
                div.querySelectorAll('.btn-answer').forEach(b => b.classList.add('disabled'));
                btn.classList.add(isCorrect ? 'correct' : 'incorrect');
            });
            div.appendChild(btn);
        });
        body.appendChild(div);
    }

    /**
     * @param {HTMLElement} body
     * @param {ExerciseQuestion} question
     */
    function renderGridClick(body, question) {
        // question.gridRows, question.gridCols, question.targetCount
        const container = document.createElement('div');
        container.style.textAlign = 'center';

        const grid = document.createElement('div');
        grid.className = 'exercise-grid';
        grid.style.gridTemplateColumns = `repeat(${question.gridCols}, 40px)`;
        let filledCount = 0;

        for (let i = 0; i < question.gridRows * question.gridCols; i++) {
            const cell = document.createElement('div');
            cell.className = 'grid-cell';
            cell.addEventListener('click', () => {
                if (cell.classList.contains('filled')) {
                    cell.classList.remove('filled');
                    filledCount--;
                } else {
                    cell.classList.add('filled');
                    filledCount++;
                    AudioManager.pop();
                }
            });
            grid.appendChild(cell);
        }
        container.appendChild(grid);

        const checkBtn = createCheckButton(() => {
            checkAnswer(filledCount, { ...question, answer: question.targetCount });
        }, '16px');
        container.appendChild(checkBtn);
        body.appendChild(container);
    }

    /**
     * @param {HTMLElement} body
     * @param {ExerciseQuestion} question
     */
    function renderFractionClick(body, question) {
        // question.parts, question.targetNumerator, question.targetDenominator
        const container = document.createElement('div');
        container.style.width = '100%';
        container.style.textAlign = 'center';

        const bar = document.createElement('div');
        bar.className = 'fraction-bar';
        let selectedCount = 0;

        for (let i = 0; i < question.parts; i++) {
            const part = document.createElement('div');
            part.className = 'fraction-part';
            part.addEventListener('click', () => {
                if (part.classList.contains('selected')) {
                    part.classList.remove('selected');
                    selectedCount--;
                } else {
                    part.classList.add('selected');
                    selectedCount++;
                    AudioManager.pop();
                }
            });
            bar.appendChild(part);
        }
        container.appendChild(bar);

        const checkBtn = createCheckButton(() => {
            checkAnswer(selectedCount, { ...question, answer: question.targetNumerator });
        }, '16px');
        container.appendChild(checkBtn);
        body.appendChild(container);
    }

    // --- Answer checking ---
    /**
     * @param {AnswerValue} userAnswer
     * @param {ExerciseQuestion} question
     * @returns {boolean|null} Whether the answer was correct, or null if the
     *   attempt was ignored (question already answered / feedback pending).
     */
    function checkAnswer(userAnswer, question) {
        if (answered || awaitingFeedback) return null;
        awaitingFeedback = true;

        const isCorrect = (question.checkAnswer)
            ? question.checkAnswer(userAnswer)
            : userAnswer === question.answer;

        if (answerInterceptor) {
            answered = true;
            answerInterceptor(isCorrect, userAnswer, question);
            return isCorrect;
        }

        if (isCorrect) {
            answered = true;
            handleCorrect(question);
        } else {
            handleWrong(question, userAnswer);
            if (wrongAttempts >= maxAttempts(question)) answered = true;
        }
        // Advance the bar and repaint the ⭐ counter the instant the question is
        // resolved (while the feedback bar is still up), instead of one question late.
        if (answered) updateProgress(true);
        return isCorrect;
    }

    /** @param {ExerciseQuestion} question */
    function handleCorrect(question) {
        const skillId = question.skillId || `${currentUnit.id}_ex${currentExIndex}`;
        const unitId = currentExercises[currentExIndex]?._sourceUnitId || currentUnit.id;
        const firstTry = wrongAttempts === 0;
        const { newlyMastered } = Adaptive.recordCorrect(skillId, unitId, firstTry);

        let starNote = '';
        if (!firstTry) {
            fixedCount++;
        } else {
            correctCount++;
            if (earnsStars()) {
                roundStars += Rewards.earn(Rewards.STARS.firstTry);
                starNote = `+${Rewards.STARS.firstTry} ⭐`;
                if (newlyMastered) {
                    roundStars += Rewards.earn(Rewards.STARS.skillMastered);
                    roundMastered.push(skillId);
                    starNote = `🏅 Skill mastered: ${escapeHtml(SkillNames[skillId] || skillId)}! +${Rewards.STARS.firstTry + Rewards.STARS.skillMastered} ⭐`;
                }
            }
        }

        AudioManager.correct();

        // Visual celebration
        const body = document.getElementById('exercise-body');
        const rect = body.getBoundingClientRect();
        const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
        if (currentUnit.theme === 'swim') {
            Animations.bubbleBurst(cx, cy);
        } else if (currentUnit.theme === 'gd') {
            Animations.gdBurst(cx, cy);
        } else if (currentUnit.theme === 'monster') {
            Animations.monsterBurst(cx, cy);
        } else if (currentUnit.theme === 'dance') {
            Animations.danceBurst(cx, cy);
        } else {
            Animations.paintSplatter(cx, cy);
        }

        // Show feedback (recovery message if student got it after wrong attempts)
        showFeedback(true, firstTry ? Adaptive.getEncouragement(true) : Adaptive.getRecoveryMessage(), { starNote });

        // Streak message
        const streakMsg = Adaptive.getStreakMessage();
        if (streakMsg) {
            setTimeout(() => {
                Animations.correctBurst(window.innerWidth / 2, window.innerHeight / 2);
            }, 300);
        }
    }

    /**
     * @param {ExerciseQuestion} question
     * @param {AnswerValue} userAnswer
     */
    function handleWrong(question, userAnswer) {
        wrongAttempts++;
        const skillId = question.skillId || `${currentUnit.id}_ex${currentExIndex}`;
        const unitId = currentExercises[currentExIndex]?._sourceUnitId || currentUnit.id;
        // wrongAttempts was just incremented, so === 1 means this is the first miss.
        const result = Adaptive.recordWrong(skillId, unitId, userAnswer, question, wrongAttempts === 1);

        AudioManager.incorrect();

        // Misconception-aware hint selection: only the misconception diagnosed on
        // THIS answer. Targeted hints describe a specific error ("you added 6 + 4"),
        // so falling back to the skill's historic favorite showed them for
        // unrelated answers — even on a different scenario of the same skill.
        let hintText = '';
        const targetMisconception = result && result.lastMisconception;
        const triesLeft = maxAttempts(question) - wrongAttempts;

        if (triesLeft <= 0) {
            hintText = question.hint3 || `You just discovered something new! The answer is ${question.answer} 🌟`;
            revealChoice(question);
        } else if (wrongAttempts === 1 && question.hint1) {
            // Use targeted hint if available for this misconception
            if (targetMisconception && question.misconceptionHints && question.misconceptionHints[targetMisconception]) {
                hintText = question.misconceptionHints[targetMisconception];
            } else {
                hintText = question.hint1;
            }
        } else if (question.hint2) {
            hintText = question.hint2;
        }

        // Add friendly prefixes to hints (not on answer reveal)
        if (hintText && triesLeft > 0) {
            const prefix = wrongAttempts === 1 ? "Here's a tip: " : "Think about it this way: ";
            hintText = prefix + hintText;
        }

        showFeedback(false, Adaptive.getEncouragement(false), { hintText, triesLeft });
    }

    /**
     * @param {boolean} isCorrect
     * @param {string} message
     * @param {{hintText?: string, triesLeft?: number, starNote?: string}} [extra]
     */
    function showFeedback(isCorrect, message, { hintText = '', triesLeft = 0, starNote = '' } = {}) {
        const fb = document.getElementById('exercise-feedback');
        fb.className = `exercise-feedback show ${isCorrect ? 'correct' : 'incorrect'}`;

        const details = [];
        if (hintText) details.push(`💡 ${hintText}`);
        if (isCorrect) {
            const streakMsg = Adaptive.getStreakMessage();
            if (starNote) details.push(`<span class="feedback-stars">${starNote}</span>`);
            if (streakMsg && wrongAttempts === 0) details.push(streakMsg);
        }
        const detailHTML = details.length ? `<div class="feedback-detail">${details.join(' · ')}</div>` : '';
        const nextLabel = isCorrect ? 'Continue →'
            : triesLeft <= 0 ? "Let's Keep Going →"
            : triesLeft === 1 ? 'One More Try! 🌟' : 'Try Again! 💪';

        fb.innerHTML = `
            <div class="feedback-content">
                <span class="feedback-icon">${isCorrect ? '🎉' : (triesLeft <= 0 ? '💡' : '💪')}</span>
                <div>
                    <div class="feedback-text">${message}</div>
                    ${detailHTML}
                </div>
            </div>
            <button class="feedback-btn" onclick="Engine.nextAfterFeedback(${isCorrect})">${nextLabel}</button>
        `;
    }

    function hideFeedback() {
        const fb = document.getElementById('exercise-feedback');
        fb.className = 'exercise-feedback';
        // Remove the old "Continue" button. Leaving it in the DOM lets it keep
        // focus off-screen, so a stray Enter/Space on the NEXT question would
        // re-fire nextAfterFeedback and silently skip a question.
        fb.innerHTML = '';
    }

    // Enter / Space advances when the feedback bar is up — so the answer loop is
    // keyboard-driven on a laptop instead of forcing a mouse hop every question.
    // Installed once; scoped by the .show class so it never fires elsewhere.
    if (typeof document !== 'undefined') {
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            // Only while the exercise screen is active — otherwise a feedback bar
            // left showing after an early exit would let Enter/Space on the map
            // silently advance a hidden question (and swallow the key).
            const screen = document.getElementById('screen-exercise');
            if (!screen || !screen.classList.contains('active')) return;
            const fb = document.getElementById('exercise-feedback');
            if (!fb || !fb.classList.contains('show')) return;
            const btn = fb.querySelector('.feedback-btn');
            if (btn) { e.preventDefault(); btn.click(); }
        });

        // Number keys pick a multiple-choice answer (1-9), T/F answer true-false —
        // so a laptop player never has to reach for the mouse.
        document.addEventListener('keydown', (e) => {
            if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
            const screen = document.getElementById('screen-exercise');
            if (!screen || !screen.classList.contains('active')) return;
            if (document.getElementById('story-overlay') || document.getElementById('break-overlay') || screen.querySelector('.boss-intro')) return;
            const fb = document.getElementById('exercise-feedback');
            if (fb && fb.classList.contains('show')) return;
            const target = /** @type {HTMLElement} */ (e.target);
            if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
            const buttons = [...document.querySelectorAll('#exercise-body .btn-answer')];
            if (buttons.length === 0) return;
            const isTrueFalse = buttons.length === 2 && buttons[0].dataset.label === 'True ✅';
            let index = -1;
            if (/^[1-9]$/.test(e.key)) index = Number(e.key) - 1;
            else if (isTrueFalse && (e.key === 't' || e.key === 'T')) index = 0;
            else if (isTrueFalse && (e.key === 'f' || e.key === 'F')) index = 1;
            const btn = buttons[index];
            if (!btn || btn.classList.contains('disabled')) return;
            e.preventDefault();
            btn.click();
        });
    }

    /** @param {SessionMessage} msg */
    function showSessionBanner(msg) {
        const existing = document.getElementById('session-banner');
        if (existing) existing.remove();

        const banner = document.createElement('div');
        banner.id = 'session-banner';
        banner.className = `session-banner session-banner-${msg.type}`;
        banner.innerHTML = `
            <span class="session-banner-icon">${msg.icon}</span>
            <span class="session-banner-text">${msg.text}</span>
            <button class="session-banner-close" onclick="this.parentElement.remove()">✕</button>
        `;

        const body = document.getElementById('exercise-body');
        body.parentElement.insertBefore(banner, body);

        // Show break overlay for fatigue
        if (msg.type === 'fatigued') {
            showBreakSuggestion();
        }

        // Auto-dismiss after 6 seconds
        setTimeout(() => {
            if (banner.parentElement) {
                banner.classList.add('session-banner-fade');
                setTimeout(() => banner.remove(), 500);
            }
        }, 6000);
    }

    function showBreakSuggestion() {
        const overlay = document.createElement('div');
        overlay.id = 'break-overlay';
        overlay.className = 'break-overlay';
        overlay.innerHTML = `
            <div class="break-overlay-content">
                <div class="break-overlay-icon">☕</div>
                <h3 class="break-overlay-title">Great work today, Valerie!</h3>
                <p class="break-overlay-text">You've been working hard! A short break helps your brain learn better.</p>
                <div class="break-overlay-buttons">
                    <button class="btn btn-primary" onclick="document.getElementById('break-overlay').remove()">Keep Going 💪</button>
                    <button class="btn btn-success" onclick="document.getElementById('break-overlay').remove(); Engine.goToMap();">Take a Break 🌟</button>
                </div>
            </div>
        `;
        document.getElementById('screen-exercise').appendChild(overlay);
    }

    /** Free-play tables, and replays of a unit she has completely mastered, earn no stars. */
    function earnsStars() {
        return !unitComplete && currentExercises[currentExIndex]?._sourceUnitId !== 'mult-tables';
    }

    /**
     * @param {boolean} [resolved] true once the current question is answered, so
     *   the bar counts it complete (and reaches 100% on the last question).
     */
    function updateProgress(resolved = false) {
        const bar = document.getElementById('exercise-progress-bar');
        const text = document.getElementById('exercise-progress-text');
        const stars = document.getElementById('exercise-stars');
        const total = currentExercises.length;
        bar.style.width = `${((currentExIndex + (resolved ? 1 : 0)) / total) * 100}%`;
        text.textContent = `Skill ${currentExIndex + 1} of ${total}`;
        stars.textContent = `⭐ +${roundStars}`;
    }

    return {
        Utils,

        /** @param {Partial<EngineNavigation>} handlers */
        configureNavigation(handlers) {
            navigation = { ...navigation, ...handlers };
        },

        goToMap() {
            navigation.showMap();
        },

        repeatPractice() {
            navigation.repeatLastPractice();
        },

        /**
         * Start a unit's exercises.
         *
         * @param {MathUnit} unit
         * @param {ExerciseDefinition[]} exercises
         */
        startUnit(unit, exercises) {
            answerInterceptor = null;
            currentUnit = unit;
            currentExercises = exercises;
            currentExIndex = 0;
            correctCount = 0;
            fixedCount = 0;
            roundStars = 0;
            roundMastered = [];
            unitComplete = unit.id !== 'practice' && Adaptive.getUnitMastery(unit).complete;

            navigation.showScreen('screen-exercise');

            // Apply theme background
            const screen = document.getElementById('screen-exercise');
            screen.className = `screen active theme-bg-${unit.theme}`;

            updateProgress();
            this.loadExercise(0);
        },

        /**
         * Load a specific exercise.
         *
         * @param {number} index
         */
        loadExercise(index) {
            if (index >= currentExercises.length) {
                this.showResults();
                return;
            }
            currentExIndex = index;
            updateProgress();
            hideFeedback();

            const exercise = currentExercises[index];
            const skillId = exercise.skillId || `${currentUnit.id}_ex${index}`;
            let difficulty = Adaptive.getDifficulty(skillId);
            const sessionState = Adaptive.getSessionState();
            const modality = Adaptive.getModality(skillId);

            // Session adaptation: auto-lower difficulty when struggling
            if (sessionState === 'struggling' && difficulty > 1) {
                difficulty--;
            }

            const question = exercise.generate(difficulty, modality);
            question.skillId = skillId;

            // Show session notification if state changed
            const sessionMsg = Adaptive.getSessionMessage();
            if (sessionMsg) {
                showSessionBanner(sessionMsg);
            }

            renderQuestion(question);
        },

        /**
         * Continue after the feedback button is clicked.
         *
         * @param {boolean} wasCorrect
         */
        nextAfterFeedback(wasCorrect) {
            hideFeedback();
            if (wasCorrect || wrongAttempts >= maxAttempts(currentQuestion)) {
                // One question resolved (correct or answer revealed) — count it toward today's goal.
                Adaptive.recordDailyQuestion(wasCorrect && wrongAttempts === 0);
                currentExIndex++;
                if (currentExIndex >= currentExercises.length) {
                    this.showResults();
                } else {
                    this.loadExercise(currentExIndex);
                }
            } else {
                // Retry same question — preserve wrongAttempts so hint level escalates
                renderQuestion(currentQuestion, true);
            }
        },

        // Show results screen
        showResults() {
            const total = currentExercises.length;
            const pct = total > 0 ? correctCount / total : 0;
            const medal = MEDALS.find(m => pct >= m.min);
            const isPractice = currentUnit.id === 'practice';

            // Practice Zone runs don't count as a round of any unit, but a skill
            // mastered there can still open the next unit.
            if (!isPractice) Adaptive.recordRound(currentUnit.id);
            const opened = Adaptive.checkUnlocks(navigation.getAllUnits());

            // Celebration
            if (medal.party || opened.length > 0) {
                AudioManager.fanfare();
                setTimeout(() => {
                    Animations.celebrate();
                    Animations.emojiRain();
                }, 300);
            } else {
                AudioManager.star();
            }

            // Daily finish-line: once per day, when she's reached today's goal.
            const daily = Adaptive.getDaily();
            const showDailyBand = daily.reached && !daily.goalCelebrated;
            if (showDailyBand) {
                Adaptive.markGoalCelebrated();
                AudioManager.fanfare();
                setTimeout(() => Animations.emojiRain(), 500);
            }

            const freePlay = currentExercises.every(ex => ex._sourceUnitId === 'mult-tables');
            const starLines = freePlay || unitComplete ? [] : [
                { label: 'Right on the first try', stars: correctCount * Rewards.STARS.firstTry },
                ...roundMastered.map(id => ({ label: `🏅 Mastered: ${SkillNames[id] || id}`, stars: Rewards.STARS.skillMastered }))
            ];
            const starNote = freePlay ? 'Free play is just for practice. ⚡ Fact Dash is where facts earn stars!'
                : unitComplete ? "👑 You've mastered every skill here, so this was a review round. New skills, facts and bosses earn stars!"
                : '';

            document.getElementById('results-content').innerHTML = `
                <div class="results-icon">${medal.emoji}</div>
                <h2 class="results-title">${medal.title}</h2>
                <p class="results-subtitle">${escapeHtml(currentUnit.title)}</p>
                ${showDailyBand
                    ? `<div class="daily-goal-band">🎯 Daily goal complete — ${daily.answeredToday} questions today! See you tomorrow, Valerie! 🌟</div>`
                    : ''}
                ${opened.map(unit => `<div class="boss-unlock">🔓 <b>${escapeHtml(unit.title)}</b> is open!</div>`).join('')}
                <div class="results-stats">
                    <div class="stat-box">
                        <div class="stat-value">${correctCount}/${total}</div>
                        <div class="stat-label">First try</div>
                    </div>
                    <div class="stat-box">
                        <div class="stat-value">${fixedCount}</div>
                        <div class="stat-label">Fixed on a retry</div>
                    </div>
                    <div class="stat-box">
                        <div class="stat-value">+${roundStars}</div>
                        <div class="stat-label">⭐ Stars</div>
                    </div>
                </div>
                ${Rewards.earnedHTML(starLines, starNote)}
                ${isPractice ? '' : navigation.unitProgress(currentUnit)}
                <div class="results-buttons">
                    ${isPractice
                        ? `<button class="btn btn-primary" onclick="Engine.repeatPractice()">🔄 Practice Again</button>
                           <button class="btn btn-success" onclick="Engine.goToMap()">🗺️ Back to Map</button>`
                        : `${navigation.resultsExtras(currentUnit)}
                           <button class="btn btn-primary" onclick="Engine.startUnit(Engine.getCurrentUnit(), Engine.getCurrentUnit().getExercises())">🔄 Play Again</button>
                           <button class="btn btn-success" onclick="Engine.goToMap()">🗺️ Back to Map</button>`
                    }
                </div>
            `;

            navigation.showScreen('screen-results');
        },

        /** @returns {MathUnit|null} */
        getCurrentUnit() { return currentUnit; },

        // --- Hooks for boss battles (js/boss.js) ---

        /**
         * Route answers to `fn` instead of the normal hint/retry flow (null restores it).
         * @param {((isCorrect: boolean, userAnswer: AnswerValue, question: ExerciseQuestion) => void)|null} fn
         */
        setAnswerInterceptor(fn) {
            answerInterceptor = fn;
        },

        /**
         * Render a question into the exercise screen without touching unit progress.
         * @param {ExerciseQuestion} question
         */
        showQuestion(question) {
            hideFeedback();
            renderQuestion(question);
        },

        /** Ignore further answers to the current question (e.g. the timer ran out). */
        lockAnswers() {
            answered = true;
            awaitingFeedback = true;
            document.querySelectorAll('#exercise-body .btn-answer').forEach(b => b.classList.add('disabled'));
            document.querySelectorAll('#exercise-body input, #exercise-body button.btn-primary').forEach(el => { el.disabled = true; });
        },

        describeAnswer,
        revealChoice,
        maxAttempts,
        escapeHtml,

        /**
         * Start the practice zone with generated exercises.
         * Delegates to startUnit so practice runs get the same setup
         * (theme background included) as a regular unit.
         *
         * @param {ExerciseDefinition[]} questions
         */
        startPractice(questions) {
            this.startUnit({
                id: 'practice',
                title: 'Practice Zone',
                theme: 'swim',
                exerciseCount: questions.length,
                getExercises: () => questions
            }, questions);
        }
    };
})();
