# 🌟 Valerie's Math Adventure

A personalized, interactive math learning app for Valerie, aligned with **3rd and 4th grade math topics**. Designed to make math fun through themes she loves — swimming 🏊‍♀️, Geometry Dash 🎮, and arts & crafts 🎨.

**Live app:** [valerie-math.vercel.app](https://valerie-math.vercel.app)

---

## ✨ Features

- **Two grade worlds** — 3rd Grade (Ocean, Dash & Craft World) and 4th Grade (Monster & Dance World)
- **26 exercise units** covering the app's 3rd and 4th grade topic map, with several story contexts per skill so practice doesn't repeat
- **Boss battles** — every unit has a boss. Timed questions mixed from the whole unit: right answers hit the boss, fast answers are ⚡ critical hits, wrong answers or running out of time cost a heart. Beating a boss opens the next unit and records a best time to race on rematches. Before a battle she can charge a 🛡️ shield with 6 quick facts; it blocks one hit
- **Story & characters** — each world has a guide (Coral 🧜‍♀️ in 3rd grade, Fizz 🐲 in 4th) who tells the story, points to the next boss, and cheers during battles. Each boss win returns a collectible (🐚 Star Shells / 💎 Rhythm Gems) and unlocks a story chapter
- **Fact Dash** — daily practice of all 390 single-digit facts (multiplication 0×0–9×9, division like 56 ÷ 7, addition 0+0–9+9, subtraction within 20 like 15 − 7). 5 minutes a day by default; change it on the grown-ups page:
  - Every fact is tracked on its own. It's *mastered* after 3 correct answers in under 3 seconds on at least 2 different days; a fact answered fast the first time is fast-tracked, so known facts clear quickly
  - Rounds of 20 favor facts she's learning, starting with the 6s, 7s and 8s (`FOCUS` in `js/facts.js`); a missed fact shows the answer and a strategy tip, she retypes it, and it comes back a few questions later
  - × and ÷ rounds take turns. New ÷ facts start with ones whose × fact she knows. A + or − round joins in only while she has facts there she's missing; she can always pick one herself
  - Each round has one small goal (like "Master 2 facts") and a 👻 ghost to race: her best time from her last 5 rounds of that kind
  - Answers check themselves as soon as enough digits are typed; a 3-second ⚡ bar shows the fluency target
  - 60-second sprints with personal bests, one-number practice (e.g. only 7s), a fact boss (Chompy the Fact-a-saurus) that uses her weakest facts, and fact maps that light up as facts are mastered
  - The guide mentions Fact Dash once a day, then goes back to the story
- **Stars & real rewards** — see [Stars, rewards and unlocking](#-stars-rewards-and-unlocking)
- **Keyboard friendly** — type and press Enter, press 1–4 to pick a multiple-choice answer, T/F for true/false, Enter to continue
- **Adaptive difficulty** — questions get harder or easier based on consecutive correct/wrong streaks
- **Misconception detection** — identifies specific error patterns and shows targeted hints
- **Mastery-based progress** — a skill is mastered by getting it right on the first try 3 times in a row; mastering 60% of a unit's skills (or beating its boss) opens the next unit
- **Practice Zone** — missed skills are queued for reinforcement, plus free-play multiplication tables (×1–×12 and mixed)
- **Cross-device persistence** — progress is saved to the cloud via Vercel KV and syncs across any browser or device
- **Progress Backup** — export and restore progress + study notes with a JSON backup file
- **Animations & audio** — confetti celebrations, sound effects, and smooth transitions

---

## ⭐ Stars, rewards and unlocking

**Only first tries count.** Typed questions allow 3 tries, multiple choice 2, and two-choice questions 1, so guessing can't earn anything. Getting it on a retry shows up on the results screen but doesn't add stars or build mastery.

| Stars | For |
|------:|-----|
| +1 | Each question right on the first try (unit rounds and Practice Zone) |
| +5 | Mastering a skill, the first time |
| +1 | Mastering a fact, the first time |
| +2 | Meeting a Fact Dash round's goal (3 paid goals a day) |
| +3 | Finishing the day's Fact Dash minutes |
| +5 | Beating a boss for the first time |
| +2 | A new best boss time or sprint score |

Free-play times tables and replays of a unit she has completely mastered earn nothing. The rules are in `STARS` in `js/rewards.js`.

**Rewards** are real things she trades stars for, like picking the movie. Set them on the "For grown-ups" page: emoji, name and price. She picks one to save for and its progress bar shows on the map. Trading takes the stars out of her jar.

**Starting prices** (100–150 ⭐, and 300 ⭐ for a bigger one) aim for about one small reward a week. They come from simulating 15 minutes of practice on 4–5 days a week with the app's real rules: about 135–160 ⭐ a week on average, more at first and 100–135 later on. Her accuracy and speed in that simulation are guesses, so after her first full week the grown-ups page shows what she really earns.

**The grown-up question** (a 2-digit × 2-digit problem) guards the grown-ups page and confirms every trade. It's a speed bump, not security: anyone with a calculator can answer it.

---

## 🗂️ Project Structure

```
valerie-math-app/
├── index.html              # Main entry point
├── vercel.json             # Vercel config (empty — platform defaults are correct here)
├── package.json            # Dependencies (@vercel/kv)
├── api/
│   └── progress.js         # Serverless API: GET/POST progress to Vercel KV
├── css/
│   └── styles.css          # All styling (animations, themes, responsive layout)
└── js/
    ├── app.js              # App controller (screen routing, map rendering)
    ├── engine.js           # Exercise rendering engine (all question types)
    ├── boss.js             # Boss battles: timer, HP/hearts, crits, results
    ├── story.js            # Guides, villains, per-unit bosses and story chapters
    ├── facts.js            # Fact Dash core: 390 facts, strategy tips, mastery, round builder, goals
    ├── fact-dash.js        # Fact Dash screens: rounds, sprint, fact maps, fact boss, boss shields
    ├── rewards.js          # Star rules, star jar, rewards screen, reward editor
    ├── gate.js             # The grown-up question
    ├── skill-names.js      # Kid-friendly name for every skill
    ├── adaptive.js         # Adaptive difficulty, mastery tracking, unlocks, cloud sync
    ├── types.js            # Shared JSDoc contracts for editor/type checking
    ├── animations.js       # Confetti, particle effects, mascot animations
    ├── audio.js            # Sound effects (correct, wrong, celebration)
    └── units/              # Individual exercise unit files
        ├── multiplication.js
        ├── multiplication-1digit.js
        ├── addition-subtraction.js
        ├── division.js
        ├── fractions.js
        ├── patterns.js
        ├── geometry.js
        ├── area.js
        ├── perimeter.js
        ├── time.js
        ├── measurement.js
        ├── data-graphs.js
        ├── 4-place-value.js
        ├── 4-add-sub-estimation.js
        ├── 4-multiply-1digit.js
        ├── 4-multiply-2digit.js
        ├── 4-division.js
        ├── 4-factors-multiples.js
        ├── 4-equiv-fractions.js
        ├── 4-add-sub-fractions.js
        ├── 4-multiply-fractions.js
        ├── 4-decimals.js
        ├── 4-angles.js
        ├── 4-area-perimeter.js
        ├── 4-measurement.js
        └── 4-plane-figures.js
```

---

## 🚀 Getting Started

### Running locally

```bash
npm install
npx vercel dev
```

`vercel dev` serves the static files and runs the `/api/progress` serverless function locally, so cloud sync works during development.

> Without `vercel dev`, you can still open `index.html` directly in a browser — progress will fall back to `localStorage` automatically.

### Deploying to Vercel

```bash
vercel --prod
```

The `/api/progress` endpoint requires a **Vercel KV (Upstash Redis)** store connected to the project. Add one via the [Vercel Marketplace](https://vercel.com/marketplace?category=storage&search=redis) — the required environment variables are injected automatically.

---

## 🔎 Development Checks

This app is intentionally framework-free, so there is no build step. Before changing shared engine code, API code, or unit generators, run:

```bash
npm run check
```

The check script runs `node --check` across JavaScript files, then loads every unit file with a small `Engine.Utils` harness and generates ~13,000 questions (8 samples of every exercise × difficulty × modality). It verifies that:

- Every generator terminates for each difficulty level
- Multiple-choice options include the correct answer, are unique, and no other option is numerically equal to it (e.g. `1/2` and `2/4` both offered)
- Every arithmetic statement in question text, hints, visuals, worked examples and targeted hints is true (`6 × 7 = 42`, `3/8 + 2/8 = 5/8`, `17 ÷ 5 = 3 R 2`)
- Typed answers can actually be typed: finite, non-negative numbers without floating-point noise (`0.1 + 0.2` style)
- True/false answers are booleans, click-to-build targets fit their grid, and custom `checkAnswer` functions accept the answer
- Hint text and targeted misconception hints are complete and don't contain unresolved generated values
- Declared `exerciseCount` values match the number of generated exercises
- Fact Dash: all 390 facts have the right answer and a strategy tip whose arithmetic is true and reaches the answer; the mastery rules hold (fast-track, two-day rule, misses reset, slow answers don't count); rounds have 20 valid facts, no back-to-back repeats, start with 6s/7s/8s, and include the facts she's learning; every round goal can be met with the facts in the round

`scripts/check-progress.js` then runs the real app and server code to check that only first tries build mastery, rounds alone never open a unit, star bonuses pay once, every skill has a name, older saves keep everything, and the browser and server clean a save the same way.

`npm test` runs the same checks.

---

## 📚 Curriculum Coverage

### 3rd Grade Units
| Unit | Topic |
|------|-------|
| 🌊 | Intro to Multiplication |
| 🏊 | 1-Digit Multiplication |
| ➕ | Addition & Subtraction |
| ➗ | Division |
| 🍕 | Fractions |
| 🔷 | Patterns |
| 📐 | Geometry |
| 📦 | Area |
| 📏 | Perimeter |
| 🕐 | Time |
| 📊 | Measurement |
| 📈 | Data & Graphs |

### 4th Grade Units
| Unit | Topic |
|------|-------|
| 🔢 | Place Value |
| ➕ | Addition, Subtraction & Estimation |
| ✖️ | Multiply by 1-Digit |
| ✖️ | Multiply by 2-Digit |
| ➗ | Division |
| 🔢 | Factors & Multiples |
| 🍕 | Equivalent Fractions |
| ➕ | Add & Subtract Fractions |
| ✖️ | Multiply Fractions |
| 🔟 | Decimals |
| 📐 | Angles |
| 📦 | Area & Perimeter |
| 📏 | Measurement |
| 🔷 | Plane Figures |

---

## 🛠️ Tech Stack

- **HTML5 / Vanilla CSS / Vanilla JavaScript** — no framework, no build step
- **Vercel** — hosting and serverless functions
- **Vercel KV (Upstash Redis)** — cloud persistence for cross-device progress sync
- **Google Fonts** — Fredoka One & Nunito

---

## 🎨 Assets & Credits

- **UI & Sound Effects** — Created by [Kenney](https://www.kenney.nl) (Creative Commons Zero, CC0)


---

## 💾 Progress & Data

Progress is saved in two places:

1. **Cloud (Vercel KV)** — loaded first on every page visit, then debounced to avoid excessive writes. Works across any browser or device.
2. **localStorage** — used as an offline fallback if the network is unavailable.

Valerie's progress can also be exported from the "For grown-ups" page as a JSON backup file and restored on another device. Backups include unit completion, stars, skill mastery, wrong-answer study notes, misconception counts, the weakness queue, unlocked units, boss records (wins, best times), which story scenes she has seen, Fact Dash progress (per-fact stats, daily minutes, round times, sprint bests), her star jar and rewards, and settings. The per-visit session state is not included.

No user accounts or personal data are collected. All progress is stored under a single key for Valerie.

---

## 🧠 Adaptive Engine

- **Difficulty levels (1–3)** are tracked per skill, from first tries only. Three in a row right bump difficulty up; two in a row wrong bump it down.
- **Modality switching** picks between standard input, multiple choice, and worked examples based on recent performance.
- **Weakness queue** tracks skills the player has missed and surfaces them in the Practice Zone until they're mastered again.
- **Hint escalation** — hint level persists across retries of the same question, so each subsequent attempt gets a more direct nudge.
- **Boss battles feed the same model** — boss answers update skill mastery, difficulty, the weakness queue and the daily goal just like a normal round (timeouts don't count as a wrong answer).
