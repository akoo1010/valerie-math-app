/* ===== APP CONTROLLER ===== */
/* Main app: routing, screen management, map rendering, practice zone */
/// <reference path="./types.js" />

const App = (() => {
    /** @type {MathUnit[]} */
    const UNITS_3RD = [
        MultiplicationIntro,
        Multiplication1Digit,
        AdditionSubtraction,
        Division,
        Fractions,
        Patterns,
        Geometry,
        Area,
        Perimeter,
        Time,
        Measurement,
        DataGraphs
    ];

    /** @type {MathUnit[]} */
    const UNITS_4TH = [
        PlaceValue4,
        AddSubEstimation4,
        Multiply1Digit4,
        Multiply2Digit4,
        Division4,
        FactorsMultiples4,
        EquivFractions4,
        AddSubFractions4,
        MultiplyFractions4,
        Decimals4,
        Angles4,
        AreaPerimeter4,
        Measurement4,
        PlaneFigures4
    ];

    /** @type {MathUnit[]} */
    const ALL_UNITS = [...UNITS_3RD, ...UNITS_4TH];

    let currentGrade = '3rd';
    /** @type {PracticeSelection|null} */
    let lastPractice = null;

    async function init() {
        Engine.configureNavigation({
            showScreen,
            getAllUnits: () => ALL_UNITS,
            showMap: () => App.showMap(),
            repeatLastPractice: () => App.repeatLastPractice(),
            resultsExtras: bossCallToAction,
            unitProgress: unlockLine
        });
        Rewards.init();

        // Bring the splash to life immediately — before any network wait — so a
        // slow or dead connection degrades gracefully instead of freezing on a
        // static screen.
        Animations.init();
        Animations.createSplashBubbles();

        // Initialize audio on first user interaction
        document.addEventListener('click', () => AudioManager.init(), { once: true });
        document.addEventListener('touchstart', () => AudioManager.init(), { once: true });

        await Adaptive.load();

        // Update total stars display
        updateStars();

        // If she tapped through to the map while progress was still loading, it
        // was drawn from the empty placeholder state — redraw with the real data.
        if (document.getElementById('screen-map')?.classList.contains('active')) {
            renderMap();
            updateDaily();
        }
    }

    function updateStars() {
        const el = document.getElementById('total-stars');
        if (el) el.textContent = `⭐ ${Rewards.balance()}`;
        const goal = document.getElementById('goal-slot');
        if (goal) goal.innerHTML = Rewards.goalBarHTML();
    }

    function updateMuteIcon() {
        const btn = document.getElementById('btn-mute');
        if (btn) {
            const m = AudioManager.isMuted();
            btn.textContent = m ? '🔇' : '🔊';
            btn.setAttribute('aria-pressed', String(m));
        }
    }

    // Map header: today's Fact Dash minutes
    function updateFactBadge() {
        const el = document.getElementById('fact-badge');
        if (!el) return;
        const done = Facts.goalReachedToday();
        const goal = Facts.goalMinutes();
        el.textContent = done ? '⚡ Facts ✓' : `⚡ ${Facts.minutesToday()}/${goal} min`;
        el.classList.toggle('done', done);
        el.title = done ? `Today's ${goal} minutes of facts are done!` : `Fact Dash: today's ${goal} minutes of single-digit facts`;
    }

    function updateDaily() {
        updateFactBadge();
        const el = document.getElementById('daily-badge');
        if (!el) return;
        const d = Adaptive.getDaily();
        const done = Math.min(d.answeredToday, d.goal);
        const dots = Adaptive.getRecentDayDots(7)
            .map(on => `<span class="daily-dot${on ? ' on' : ''}"></span>`).join('');
        el.innerHTML =
            `<span class="daily-goal${d.reached ? ' reached' : ''}">🎯 ${done}/${d.goal}${d.reached ? ' ✓' : ''}</span>` +
            `<span class="daily-dots" title="Days practiced">${dots}</span>`;
    }

    /**
     * @param {string} text
     * @param {'success'|'error'|'info'} kind
     */
    function showBackupStatus(text, kind) {
        const el = document.getElementById('backup-status');
        if (!el) return;
        el.textContent = text;
        el.className = `backup-status backup-status-${kind}`;
    }

    /**
     * After a unit round: invite her to fight the unit's boss if it's awake and unbeaten.
     * @param {MathUnit} unit
     */
    function bossCallToAction(unit) {
        const boss = Story.boss(unit.id);
        if (!boss || !Adaptive.isBossUnlocked(unit.id) || Adaptive.getBoss(unit.id).wins > 0) return '';
        return `<button class="btn btn-boss" onclick="Boss.start('${unit.id}')">⚔️ Fight ${boss.emoji} ${escHtml(boss.name)}!</button>`;
    }

    function showScreen(id) {
        // Leaving the exercise screen ends any boss battle (and its timer)
        if (id !== 'screen-exercise' && typeof Boss !== 'undefined') Boss.stop();
        // Leaving Fact Dash's play screen ends the round (time so far is kept)
        if (id !== 'screen-facts-play' && typeof FactDash !== 'undefined') FactDash.stop();
        AudioManager.whoosh();
        document.querySelectorAll('.screen').forEach(s => {
            s.classList.remove('active');
        });
        const screen = document.getElementById(id);
        if (screen) {
            screen.classList.add('active');
        }
    }

    /**
     * @param {'3rd'|'4th'} grade
     * @returns {MathUnit[]}
     */
    function getUnitsForGrade(grade) {
        return grade === '4th' ? UNITS_4TH : UNITS_3RD;
    }

    function renderMap() {
        const grid = document.getElementById('map-grid');
        grid.innerHTML = '';

        const units = getUnitsForGrade(currentGrade);

        // Update map header
        const titleEl = document.getElementById('map-title');
        const welcomeEl = document.getElementById('map-welcome');
        const world = Story.world(currentGrade);
        if (currentGrade === '4th') {
            titleEl.textContent = '🐾 Monster & Dance World';
            welcomeEl.textContent = `4th Grade Math — ${world.title}`;
        } else {
            titleEl.textContent = '🗺️ Adventure Map';
            welcomeEl.textContent = `3rd Grade Math — ${world.title}`;
        }

        Adaptive.checkUnlocks(ALL_UNITS);

        // Story progress: collectibles won from bosses, and what the guide suggests next
        const collected = Adaptive.countBossWins(units.map(u => u.id));
        const collectEl = document.getElementById('collect-badge');
        if (collectEl) {
            collectEl.textContent = `${world.item.emoji} ${collected}/${units.length}`;
            collectEl.title = `${world.item.plural} recovered — open the story`;
        }
        const guideEl = document.getElementById('guide-bubble');
        if (guideEl) {
            // One reminder a day about Fact Dash, then the guide is back on the story
            const factsFirst = Facts.takeNudge();
            guideEl.innerHTML = `
                <span class="guide-emoji" aria-hidden="true">${world.guide.emoji}</span>
                <span class="guide-text"><b>${escHtml(world.guide.name)}:</b> ${factsFirst ? Story.factsReminder() : Story.guideLine(currentGrade, units)}</span>
                <span class="guide-more">${factsFirst ? "⚡ Let's go" : '📖 Story'}</span>`;
            guideEl.onclick = factsFirst ? () => { AudioManager.click(); FactDash.open('map'); } : () => App.showStoryLog();
            guideEl.setAttribute('aria-label', factsFirst ? 'Your guide — open Fact Dash' : 'Your guide — open the story');
        }

        units.forEach((unit, i) => {
            const unlocked = Adaptive.isUnitUnlocked(unit.id);
            const progress = Adaptive.getUnitMastery(unit);
            const previous = units[i - 1];
            const upNext = !unlocked && previous && Adaptive.isUnitUnlocked(previous.id);

            const card = document.createElement('button');
            card.type = 'button';
            card.disabled = !unlocked; // locked units drop out of the tab order for free
            card.className = `unit-card theme-${unit.theme} ${unlocked ? '' : 'locked'}`;
            card.innerHTML = `
                <div class="unit-card-icon">${unit.icon}</div>
                <div class="unit-card-title">${unit.title}</div>
                <div class="unit-card-desc">${unit.description}</div>
                <div class="unit-card-progress">
                    <div class="unit-progress-bar">
                        <div class="unit-progress-fill" style="width: ${progress.percent}%"></div>
                    </div>
                    <span class="unit-progress-text">${progress.percent}%</span>
                </div>
                <div class="unit-card-stars">${progress.complete ? '👑' : '🏅'} ${progress.mastered} of ${progress.total} skills mastered</div>
                ${unlocked ? bossChip(unit) : ''}
                ${upNext ? `<div class="unit-card-boss sleeping">🔑 ${howToOpen(previous)}</div>` : ''}
                ${!unlocked ? '<div class="unit-card-lock">🔒</div>' : ''}
            `;

            if (unlocked) {
                card.addEventListener('click', () => {
                    AudioManager.click();
                    showUnitIntro(unit);
                });
            }

            grid.appendChild(card);
        });
    }

    /** What it takes to open the unit after `unit`, counting what she has already mastered. */
    function howToOpen(unit) {
        const { mastered, needed } = Adaptive.getUnitMastery(unit);
        const left = needed - mastered;
        const boss = Story.boss(unit.id);
        const skills = `Master ${left}${mastered > 0 ? ' more' : ''} skill${left === 1 ? '' : 's'}`;
        return `${skills} in ${escHtml(unit.title)}${boss ? ` or beat ${boss.emoji} ${escHtml(boss.name)}` : ''}`;
    }

    /**
     * One line on where she stands in a unit and what opens the next one.
     * @param {MathUnit} unit
     */
    function unlockLine(unit) {
        const { mastered, total, complete } = Adaptive.getUnitMastery(unit);
        const next = ALL_UNITS[ALL_UNITS.indexOf(unit) + 1];
        const locked = next && !Adaptive.isUnitUnlocked(next.id);
        return `<p class="unlock-line">${complete ? '👑' : '🏅'} <b>${mastered} of ${total}</b> skills mastered${locked
            ? `. 🔑 ${howToOpen(unit)} to open <b>${escHtml(next.title)}</b>!` : ''}</p>`;
    }

    /** @param {MathUnit} unit */
    function bossChip(unit) {
        const boss = Story.boss(unit.id);
        if (!boss) return '';
        const record = Adaptive.getBoss(unit.id);
        if (record.wins > 0) {
            return `<div class="unit-card-boss beaten">👑 ${boss.emoji} Beaten${record.bestMs ? ` · ⏱️ ${Boss.formatMs(record.bestMs)}` : ''}${record.bestHearts === 3 ? ' · ✨' : ''}</div>`;
        }
        if (Adaptive.isBossUnlocked(unit.id)) {
            return `<div class="unit-card-boss ready">⚔️ ${boss.emoji} Boss ready!</div>`;
        }
        return `<div class="unit-card-boss sleeping">💤 ${boss.emoji} Play a round to wake the boss</div>`;
    }

    /**
     * Resolve the weakness queue into runnable exercises. Stale entries whose
     * unit or skill no longer exists are skipped.
     *
     * @returns {ExerciseDefinition[]}
     */
    function collectWeaknessExercises() {
        /** @type {ExerciseDefinition[]} */
        const exercises = [];
        Adaptive.getWeaknessQueue().forEach(q => {
            const unit = ALL_UNITS.find(u => u.id === q.unitId);
            const ex = unit && unit.getExercises().find(e => e.skillId === q.skillId);
            if (ex) exercises.push({ ...ex, _sourceUnitId: q.unitId });
        });
        return exercises;
    }

    /** @param {MathUnit} unit */
    function showUnitIntro(unit) {
        const content = document.getElementById('unit-intro-content');
        const { skills } = Adaptive.getUnitMastery(unit);
        const started = Adaptive.getRoundsPlayed(unit.id) > 0;

        // Apply theme to screen
        const screen = document.getElementById('screen-unit-intro');
        screen.className = `screen active theme-bg-${unit.theme}`;

        content.innerHTML = `
            <div class="unit-intro-icon">${unit.icon}</div>
            <h2 class="unit-intro-title">${unit.title}</h2>
            <p class="unit-intro-desc">${unit.description}</p>
            ${unlockLine(unit)}
            <p class="unit-intro-rounds-label">Get a skill right on the first try 3 times in a row to master it. That's +${Rewards.STARS.skillMastered} ⭐!</p>
            <div class="unit-intro-exercises stagger-in">
                ${skills.map((skill, i) => `
                    <div class="exercise-list-item ${skill.status === 'mastered' ? 'completed' : ''}">
                        <div class="exercise-list-num">${skill.status === 'mastered' ? '✓' : i + 1}</div>
                        <span class="exercise-list-name">${escHtml(SkillNames[skill.id])}${skill.status === 'refresh' ? ' <small>needs a refresh</small>' : ''}</span>
                        ${skill.status === 'mastered' ? '' : `<span class="skill-pips" role="img" aria-label="${skill.streak} of 3 in a row">${[0, 1, 2].map(n => `<i${n < skill.streak ? ' class="on"' : ''}></i>`).join('')}</span>`}
                    </div>
                `).join('')}
            </div>
            <button class="btn btn-start" onclick="App.startUnit('${unit.id}')">
                <span class="btn-icon">${started ? '🔄' : '🚀'}</span>
                ${started ? 'Continue' : 'Start'}
            </button>
            ${bossPanel(unit)}
        `;

        showScreen('screen-unit-intro');
    }

    /** @param {MathUnit} unit */
    function bossPanel(unit) {
        const boss = Story.boss(unit.id);
        if (!boss) return '';
        const record = Adaptive.getBoss(unit.id);
        const awake = Adaptive.isBossUnlocked(unit.id);
        const world = Story.world(Story.gradeOf(unit.id));
        const status = record.wins > 0
            ? `👑 Beaten ${record.wins}× · best time ${record.bestMs ? Boss.formatMs(record.bestMs) : '—'}${record.bestHearts === 3 ? ' · ✨ flawless' : ''}`
            : awake
                ? `Guarding a ${world.item.emoji} ${escHtml(world.item.name)}! Win it back.`
                : `💤 Asleep — finish 1 round to wake it up.`;
        return `
            <div class="boss-panel ${record.wins > 0 ? 'beaten' : awake ? 'ready' : 'sleeping'}">
                <div class="boss-panel-emoji" aria-hidden="true">${boss.emoji}</div>
                <div class="boss-panel-info">
                    <div class="boss-panel-name">${escHtml(boss.name)}</div>
                    <div class="boss-panel-status">${status}</div>
                </div>
                ${awake
                    ? `<button class="btn btn-boss" onclick="Boss.start('${unit.id}')">⚔️ ${record.wins > 0 ? 'Rematch' : 'Boss Battle'}</button>`
                    : `<span class="boss-panel-lock">🔒</span>`}
            </div>`;
    }

    // --- Grown-Ups view helpers ---

    // Friendly names for misconception labels emitted by unit diagnose() functions
    // and the generic detector. Anything unmapped falls back to a de-dashed form.
    const MISCONCEPTION_LABELS = {
        'off-by-one': 'off by one',
        'place-value': 'place-value slip',
        'place-value-confusion': 'place-value confusion',
        'added-instead-of-multiplied': 'added instead of multiplied',
        'added-instead': 'added instead of the right operation',
        'reversed-division': 'divided in the wrong order',
        'reversed-comparison': 'comparison sign reversed',
        'reversed-digits': 'digits reversed',
        'carry-error': 'carrying / regrouping slip',
        'forgot-decimal-point': 'forgot the decimal point',
        'rounding-error': 'rounding slip',
        'exact-not-estimate': 'gave the exact answer, not an estimate',
        'wrote-numerator-only': 'used the numerator only',
        'gave-total-not-quotient': 'gave the total instead of sharing it'
    };

    /** @type {Object.<string, MathUnit>|null} */
    let _skillIndex = null;

    // Map every declared skillId to its unit (for labels + context on the parent
    // view). Built once from the same generators the app runs; cheap and cached.
    function skillIndex() {
        if (_skillIndex) return _skillIndex;
        _skillIndex = {};
        ALL_UNITS.forEach(unit => {
            let exs;
            try { exs = unit.getExercises(); } catch (e) { return; }
            exs.forEach(ex => {
                if (ex && ex.skillId && !_skillIndex[ex.skillId]) _skillIndex[ex.skillId] = unit;
            });
        });
        return _skillIndex;
    }

    function friendlyMisconception(label) {
        return MISCONCEPTION_LABELS[label] || String(label).replace(/[-_]/g, ' ');
    }

    function skillName(skillId) {
        if (SkillNames[skillId]) return SkillNames[skillId];
        const table = /^mult-tables-(\d+)$/.exec(skillId);
        return table ? `×${table[1]} table` : 'Mixed tables';
    }

    /** @param {SkillProgress} skill */
    function topMisconceptionOf(skill) {
        const m = skill.misconceptions || {};
        let top = null, count = 0;
        for (const label in m) {
            if (m[label] > count) { top = label; count = m[label]; }
        }
        return top;
    }

    function escHtml(value) {
        return String(value).replace(/[&<>"]/g, c => (
            { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]
        ));
    }

    // Render the parent report from data already in state. Read-only: reads
    // Adaptive.getState().skills directly (NOT getSkill, which materializes a
    // zero record on read) and filters to skills she has actually attempted.
    function renderGrownups() {
        const state = Adaptive.getState();
        const skills = state.skills || {};
        const idx = skillIndex();

        const entries = Object.keys(skills)
            .map(id => ({ id, skill: skills[id] }))
            .filter(e => (e.skill.totalCorrect + e.skill.totalWrong) > 0);

        const working = entries
            .filter(e => !e.skill.mastered && e.skill.totalWrong > 0)
            .sort((a, b) => b.skill.totalWrong - a.skill.totalWrong)
            .slice(0, 8);

        const mastered = entries.filter(e => e.skill.mastered);

        let html = '';

        if (entries.length === 0) {
            html += `<div class="gr-empty">No practice data yet. Once Valerie plays a few rounds, you'll see exactly which skills she's working on — including what she typed when she missed one.</div>`;
        }

        if (working.length) {
            html += `<section class="gr-section"><h3 class="gr-section-title">🎯 Working on now</h3>`;
            working.forEach(({ id, skill }) => {
                const unit = idx[id];
                const icon = unit ? unit.icon : (id.startsWith('mult-tables') ? '✖️' : '•');
                const unitTitle = unit ? unit.title : (id.startsWith('mult-tables') ? 'Times tables' : 'Practice');
                const top = topMisconceptionOf(skill);
                const wrongs = (skill.wrongAnswers || []).slice(-3).reverse();
                html += `
                    <div class="gr-skill">
                        <div class="gr-skill-head">
                            <span class="gr-skill-icon" aria-hidden="true">${icon}</span>
                            <span class="gr-skill-name">${escHtml(skillName(id))}</span>
                            <span class="gr-skill-stats"><span class="gr-ok">✓ ${skill.totalCorrect}</span><span class="gr-no">✗ ${skill.totalWrong}</span></span>
                        </div>
                        <div class="gr-skill-meta">${escHtml(unitTitle)}</div>
                        ${top ? `<div class="gr-misc">💡 Often: ${escHtml(friendlyMisconception(top))}</div>` : ''}
                        ${wrongs.length ? `<div class="gr-wrongs">${wrongs.map(w => `<span class="gr-wrong">wrote <b>${escHtml(w.userAnswer)}</b> · answer <b>${escHtml(w.correctAnswer)}</b></span>`).join('')}</div>` : ''}
                    </div>`;
            });
            html += `</section>`;
        }

        html += `<section class="gr-section"><h3 class="gr-section-title">🌟 Solid</h3>`;
        if (mastered.length) {
            const byUnit = {};
            mastered.forEach(({ id }) => {
                const u = idx[id];
                const key = u ? u.id : '_other';
                if (!byUnit[key]) byUnit[key] = { icon: u ? u.icon : '✔️', title: u ? u.title : 'Times tables', count: 0 };
                byUnit[key].count++;
            });
            html += `<p class="gr-solid-count">Valerie has mastered <b>${mastered.length}</b> skill${mastered.length === 1 ? '' : 's'} (right on the first try 3 times in a row).</p>`;
            html += `<div class="gr-chips">${Object.values(byUnit).map(g => `<span class="gr-chip">${g.icon} ${escHtml(g.title)} <b>×${g.count}</b></span>`).join('')}</div>`;
        } else {
            html += `<p class="gr-solid-count">No skills mastered yet. Getting a skill right on the first try 3 times in a row earns it.</p>`;
        }
        html += `</section>`;

        const bossLine = (grade) => {
            const ids = getUnitsForGrade(grade).map(u => u.id);
            const beaten = Adaptive.countBossWins(ids);
            const attempts = ids.reduce((n, id) => n + Adaptive.getBoss(id).attempts, 0);
            return `<span class="gr-chip">${Story.world(grade).item.emoji} ${grade} grade bosses <b>${beaten}/${ids.length}</b> · ${attempts} battle${attempts === 1 ? '' : 's'}</span>`;
        };
        // Fact fluency: per-operation mastery, today's minutes, the facts she misses most
        const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const factsState = Adaptive.getFactsState();
        const lastWeek = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - i); return iso(d); });
        const goalDaysThisWeek = lastWeek.filter(day => factsState.goalDays.includes(day)).length;
        const tricky = Facts.trickiest(8);
        const factLine = op => {
            const c = Facts.counts(op);
            return `<span class="gr-chip">${Facts.SYMBOL[op]} ${Facts.OP_NAME[op]} <b>${c.mastered}/${c.total}</b> mastered · ${c.learning} learning</span>`;
        };
        const goalMinutes = Facts.goalMinutes();
        html += `<section class="gr-section"><h3 class="gr-section-title">⚡ Fact fluency (Fact Dash)</h3>
            <p class="gr-solid-count">Today: <b>${Facts.goalReachedToday() ? `✅ ${Facts.minutesToday()} minutes (goal: ${goalMinutes})` : `${Facts.minutesToday()} of ${goalMinutes} minutes`}</b> · daily goal met on <b>${goalDaysThisWeek} of the last 7 days</b>${Facts.streak() > 1 ? ` · 🔥 ${Facts.streak()}-day streak` : ''}.
            A fact counts as mastered after 3 correct answers in under 3 seconds on at least 2 different days.</p>
            <div class="gr-chips">${Facts.OPS.map(factLine).join('')}</div>
            ${tricky.length ? `<div class="gr-misc" style="margin-top:10px">🎯 Trickiest right now: ${tricky.map(f => {
                const s = Facts.stats()[f.key];
                const misses = s[4] - s[5];
                return `<b>${escHtml(f.text)} = ${f.answer}</b>${misses > 0 ? ` (missed ${misses}×)` : ''}`;
            }).join(', ')}</div>` : ''}
        </section>`;

        html += `<section class="gr-section"><h3 class="gr-section-title">⚔️ Boss battles</h3>
            <p class="gr-solid-count">Timed challenges that mix every skill in a unit. Answers count toward skill mastery like normal practice.</p>
            <div class="gr-chips">${bossLine('3rd')}${bossLine('4th')}</div></section>`;

        document.getElementById('grownups-report').innerHTML = html;
        Rewards.renderGrownupTools(document.getElementById('grownups-tools'));
    }

    return {
        init,
        /** @returns {MathUnit[]} */
        getAllUnits() { return ALL_UNITS; },

        showScreen,

        showWorldSelect() {
            AudioManager.click();
            const desc = document.getElementById('facts-world-desc');
            if (desc) {
                desc.textContent = Facts.goalReachedToday()
                    ? "✅ Today's facts are done!"
                    : `Daily × ÷ + − facts · ${Facts.minutesToday()} of ${Facts.goalMinutes()} min today`;
            }
            showScreen('screen-world-select');
        },

        /** @returns {'3rd'|'4th'} the world she last opened */
        getCurrentGrade() { return currentGrade; },

        showFacts() {
            AudioManager.click();
            FactDash.open('map');
        },

        showMap(grade) {
            if (grade) currentGrade = grade;
            renderMap();
            updateStars();
            updateDaily();
            updateMuteIcon();
            showScreen('screen-map');
            // First visit to a world: meet the guide and hear the story
            Story.maybeShowPrologue(currentGrade);
        },

        /** @param {'3rd'|'4th'} grade */
        getUnitsForGrade,

        showStoryLog() {
            AudioManager.click();
            Story.showLog(currentGrade, getUnitsForGrade(currentGrade));
        },

        toggleMute() {
            AudioManager.toggleMute();
            updateMuteIcon();
        },

        /** @param {string} unitId */
        startUnit(unitId) {
            const unit = ALL_UNITS.find(u => u.id === unitId);
            if (!unit) return;
            AudioManager.click();
            Engine.startUnit(unit, unit.getExercises());
        },

        confirmExit() {
            if (confirm("Leave this round? You keep your stars, but the round won't count.")) {
                App.showMap();
            }
        },

        async showGrownups() {
            AudioManager.click();
            if (!await GrownUpGate.ask("Valerie's rewards, settings and progress report are on this page. Answer this to open it:")) return;
            renderGrownups();
            showScreen('screen-grownups');
        },

        showPracticeZone() {
            AudioManager.click();
            const practiceExercises = collectWeaknessExercises();
            const body = document.getElementById('practice-body');

            const multTablesHTML = `
                <div class="practice-section">
                    <h3 class="practice-section-title">✖️ Times Tables Free Play</h3>
                    <p class="practice-section-desc">Any table from ×1 to ×12, just for practice. (Fact Dash above picks the facts you need most, and that's where facts earn stars.)</p>
                    <div class="mult-tables-grid">
                        <button class="mult-table-btn mult-table-mixed" onclick="App.startMultiplicationPractice('mixed')">
                            🎲 Mixed (1–12)
                        </button>
                        ${Array.from({length: 12}, (_, i) => i + 1).map(n => `
                            <button class="mult-table-btn" onclick="App.startMultiplicationPractice(${n})">×${n}</button>
                        `).join('')}
                    </div>
                </div>
            `;

            const weaknessHTML = practiceExercises.length === 0
                ? `
                    <div class="practice-section">
                        <h3 class="practice-section-title">🌟 Tricky Skills</h3>
                        <div class="practice-empty">
                            <div class="practice-empty-icon">🌟</div>
                            <p>No tricky skills to practice right now!<br>Keep exploring the map to find more.</p>
                        </div>
                    </div>
                `
                : `
                    <div class="practice-section">
                        <h3 class="practice-section-title">🌟 Tricky Skills</h3>
                        <p class="practice-section-desc">${practiceExercises.length} skill${practiceExercises.length > 1 ? 's' : ''} to practice!</p>
                        <button class="btn btn-start" onclick="App.startPracticeExercises()">
                            <span class="btn-icon">💪</span> Start Practice
                        </button>
                    </div>
                `;

            const factDashHTML = `
                <div class="practice-section practice-facts">
                    <h3 class="practice-section-title">⚡ Fact Dash</h3>
                    <p class="practice-section-desc">Single-digit × ÷ + − facts with fact maps, sprints and the fact boss. Today: ${Facts.goalReachedToday() ? '✅ done!' : `${Facts.minutesToday()} of ${Facts.goalMinutes()} minutes`}</p>
                    <button class="btn btn-start" onclick="FactDash.open('practice')"><span class="btn-icon">⚡</span> Open Fact Dash</button>
                </div>
            `;

            body.innerHTML = factDashHTML + weaknessHTML + multTablesHTML;
            showScreen('screen-practice');
        },

        /** @param {number|'mixed'} table */
        startMultiplicationPractice(table) {
            AudioManager.click();
            lastPractice = { kind: 'mult', table };
            const R = Engine.Utils.rand;
            const NUM_QUESTIONS = 12;
            const skillId = table === 'mixed' ? 'mult-tables-mixed' : `mult-tables-${table}`;

            // Build a fresh batch of facts, avoiding immediate repeats
            const seen = new Set();
            /** @type {ExerciseDefinition[]} */
            const exercises = [];
            for (let i = 0; i < NUM_QUESTIONS; i++) {
                exercises.push({
                    skillId,
                    _sourceUnitId: 'mult-tables',
                    generate() {
                        let a, b, key, tries = 0;
                        do {
                            a = table === 'mixed' ? R(1, 12) : table;
                            b = R(1, 12);
                            key = `${a}x${b}`;
                            tries++;
                        } while (seen.has(key) && tries < 20);
                        if (seen.size >= 100) seen.clear();
                        seen.add(key);

                        const answer = a * b;
                        return {
                            type: 'input',
                            questionText: `What is ${a} × ${b}?`,
                            subText: `${a} × ${b} = ?`,
                            answer,
                            hint1: `Think of ${a} groups of ${b}.`,
                            hint2: b > 1
                                ? `Skip count by ${a}, ${b} times: ${Array.from({length: b - 1}, (_, i) => a * (i + 1)).join(', ')}, ?`
                                : 'Any number times 1 stays the same!',
                            hint3: `${a} × ${b} = ${answer}`
                        };
                    }
                });
            }

            Engine.startPractice(exercises);
        },

        startPracticeExercises() {
            lastPractice = { kind: 'weakness' };
            const practiceExercises = collectWeaknessExercises();
            if (practiceExercises.length > 0) {
                Engine.startPractice(Engine.Utils.shuffle(practiceExercises).slice(0, 7));
            }
        },

        repeatLastPractice() {
            if (lastPractice && lastPractice.kind === 'mult') {
                this.startMultiplicationPractice(lastPractice.table);
            } else {
                this.startPracticeExercises();
            }
        },

        // --- Progress Backup ---
        exportBackup() {
            AudioManager.click();
            try {
                const snapshot = Adaptive.exportSnapshot();
                const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                const date = new Date().toISOString().slice(0, 10);
                a.href = url;
                a.download = `valerie-math-backup-${date}.json`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
                showBackupStatus('✅ Backup saved to your downloads folder.', 'success');
            } catch (e) {
                showBackupStatus('❌ Could not create backup file.', 'error');
            }
        },

        importBackup() {
            AudioManager.click();
            const input = document.getElementById('backup-file-input');
            if (!input) return;
            input.value = ''; // allow re-selecting the same file
            input.click();
        },

        /** @param {Event} event */
        async handleBackupFile(event) {
            const input = /** @type {HTMLInputElement} */ (event.target);
            const file = input.files && input.files[0];
            if (!file) return;

            let parsed;
            try {
                parsed = JSON.parse(await file.text());
            } catch (e) {
                showBackupStatus('❌ That file isn\'t valid JSON.', 'error');
                return;
            }

            if (!confirm("Restore this backup? Valerie's current progress and study notes will be replaced.")) {
                showBackupStatus('Restore cancelled.', 'info');
                return;
            }

            showBackupStatus('⏳ Restoring…', 'info');
            const result = await Adaptive.importSnapshot(parsed);
            if (!result.ok) {
                showBackupStatus(`❌ ${result.error}`, 'error');
                return;
            }

            const note = result.synced
                ? '✅ Restored! Reloading…'
                : '✅ Restored locally (offline — open online to sync). Reloading…';
            showBackupStatus(note, 'success');
            setTimeout(() => window.location.reload(), 900);
        }
    };
})();

// Initialize on load
document.addEventListener('DOMContentLoaded', App.init);
