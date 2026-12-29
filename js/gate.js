/* ===== GROWN-UP QUESTION ===== */
/* A 2-digit × 2-digit multiplication that keeps Valerie from changing rewards or
   settings, and from handing herself a reward. It's a speed bump, not security. */

const GrownUpGate = (() => {
    /** No multiples of 10 or 11: those are easy to do in your head. */
    function pickFactor() {
        let n;
        do { n = Engine.Utils.rand(23, 89); } while (n % 10 === 0 || n % 11 === 0);
        return n;
    }

    return {
        /**
         * Ask the question. Resolves true once it's answered, false if cancelled.
         * A wrong answer brings a new question, so it can't be narrowed down.
         *
         * @param {string} message what the grown-up is confirming (plain text)
         * @returns {Promise<boolean>}
         */
        ask(message) {
            return new Promise(resolve => {
                document.getElementById('grownup-gate')?.remove();
                const overlay = document.createElement('div');
                overlay.id = 'grownup-gate';
                overlay.className = 'story-overlay';
                overlay.innerHTML = `
                    <form class="story-card gate-card" role="dialog" aria-modal="true" aria-labelledby="gate-title" novalidate>
                        <div class="story-title" id="gate-title">🔑 Grown-ups only</div>
                        <p class="gate-message">${Engine.escapeHtml(message)}</p>
                        <label class="gate-question"><span id="gate-problem"></span>
                            <input id="gate-input" class="gate-input" type="text" inputmode="numeric" maxlength="5" autocomplete="off">
                        </label>
                        <p class="gate-error" id="gate-error" role="alert"></p>
                        <div class="story-footer">
                            <button type="button" class="btn gate-cancel">Cancel</button>
                            <button type="submit" class="btn btn-primary">Check</button>
                        </div>
                    </form>`;
                document.body.appendChild(overlay);

                const input = /** @type {HTMLInputElement} */ (overlay.querySelector('#gate-input'));
                let answer = 0;
                const newProblem = () => {
                    const a = pickFactor(), b = pickFactor();
                    answer = a * b;
                    overlay.querySelector('#gate-problem').textContent = `${a} × ${b} =`;
                    input.value = '';
                    input.focus();
                };
                const close = passed => {
                    overlay.remove();
                    resolve(passed);
                };
                overlay.querySelector('form').addEventListener('submit', e => {
                    e.preventDefault();
                    const typed = input.value.replace(/[^\d]/g, '');
                    if (typed === '') { input.focus(); return; }
                    if (Number(typed) === answer) { close(true); return; }
                    overlay.querySelector('#gate-error').textContent = "That's not it. Here's a new one.";
                    newProblem();
                });
                overlay.querySelector('.gate-cancel').addEventListener('click', () => close(false));
                overlay.addEventListener('keydown', e => { if (e.key === 'Escape') close(false); });
                newProblem();
            });
        }
    };
})();
