/* ===== STAR JAR & REWARDS ===== */
/* Valerie earns stars for right first tries, mastery and wins (plus a few for her
   daily fact minutes, but none for just finishing rounds) and trades them for real
   rewards a grown-up has set. This file owns the star rules, the rewards screen,
   the goal bar, and the grown-up editor. */
/// <reference path="./types.js" />

const Rewards = (() => {
    /** What earns stars, and how many. */
    const STARS = {
        firstTry: 1,        // each question right on the first try (unit rounds, Practice Zone)
        skillMastered: 5,   // a skill mastered for the first time
        factMastered: 1,    // a Fact Dash fact mastered for the first time
        factGoal: 2,        // a Fact Dash round's goal met
        factDay: 3,         // today's Fact Dash minutes done
        sprintBest: 2,      // a new 60-second sprint best
        bossFirstWin: 5,    // a boss beaten for the first time
        bossBestTime: 2     // a boss rematch won in a new best time
    };

    /** Rewards on a new star jar. Prices aim for about one a week; see README. */
    const STARTER_REWARDS = [
        { id: 'snack', emoji: '🍿', name: 'Pick a special snack', cost: 100 },
        { id: 'movie', emoji: '🎬', name: 'Pick the family movie', cost: 120 },
        { id: 'dinner', emoji: '🍝', name: "Choose what's for dinner", cost: 120 },
        { id: 'bedtime', emoji: '🌙', name: 'Stay up 15 minutes later', cost: 150 },
        { id: 'icecream', emoji: '🍦', name: 'Go out for ice cream', cost: 300 }
    ];

    const NEW_REWARD_COST = 100;

    const esc = Engine.escapeHtml;
    const $ = (/** @type {string} */ id) => document.getElementById(id);

    /** Live state. Read it fresh each time: committing replaces the object. */
    function jar() { return Adaptive.getRewardsState(STARTER_REWARDS); }

    function isoDay(daysAgo = 0) {
        const d = new Date();
        d.setDate(d.getDate() - daysAgo);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    /** The reward she's saving for: her pick, or the cheapest until she picks. */
    function goal() {
        const { items, goalId } = jar();
        return items.find(item => item.id === goalId) || [...items].sort((a, b) => a.cost - b.cost)[0] || null;
    }

    function share(item) { return Math.min(100, Math.floor((jar().balance / item.cost) * 100)); }

    // --- Goal bar and star breakdown (map, results, Fact Dash) ---------------

    /** Progress toward the reward she's saving for. Opens the rewards screen. */
    function goalBarHTML() {
        const { balance } = jar();
        const item = goal();
        if (!item) {
            return `<button type="button" class="goal-bar" onclick="Rewards.open()">
                <span class="goal-emoji" aria-hidden="true">⭐</span>
                <span class="goal-main"><span class="goal-name">${balance} star${balance === 1 ? '' : 's'} saved up</span>
                <span class="goal-note">Ask a grown-up to add a reward to save for!</span></span></button>`;
        }
        const ready = balance >= item.cost;
        return `<button type="button" class="goal-bar${ready ? ' ready' : ''}" onclick="Rewards.open()">
                <span class="goal-emoji" aria-hidden="true">${esc(item.emoji)}</span>
                <span class="goal-main"><span class="goal-name">${ready ? '🎁 You can get: ' : 'Saving for: '}${esc(item.name)}</span>
                <span class="goal-track"><span style="width:${share(item)}%"></span></span></span>
                <span class="goal-count">${balance} / ${item.cost} ⭐</span></button>`;
    }

    /**
     * What she just earned, line by line, with the goal bar underneath.
     * @param {{label: string, stars: number}[]} lines
     * @param {string} [note] shown instead of (or after) the lines
     */
    function earnedHTML(lines, note = '') {
        const shown = lines.filter(line => line.stars > 0);
        return `<div class="earned">
            ${shown.length ? `<ul class="earned-lines">${shown.map(line =>
                `<li><span>${esc(line.label)}</span><b>+${line.stars} ⭐</b></li>`).join('')}</ul>` : ''}
            ${note ? `<p class="earned-note">${esc(note)}</p>` : ''}
            ${goalBarHTML()}
        </div>`;
    }

    // --- Rewards screen ------------------------------------------------------

    function render() {
        const { balance, lifetime, items, claims } = jar();
        const saving = goal();
        const card = item => {
            const ready = balance >= item.cost;
            const isGoal = saving && saving.id === item.id;
            return `
                <li class="reward-card${ready ? ' ready' : ''}${isGoal ? ' goal' : ''}">
                    <span class="reward-emoji" aria-hidden="true">${esc(item.emoji)}</span>
                    <div class="reward-main">
                        <b>${esc(item.name)}</b>
                        <span class="goal-track"><span style="width:${share(item)}%"></span></span>
                        <span class="reward-left">${ready ? `${item.cost} ⭐ · you have enough!` : `${balance} / ${item.cost} ⭐ · ${item.cost - balance} to go`}</span>
                    </div>
                    ${ready
                        ? `<button type="button" class="btn btn-success" data-claim="${esc(item.id)}">🎁 Trade ${item.cost} ⭐</button>`
                        : isGoal
                            ? '<span class="reward-goal">🎯 Saving for this</span>'
                            : `<button type="button" class="reward-pick" data-goal="${esc(item.id)}">Save for this</button>`}
                </li>`;
        };
        $('rewards-home').innerHTML = `
            <h2 class="facts-title">⭐ My Rewards</h2>
            <div class="jar"><b>${balance}</b> <span>star${balance === 1 ? '' : 's'} in your jar</span><small>${lifetime} earned so far</small></div>
            ${items.length
                ? `<ul class="reward-list">${[...items].sort((a, b) => a.cost - b.cost).map(card).join('')}</ul>`
                : '<p class="facts-sub">No rewards yet. Ask a grown-up to add some on the "For grown-ups" page!</p>'}
            <div class="facts-family">
                <div class="facts-section-title">How to earn stars</div>
                <ul class="star-rules">
                    <li><b>+${STARS.firstTry}</b> Get a question right on the first try</li>
                    <li><b>+${STARS.skillMastered}</b> Master a skill (3 first tries in a row)</li>
                    <li><b>+${STARS.factMastered}</b> Master a fact in Fact Dash</li>
                    <li><b>+${STARS.factGoal}</b> Meet a Fact Dash round's goal</li>
                    <li><b>+${STARS.factDay}</b> Finish today's Fact Dash minutes</li>
                    <li><b>+${STARS.bossFirstWin}</b> Beat a new boss</li>
                    <li><b>+${STARS.bossBestTime}</b> Beat your best boss time or sprint score</li>
                </ul>
            </div>
            ${claims.length ? `<div class="facts-family">
                <div class="facts-section-title">Rewards you've earned</div>
                <ul class="claim-list">${claims.slice(0, 10).map(c => `<li>${esc(c.emoji)} ${esc(c.name)} <small>${new Date(c.at).toLocaleDateString()}</small></li>`).join('')}</ul>
            </div>` : ''}`;
    }

    /** @param {string} id */
    async function claim(id) {
        const item = jar().items.find(i => i.id === id);
        if (!item || jar().balance < item.cost) return;
        const confirmed = await GrownUpGate.ask(`Valerie wants to trade ${item.cost} ⭐ for "${item.name}". Answer this to say yes:`);
        const state = jar();
        if (!confirmed || state.balance < item.cost) return;
        state.balance -= item.cost;
        state.claims.unshift({ emoji: item.emoji, name: item.name, cost: item.cost, at: Date.now() });
        if (state.goalId === id) state.goalId = null;
        Adaptive.commitRewards();
        render();
        AudioManager.fanfare();
        Animations.celebrate();
        Animations.emojiRain([item.emoji, '⭐', '🎉']);
    }

    // --- Grown-up editor -------------------------------------------------------

    function rowHTML(item) {
        return `
            <li class="rw-row" data-id="${esc(item.id)}">
                <input class="rw-emoji" type="text" value="${esc(item.emoji)}" maxlength="16" aria-label="Emoji">
                <input class="rw-name" type="text" value="${esc(item.name)}" maxlength="60" placeholder="What does she get?" aria-label="Reward">
                <input class="rw-cost" type="number" value="${item.cost}" min="1" max="9999" step="5" aria-label="Price in stars"><span aria-hidden="true">⭐</span>
                <button type="button" class="rw-delete" aria-label="Delete ${esc(item.name || 'this reward')}">✕</button>
            </li>`;
    }

    /** Settings, reward list and star jar on the grown-ups page. Changes save as they're made. */
    function renderGrownupTools(container) {
        const { items, balance, claims, days } = jar();
        const { factMinutes } = Adaptive.getSettings();
        const week = Array.from({ length: 7 }, (_, i) => days[isoDay(i)] || 0).reduce((a, b) => a + b, 0);
        const fullWeek = Object.keys(days).some(day => day <= isoDay(6));
        container.innerHTML = `
            <section class="gr-section">
                <h3 class="gr-section-title">🎁 Rewards</h3>
                <p class="gr-solid-count">Valerie trades stars for these, and you confirm each trade with a question like the one you just answered.
                    ${fullWeek && week >= 20
                        ? `She earned <b>${week} ⭐ in the last 7 days</b>, so that's about what a once-a-week reward should cost.`
                        : 'The starting prices aim for one small reward a week. Once she has practiced for a week, her real stars per week will show here.'}</p>
                <ul class="rw-list">${items.map(rowHTML).join('')}</ul>
                <div class="rw-actions">
                    <button type="button" class="reward-pick rw-add">+ Add a reward</button>
                    <label class="rw-jar">Stars in her jar <input type="number" class="rw-cost" id="rw-balance" value="${balance}" min="0" max="99999"></label>
                    <span class="rw-saved" role="status"></span>
                </div>
                ${claims.length ? `<p class="gr-misc">Traded so far: ${claims.slice(0, 5).map(c => `${esc(c.emoji)} ${esc(c.name)} (${new Date(c.at).toLocaleDateString()})`).join(', ')}</p>` : ''}
            </section>
            <section class="gr-section">
                <h3 class="gr-section-title">⚙️ Settings</h3>
                <div class="set-row"><span id="set-minutes">Fact Dash minutes a day</span>
                    <div class="facts-tabs" role="group" aria-labelledby="set-minutes">
                        ${[3, 5, 10, 15].map(m => `<button type="button" class="facts-tab${m === factMinutes ? ' on' : ''}" data-minutes="${m}" aria-pressed="${m === factMinutes}">${m}</button>`).join('')}
                    </div>
                </div>
            </section>`;

        const list = container.querySelector('.rw-list');
        const saved = text => {
            const el = container.querySelector('.rw-saved');
            el.textContent = text;
            clearTimeout(Number(el.dataset.timer));
            el.dataset.timer = String(setTimeout(() => { el.textContent = ''; }, 2500));
        };
        const saveRows = () => {
            const state = jar();
            state.items = [...list.querySelectorAll('.rw-row')].map(row => ({
                id: row.dataset.id,
                emoji: row.querySelector('.rw-emoji').value,
                name: row.querySelector('.rw-name').value,
                cost: Math.round(Number(row.querySelector('.rw-cost').value))
            }));
            Adaptive.commitRewards();
            saved('Saved ✓');
        };

        list.addEventListener('change', e => {
            const row = e.target.closest('.rw-row');
            const name = row.querySelector('.rw-name'), cost = row.querySelector('.rw-cost');
            const existing = jar().items.find(i => i.id === row.dataset.id);
            // An emptied name or price goes back to what it was; ✕ is how to delete
            if (!(Number(cost.value) >= 1)) cost.value = String(existing ? existing.cost : NEW_REWARD_COST);
            if (!name.value.trim()) {
                if (!existing) return; // still being typed
                name.value = existing.name;
            }
            saveRows();
        });
        list.addEventListener('click', e => {
            const button = e.target.closest('.rw-delete');
            if (!button) return;
            const row = button.closest('.rw-row');
            const name = row.querySelector('.rw-name').value.trim();
            if (name && !confirm(`Delete "${name}"?`)) return;
            row.remove();
            saveRows();
        });
        container.querySelector('.rw-add').addEventListener('click', () => {
            list.insertAdjacentHTML('beforeend', rowHTML({ id: `r${Date.now().toString(36)}`, emoji: '🎁', name: '', cost: NEW_REWARD_COST }));
            list.lastElementChild.querySelector('.rw-name').focus();
        });
        container.querySelector('#rw-balance').addEventListener('change', e => {
            const state = jar();
            state.balance = Math.max(0, Math.round(Number(e.target.value)) || 0);
            Adaptive.commitRewards();
            e.target.value = String(jar().balance);
            saved('Saved ✓');
        });
        container.querySelectorAll('[data-minutes]').forEach(button => {
            button.addEventListener('click', () => {
                Adaptive.updateSettings({ factMinutes: Number(button.dataset.minutes) });
                renderGrownupTools(container);
            });
        });
    }

    return {
        STARS,
        goalBarHTML,
        earnedHTML,
        renderGrownupTools,

        balance() { return jar().balance; },

        /**
         * Put stars in the jar.
         * @param {number} stars
         * @returns {number} the stars added, for adding up a round
         */
        earn(stars) {
            if (stars <= 0) return 0;
            const state = jar();
            state.balance += stars;
            state.lifetime += stars;
            state.days[isoDay()] = (state.days[isoDay()] || 0) + stars;
            Adaptive.commitRewards();
            return stars;
        },

        open() {
            AudioManager.click();
            render();
            App.showScreen('screen-rewards');
        },

        /** Wire up the rewards screen once (its contents re-render). */
        init() {
            $('rewards-home').addEventListener('click', e => {
                const button = e.target.closest('[data-claim], [data-goal]');
                if (!button) return;
                AudioManager.click();
                if (button.dataset.claim) { claim(button.dataset.claim); return; }
                jar().goalId = button.dataset.goal;
                Adaptive.commitRewards();
                render();
            });
        }
    };
})();
