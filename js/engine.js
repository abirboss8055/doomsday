window.Doomsday = window.Doomsday || {};

window.Doomsday.Engine = (() => {
    const ROSTER = window.Doomsday.ROSTER;
    const Sound = window.Doomsday.Sound;

    const canvas = document.getElementById('game-canvas');
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    const GROUND_Y = 456;
    const GRAVITY = 1900;

    const keys = {};
    const justPressed = {};

    window.addEventListener('keydown', (e) => {
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
            if (!document.getElementById('arena-screen').classList.contains('hidden')) e.preventDefault();
        }
        if (!keys[e.code]) justPressed[e.code] = true;
        keys[e.code] = true;
    });

    window.addEventListener('keyup', (e) => { keys[e.code] = false; });

    const state = {
        running: false,
        lastTime: 0,
        config: null,
        onMatchOver: null,
        round: 1,
        p1Wins: 0,
        p2Wins: 0,
        timer: 99,
        phase: 'intro',
        phaseTimer: 0,
        bannerText: '',
        bannerSub: '',
        bannerColor: '#FFC93C',
        hitstop: 0,
        shake: 0,
        darkSky: 0,
        p1: null,
        p2: null,
        projectiles: [],
        beams: [],
        particles: [],
        floatingTexts: [],
        embers: Array.from({ length: 28 }, () => ({
            x: Math.random() * W,
            y: Math.random() * GROUND_Y,
            r: 1 + Math.random() * 2.2,
            vy: -15 - Math.random() * 25,
            vx: (Math.random() - 0.5) * 18
        }))
    };

    class Fighter {
        constructor(charId, x, facing, isP1) {
            const data = ROSTER[charId];
            this.data = data;
            this.id = charId;
            this.isP1 = isP1;
            this.x = x;
            this.y = GROUND_Y;
            this.vx = 0;
            this.vy = 0;
            this.height = 122;
            this.facing = facing;
            this.hp = data.maxHp;
            this.maxHp = data.maxHp;
            this.meter = 25;
            this.state = 'idle';
            this.stateTimer = 0;
            this.attackType = null;
            this.attackHasHit = false;
            this.attackDuration = 0;
            this.attackElapsed = 0;
            this.s1Cd = 0;
            this.s2Cd = 0;
            this.slowTimer = 0;
            this.comboCount = 0;
            this.comboTimer = 0;
            this.flashTimer = 0;
            this.aiThinkTimer = 0;
            this.aiDecision = 'idle';
        }
        get onGround() { return this.y >= GROUND_Y - 0.5; }
        get isBlocking() { return this.state === 'block'; }
        get centerY() { return this.y - this.height * 0.52; }
        gainMeter(n) { this.meter = Math.min(100, this.meter + n); }
    }

    function spawnParticles(x, y, color, count = 12, speed = 260) {
        for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const spd = 60 + Math.random() * speed;
            state.particles.push({
                x, y, vx: Math.cos(angle) * spd, vy: Math.sin(angle) * spd - 60,
                size: 2.5 + Math.random() * 4, color, life: 0.25 + Math.random() * 0.35, maxLife: 0.6
            });
        }
    }

    function spawnFloatingText(x, y, text, color = '#FFC93C') {
        state.floatingTexts.push({ x, y, text, color, life: 0.9, vy: -55 });
    }

    function setupRound() {
        state.p1 = new Fighter(state.config.p1Char, 240, 1, true);
        state.p2 = new Fighter(state.config.p2Char, W - 240, -1, false);
        state.timer = 99;
        state.projectiles = [];
        state.beams = [];
        state.particles = [];
        state.floatingTexts = [];
        state.darkSky = 0;
        state.phase = 'intro';
        state.phaseTimer = 1.6;
        state.bannerText = `ROUND ${state.round}`;
        state.bannerSub = 'PREPARE FOR BATTLE';
        state.bannerColor = '#FFC93C';
    }

    function applyDamage(attacker, defender, rawDmg, knockX, knockY, isHeavy = false, stunTime = 0.26) {
        if (defender.state === 'ko') return;
        if (state.phase === 'finish_him' && defender.state === 'dizzy') {
            finishOpponent(attacker, defender, false);
            return;
        }

        let dmg = rawDmg;
        if (defender.isBlocking && defender.state !== 'dizzy') {
            dmg = Math.round(rawDmg * 0.22);
            defender.vx = attacker.facing * (knockX * 0.45);
            defender.gainMeter(6);
            attacker.gainMeter(4);
            Sound.block();
            spawnParticles(defender.x - defender.facing * 18, defender.centerY, '#FFC93C', 10, 180);
            spawnFloatingText(defender.x, defender.y - defender.height - 10, 'BLOCKED', '#D9DADC');
        } else {
            defender.state = 'hitstun';
            defender.stateTimer = stunTime;
            defender.attackType = null;
            defender.vx = attacker.facing * knockX;
            if (knockY) defender.vy = -knockY;
            defender.flashTimer = 0.14;
            defender.gainMeter(10);
            attacker.gainMeter(isHeavy ? 14 : 9);
            attacker.comboCount++;
            attacker.comboTimer = 1.35;
            if (isHeavy) { Sound.hitHeavy(); state.hitstop = 0.065; state.shake = 9; }
            else { Sound.hitLight(); state.hitstop = 0.03; state.shake = 4; }
            spawnParticles(defender.x, defender.centerY, attacker.data.accent, isHeavy ? 18 : 10, isHeavy ? 340 : 220);
            spawnFloatingText(defender.x, defender.y - defender.height - 14, `-${dmg}`, isHeavy ? '#FFC93C' : '#FFFFFF');
        }

        defender.hp = Math.max(0, defender.hp - dmg);
        if (defender.hp <= 0) {
            const attackerWins = attacker.isP1 ? state.p1Wins : state.p2Wins;
            if (attackerWins === 1 && state.phase === 'fight') {
                defender.hp = 1;
                defender.state = 'dizzy';
                defender.stateTimer = 4.2;
                defender.vx = 0;
                state.phase = 'finish_him';
                state.phaseTimer = 4.2;
                state.darkSky = 0.65;
                state.bannerText = 'FINISH THEM!';
                state.bannerSub = `PRESS ${attacker.isP1 ? 'T' : 'I'} FOR DOOMSDAY FINISHER`;
                state.bannerColor = '#FFC93C';
                Sound.thunder();
            } else {
                finishOpponent(attacker, defender, false);
            }
        }
    }

    function finishOpponent(attacker, defender, isFatality) {
        defender.hp = 0;
        defender.state = 'ko';
        defender.vx = attacker.facing * (isFatality ? 520 : 280);
        defender.vy = isFatality ? -520 : -320;
        state.shake = isFatality ? 22 : 12;
        state.hitstop = isFatality ? 0.14 : 0.08;
        Sound.ko();

        if (attacker.isP1) state.p1Wins++;
        else state.p2Wins++;

        if (isFatality) {
            state.phase = 'fatality';
            state.phaseTimer = 2.6;
            state.darkSky = 0.85;
            state.bannerText = 'DOOMSDAY FINISHER';
            state.bannerSub = `${attacker.data.name.toUpperCase()} WINS`;
            state.bannerColor = '#FFC93C';
            spawnParticles(defender.x, defender.centerY, attacker.data.accent, 48, 520);
            spawnParticles(defender.x, defender.centerY, '#FFC93C', 32, 420);
        } else {
            state.phase = 'round_over';
            state.phaseTimer = 2.2;
            state.bannerText = 'K.O.';
            state.bannerSub = `${attacker.data.name.toUpperCase()} TAKES ROUND ${state.round}`;
            state.bannerColor = '#FFFFFF';
        }
    }

    function triggerAttack(f, opp, type) {
        if (['hitstun', 'ko', 'dizzy', 'attack'].includes(f.state)) return;

        if (type === 'ult') {
            const isFinisher = state.phase === 'finish_him' && opp.state === 'dizzy';
            if (!isFinisher && f.meter < 100) return;
            if (!isFinisher) f.meter = 0;
            f.state = 'attack';
            f.attackType = 'ult';
            f.attackDuration = 0.58;
            f.attackElapsed = 0;
            f.attackHasHit = false;
            f.vx = 0;
            state.hitstop = 0.09;
            state.shake = 14;
            state.darkSky = Math.max(state.darkSky, 0.55);
            Sound.superCast();
            spawnFloatingText(f.x, f.y - f.height - 25, f.data.ultName, '#FFC93C');

            if (f.id === 'doom' || f.id === 'ironman') {
                state.beams.push({
                    owner: f, x: f.x + f.facing * 26, y: f.centerY - 8, dir: f.facing,
                    color: f.data.accent, life: 0.45, maxLife: 0.45, width: 44, hitDone: false, isFinisher
                });
            } else if (f.id === 'thor') {
                Sound.thunder();
                for (let i = -1; i <= 1; i++) {
                    state.beams.push({
                        owner: f, vertical: true, x: opp.x + i * 55, y: 0,
                        color: '#60A5FA', life: 0.48, maxLife: 0.48, width: 36, hitDone: false, isFinisher
                    });
                }
            } else if (f.id === 'spiderman') {
                f.x = Math.max(60, Math.min(W - 60, opp.x - f.facing * 52));
                spawnParticles(opp.x, opp.centerY, '#F8FAFC', 28, 360);
                if (isFinisher) finishOpponent(f, opp, true);
                else applyDamage(f, opp, 240, 420, 380, true, 0.5);
            }
            return;
        }

        if (type === 's1') {
            if (f.s1Cd > 0) return;
            f.s1Cd = 1.4;
            f.state = 'attack'; f.attackType = 's1'; f.attackDuration = 0.34; f.attackElapsed = 0; f.attackHasHit = true;
            if (f.id === 'thor') {
                Sound.thunder();
                state.projectiles.push({ owner: f, kind: 'mjolnir', x: f.x + f.facing * 34, y: f.centerY - 6, vx: f.facing * 680, radius: 18, color: '#CBD5E1', dmg: 110, returning: false, life: 1.4 });
            } else if (f.id === 'spiderman') {
                Sound.web();
                state.projectiles.push({ owner: f, kind: 'web', x: f.x + f.facing * 30, y: f.centerY - 8, vx: f.facing * 760, radius: 12, color: '#F8FAFC', dmg: 65, slow: 1.5, life: 1.2 });
            } else {
                Sound.blast();
                state.projectiles.push({ owner: f, kind: 'energy', x: f.x + f.facing * 34, y: f.centerY - 8, vx: f.facing * 720, radius: 14, color: f.data.accent, dmg: 95, life: 1.3 });
            }
            return;
        }

        if (type === 's2') {
            if (f.s2Cd > 0) return;
            f.s2Cd = 2.6;
            f.state = 'attack'; f.attackType = 's2'; f.attackDuration = 0.42; f.attackElapsed = 0; f.attackHasHit = false;
            if (f.id === 'doom') {
                Sound.teleport();
                spawnParticles(f.x, f.centerY, '#38D39F', 18, 220);
                f.x = Math.max(55, Math.min(W - 55, opp.x + opp.facing * -75));
                f.facing = opp.x >= f.x ? 1 : -1;
                spawnParticles(f.x, f.centerY, '#38D39F', 18, 220);
            } else if (f.id === 'ironman') {
                Sound.blast();
                f.vx = f.facing * 760;
                spawnParticles(f.x - f.facing * 20, f.centerY, '#38BDF8', 16, 200);
            } else if (f.id === 'spiderman') {
                Sound.web();
                if (Math.abs(opp.x - f.x) < 480 && opp.state !== 'ko') {
                    opp.x = f.x + f.facing * 72; opp.vx = 0;
                    applyDamage(f, opp, 55, 40, 120, false, 0.42);
                    spawnFloatingText(opp.x, opp.y - opp.height - 20, 'WEB YANK!', '#F8FAFC');
                }
                f.attackHasHit = true;
            } else if (f.id === 'thor') {
                Sound.thunder();
                f.vy = -260; state.shake = 10;
                spawnParticles(f.x, GROUND_Y - 10, '#60A5FA', 26, 320);
            }
            return;
        }

        f.state = 'attack'; f.attackType = type;
        f.attackDuration = type === 'light' ? 0.24 : 0.40;
        f.attackElapsed = 0; f.attackHasHit = false;
    }

    function handlePlayerInput(f, opp, isP1) {
        if (state.phase !== 'fight' && !(state.phase === 'finish_him' && opp.state === 'dizzy')) { f.vx *= 0.85; return; }
        if (['hitstun', 'ko', 'dizzy'].includes(f.state)) return;

        const left = isP1 ? keys['KeyA'] : keys['ArrowLeft'];
        const right = isP1 ? keys['KeyD'] : keys['ArrowRight'];
        const up = isP1 ? justPressed['KeyW'] : justPressed['ArrowUp'];
        const down = isP1 ? keys['KeyS'] : keys['ArrowDown'];

        if (isP1 ? justPressed['KeyT'] : justPressed['KeyI']) return triggerAttack(f, opp, 'ult');
        if (isP1 ? justPressed['KeyR'] : justPressed['KeyU']) return triggerAttack(f, opp, 's2');
        if (isP1 ? justPressed['KeyH'] : justPressed['KeyL']) return triggerAttack(f, opp, 's1');
        if (isP1 ? justPressed['KeyG'] : justPressed['KeyK']) return triggerAttack(f, opp, 'heavy');
        if (isP1 ? justPressed['KeyF'] : justPressed['KeyJ']) return triggerAttack(f, opp, 'light');

        if (f.state === 'attack') return;
        const moveSpeed = f.data.speed * (f.slowTimer > 0 ? 0.55 : 1);
        if (down && f.onGround) { f.state = 'block'; f.vx *= 0.7; return; }
        if (left && !right) { f.vx = -moveSpeed; if (f.onGround) f.state = 'walk'; }
        else if (right && !left) { f.vx = moveSpeed; if (f.onGround) f.state = 'walk'; }
        else { f.vx *= 0.72; if (f.onGround) f.state = 'idle'; }
        if (up && f.onGround) { f.vy = -f.data.jump; f.state = 'jump'; }
    }

    function handleAI(ai, opp, dt) {
        if (state.phase !== 'fight' && !(state.phase === 'finish_him' && opp.state === 'dizzy')) { ai.vx *= 0.85; return; }
        if (['hitstun', 'ko', 'dizzy', 'attack'].includes(ai.state)) return;
        if (state.phase === 'finish_him' && opp.state === 'dizzy') {
            if (Math.abs(opp.x - ai.x) > 140) { ai.vx = (opp.x > ai.x ? 1 : -1) * ai.data.speed; ai.state = 'walk'; }
            else triggerAttack(ai, opp, 'ult');
            return;
        }

        const rates = { easy: { think: 0.42, aggro: 0.35, block: 0.18 }, normal: { think: 0.24, aggro: 0.60, block: 0.35 }, brutal: { think: 0.12, aggro: 0.85, block: 0.58 } }[state.config.difficulty];
        ai.aiThinkTimer -= dt;
        const dist = Math.abs(opp.x - ai.x);
        const dir = opp.x >= ai.x ? 1 : -1;

        if (ai.aiThinkTimer <= 0) {
            ai.aiThinkTimer = rates.think + Math.random() * 0.14;
            if (opp.state === 'attack' && dist < 130 && Math.random() < rates.block) ai.aiDecision = 'block';
            else if (ai.meter >= 100 && dist < 440 && Math.random() < rates.aggro) return triggerAttack(ai, opp, 'ult');
            else if (dist < 105) {
                const r = Math.random();
                if (r < rates.aggro * 0.55) return triggerAttack(ai, opp, 'light');
                if (r < rates.aggro) return triggerAttack(ai, opp, 'heavy');
                if (ai.s2Cd <= 0 && r < 0.92) return triggerAttack(ai, opp, 's2');
                ai.aiDecision = 'retreat';
            } else if (dist < 380) {
                const r = Math.random();
                if (ai.s1Cd <= 0 && r < rates.aggro * 0.45) return triggerAttack(ai, opp, 's1');
                if (ai.s2Cd <= 0 && r < rates.aggro * 0.72) return triggerAttack(ai, opp, 's2');
                ai.aiDecision = 'approach';
            } else {
                if (ai.s1Cd <= 0 && Math.random() < rates.aggro * 0.5) return triggerAttack(ai, opp, 's1');
                ai.aiDecision = 'approach';
            }
        }

        const spd = ai.data.speed * (ai.slowTimer > 0 ? 0.55 : 1);
        if (ai.aiDecision === 'block' && ai.onGround) { ai.state = 'block'; ai.vx *= 0.7; }
        else if (ai.aiDecision === 'approach') { ai.vx = dir * spd; if (ai.onGround) ai.state = 'walk'; }
        else if (ai.aiDecision === 'retreat') { ai.vx = -dir * spd * 0.75; if (ai.onGround) ai.state = 'walk'; }
        else { ai.vx *= 0.8; if (ai.onGround) ai.state = 'idle'; }
    }

    function updateFighter(f, opp, dt) {
        if (f.s1Cd > 0) f.s1Cd = Math.max(0, f.s1Cd - dt);
        if (f.s2Cd > 0) f.s2Cd = Math.max(0, f.s2Cd - dt);
        if (f.slowTimer > 0) f.slowTimer = Math.max(0, f.slowTimer - dt);
        if (f.flashTimer > 0) f.flashTimer = Math.max(0, f.flashTimer - dt);
        if (f.comboTimer > 0 && (f.comboTimer -= dt) <= 0) f.comboCount = 0;

        if (!['attack', 'ko', 'hitstun'].includes(f.state)) f.facing = opp.x >= f.x ? 1 : -1;

        if (f.state === 'hitstun') {
            f.stateTimer -= dt; f.vx *= 0.9;
            if (f.stateTimer <= 0) f.state = f.onGround ? 'idle' : 'jump';
        } else if (f.state === 'dizzy') {
            f.vx *= 0.85;
        } else if (f.state === 'attack') {
            f.attackElapsed += dt;
            if (f.attackType !== 's2' || f.id !== 'ironman') f.vx *= 0.85;
            if (!f.attackHasHit && f.attackElapsed >= f.attackDuration * 0.25 && f.attackElapsed <= f.attackDuration * 0.65) {
                const dist = Math.abs(opp.x - f.x), yDiff = Math.abs(opp.y - f.y), facingOpp = (opp.x - f.x) * f.facing >= -18;
                if (f.attackType === 'light' && dist < 98 && yDiff < 90 && facingOpp) { f.attackHasHit = true; applyDamage(f, opp, f.data.lightDmg, 180, 0, false, 0.22); }
                else if (f.attackType === 'heavy' && dist < 118 && yDiff < 95 && facingOpp) { f.attackHasHit = true; applyDamage(f, opp, f.data.heavyDmg, 340, 220, true, 0.34); }
                else if (f.attackType === 's2' && dist < (f.id === 'thor' ? 165 : 120) && yDiff < 110) { f.attackHasHit = true; applyDamage(f, opp, 115, 360, 260, true, 0.36); }
            }
            if (f.attackElapsed >= f.attackDuration) { f.attackType = null; f.state = f.onGround ? 'idle' : 'jump'; }
        }

        f.vy += GRAVITY * dt; f.x += f.vx * dt; f.y += f.vy * dt;
        if (f.y >= GROUND_Y) { f.y = GROUND_Y; f.vy = 0; if (f.state === 'jump') f.state = 'idle'; if (f.state === 'ko') f.vx *= 0.82; }
        f.x = Math.max(48, Math.min(W - 48, f.x));
    }

    function updateGame(dt) {
        for (const em of state.embers) {
            em.y += em.vy * dt; em.x += em.vx * dt;
            if (em.y < 0) { em.y = GROUND_Y; em.x = Math.random() * W; }
        }
        if (state.shake > 0) state.shake = Math.max(0, state.shake - 38 * dt);
        if (state.phase === 'fight' && state.darkSky > 0) state.darkSky = Math.max(0, state.darkSky - 1.2 * dt);
        if (state.hitstop > 0) { state.hitstop -= dt; return; }

        if (state.phase === 'intro') {
            state.phaseTimer -= dt;
            if (state.phaseTimer <= 0.55) { state.bannerText = 'FIGHT!'; state.bannerSub = ''; }
            if (state.phaseTimer <= 0) { state.phase = 'fight'; state.bannerText = ''; }
        } else if (state.phase === 'fight') {
            state.timer = Math.max(0, state.timer - dt);
            if (state.timer <= 0) {
                const w = state.p1.hp >= state.p2.hp ? state.p1 : state.p2;
                finishOpponent(w, w === state.p1 ? state.p2 : state.p1, false);
            }
        } else if (state.phase === 'finish_him') {
            state.phaseTimer -= dt;
            if (state.phaseTimer <= 0) {
                const l = state.p1.state === 'dizzy' ? state.p1 : state.p2;
                finishOpponent(l === state.p1 ? state.p2 : state.p1, l, false);
            }
        } else if (state.phase === 'round_over' || state.phase === 'fatality') {
            state.phaseTimer -= dt;
            if (state.phaseTimer <= 0) {
                if (state.p1Wins >= 2 || state.p2Wins >= 2) {
                    const wasFatality = state.phase === 'fatality';
                    state.phase = 'match_over';
                    const champ = state.p1Wins >= 2 ? state.p1 : state.p2;
                    if (state.onMatchOver) state.onMatchOver(champ, state.p1Wins, state.p2Wins, wasFatality);
                } else {
                    state.round++;
                    setupRound();
                }
            }
        }

        handlePlayerInput(state.p1, state.p2, true);
        if (state.config.mode === '2p') handlePlayerInput(state.p2, state.p1, false);
        else handleAI(state.p2, state.p1, dt);

        updateFighter(state.p1, state.p2, dt);
        updateFighter(state.p2, state.p1, dt);

        const overlap = 44 - Math.abs(state.p1.x - state.p2.x);
        if (overlap > 0 && Math.abs(state.p1.y - state.p2.y) < 85 && state.p1.state !== 'ko' && state.p2.state !== 'ko') {
            const push = overlap * 0.5;
            if (state.p1.x < state.p2.x) { state.p1.x -= push; state.p2.x += push; }
            else { state.p1.x += push; state.p2.x -= push; }
        }

        for (let i = state.projectiles.length - 1; i >= 0; i--) {
            const p = state.projectiles[i], opp = p.owner.isP1 ? state.p2 : state.p1;
            p.life -= dt; p.x += p.vx * dt;
            if (p.kind === 'mjolnir' && !p.returning && p.life < 0.85) { p.returning = true; p.vx = -p.vx; }
            if (p.returning && Math.abs(p.x - p.owner.x) < 35) { state.projectiles.splice(i, 1); continue; }
            if (Math.abs(p.x - opp.x) < 38 && Math.abs(p.y - opp.centerY) < 62) {
                applyDamage(p.owner, opp, p.dmg, 240, 120, p.kind === 'mjolnir', 0.28);
                if (p.slow) opp.slowTimer = p.slow;
                if (p.kind !== 'mjolnir') { state.projectiles.splice(i, 1); continue; }
            }
            if (p.life <= 0 || p.x < -40 || p.x > W + 40) state.projectiles.splice(i, 1);
        }

        for (let i = state.beams.length - 1; i >= 0; i--) {
            const b = state.beams[i], opp = b.owner.isP1 ? state.p2 : state.p1;
            b.life -= dt;
            if (!b.hitDone) {
                const hit = b.vertical ? Math.abs(opp.x - b.x) < 52 : ((opp.x - b.x) * b.dir > -10 && Math.abs(opp.centerY - b.y) < 85);
                if (hit) {
                    b.hitDone = true;
                    if (b.isFinisher) finishOpponent(b.owner, opp, true);
                    else applyDamage(b.owner, opp, 235, 440, 320, true, 0.48);
                }
            }
            if (b.life <= 0) state.beams.splice(i, 1);
        }

        for (let i = state.particles.length - 1; i >= 0; i--) {
            const pt = state.particles[i];
            pt.life -= dt; pt.vy += 650 * dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt;
            if (pt.life <= 0) state.particles.splice(i, 1);
        }
        for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
            const ft = state.floatingTexts[i];
            ft.life -= dt; ft.y += ft.vy * dt;
            if (ft.life <= 0) state.floatingTexts.splice(i, 1);
        }
    }

    function drawArena() {
        const grad = ctx.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0, '#16181C'); grad.addColorStop(0.65, '#232529'); grad.addColorStop(1, '#1A1C20');
        ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);

        ctx.fillStyle = 'rgba(255, 201, 60, 0.12)';
        ctx.beginPath(); ctx.arc(W * 0.5, 165, 76, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#2B2D31';
        ctx.beginPath(); ctx.arc(W * 0.5 + 14, 158, 66, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = '#1B1D21';
        [[40,220,75],[130,175,55],[220,250,90],[340,210,65],[610,200,70],[705,160,62],[800,235,85],[910,190,75]]
            .forEach(([tx, ty, tw]) => ctx.fillRect(tx, ty, tw, GROUND_Y - ty));

        if (state.darkSky > 0) { ctx.fillStyle = `rgba(10,11,14,${state.darkSky})`; ctx.fillRect(0, 0, W, GROUND_Y); }
        for (const em of state.embers) {
            ctx.fillStyle = 'rgba(255,201,60,0.45)';
            ctx.beginPath(); ctx.arc(em.x, em.y, em.r, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = '#1E2024'; ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
        ctx.fillStyle = '#383A40'; ctx.fillRect(0, GROUND_Y, W, 3);
    }

    function drawFighter(f) {
        ctx.save(); ctx.translate(f.x, f.y);
        ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(0, 2, 34, 9, 0, 0, Math.PI * 2); ctx.fill();
        if (f.state === 'ko') { ctx.translate(0, -14); ctx.rotate(f.facing * -Math.PI * 0.48); }
        else if (f.state === 'dizzy') ctx.rotate(Math.sin(performance.now() * 0.015) * 0.14);
        ctx.scale(f.facing, 1);

        const t = performance.now() * 0.008;
        const bob = f.state === 'walk' ? Math.sin(t * 2) * 5 : Math.sin(t) * 2;
        const reach = f.state === 'attack' ? (f.attackType === 'heavy' ? 42 : 28) : 0;
        const flash = f.flashTimer > 0;

        if (f.data.cape) {
            ctx.fillStyle = flash ? '#FFFFFF' : f.data.cape;
            ctx.beginPath(); ctx.moveTo(-14, -95 + bob); ctx.lineTo(-42 - Math.sin(t) * 6, -12); ctx.lineTo(-4, -22); ctx.closePath(); ctx.fill();
        }
        const stride = f.state === 'walk' ? Math.sin(t * 2) * 14 : 0;
        ctx.fillStyle = flash ? '#FFFFFF' : f.data.secondary;
        ctx.fillRect(-14 - stride * 0.5, -46, 12, 46); ctx.fillRect(4 + stride * 0.5, -46, 12, 46);
        ctx.fillStyle = flash ? '#FFFFFF' : f.data.primary;
        ctx.fillRect(-18, -96 + bob, 36, 52);

        if (!flash && f.id === 'ironman') { ctx.fillStyle = '#38BDF8'; ctx.beginPath(); ctx.arc(4, -76 + bob, 6, 0, Math.PI * 2); ctx.fill(); }
        if (!flash && f.id === 'doom') { ctx.fillStyle = '#FFC93C'; ctx.fillRect(-18, -54 + bob, 36, 6); }

        ctx.fillStyle = flash ? '#FFFFFF' : (f.id === 'doom' ? '#1E5631' : f.data.primary);
        ctx.beginPath(); ctx.roundRect(-14, -124 + bob, 28, 28, 7); ctx.fill();
        ctx.fillStyle = flash ? '#FFFFFF' : f.data.secondary;
        ctx.fillRect(6, -88 + bob, 18 + reach, 11);

        if (f.id === 'thor' && !flash) {
            ctx.fillStyle = '#94A3B8'; ctx.fillRect(22 + reach, -96 + bob, 16, 22);
            ctx.fillStyle = '#60A5FA'; ctx.fillRect(26 + reach, -92 + bob, 8, 14);
        }
        if (f.isBlocking) {
            ctx.strokeStyle = '#FFC93C'; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(16, -66, 36, -Math.PI * 0.45, Math.PI * 0.45); ctx.stroke();
        }
        ctx.restore();
    }

    function drawHUD() {
        const pad = 28, barW = 390, barH = 22;
        ctx.fillStyle = '#232529'; ctx.strokeStyle = '#383A40'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.roundRect(W / 2 - 36, 16, 72, 48, 8); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#FFC93C'; ctx.font = '800 26px ui-monospace, monospace'; ctx.textAlign = 'center';
        ctx.fillText(String(Math.ceil(state.timer)).padStart(2, '0'), W / 2, 49);

        const drawSide = (f, wins, isLeft) => {
            const x = isLeft ? pad : W - pad - barW;
            const hpPct = Math.max(0, f.hp / f.maxHp), mPct = Math.max(0, f.meter / 100);
            ctx.fillStyle = '#FFFFFF'; ctx.font = '800 15px Inter, sans-serif'; ctx.textAlign = isLeft ? 'left' : 'right';
            ctx.fillText(f.data.name.toUpperCase(), isLeft ? x : x + barW, 24);
            for (let r = 0; r < 2; r++) {
                const rx = isLeft ? x + barW - 10 - r * 18 : x + 10 + r * 18;
                ctx.fillStyle = r < wins ? '#FFC93C' : '#383A40';
                ctx.beginPath(); ctx.arc(rx, 19, 5.5, 0, Math.PI * 2); ctx.fill();
            }
            ctx.fillStyle = '#1E2024'; ctx.fillRect(x, 32, barW, barH);
            ctx.strokeStyle = '#383A40'; ctx.strokeRect(x, 32, barW, barH);
            ctx.fillStyle = hpPct > 0.3 ? '#FFC93C' : '#EF4444';
            const fillW = barW * hpPct;
            ctx.fillRect(isLeft ? x + (barW - fillW) : x, 32, fillW, barH);

            const mW = 240, mx = isLeft ? x : x + barW - mW;
            ctx.fillStyle = '#1E2024'; ctx.fillRect(mx, 62, mW, 10);
            ctx.fillStyle = mPct >= 1 ? '#FFC93C' : f.data.accent;
            ctx.fillRect(isLeft ? mx : mx + mW * (1 - mPct), 62, mW * mPct, 10);
            if (f.comboCount >= 2) {
                ctx.fillStyle = '#FFC93C'; ctx.font = '900 22px Inter, sans-serif';
                ctx.fillText(`${f.comboCount} HIT COMBO`, isLeft ? pad : W - pad, 130);
            }
        };
        drawSide(state.p1, state.p1Wins, true);
        drawSide(state.p2, state.p2Wins, false);

        if (state.bannerText) {
            ctx.save(); ctx.textAlign = 'center';
            ctx.fillStyle = 'rgba(24,26,30,0.72)'; ctx.fillRect(0, H / 2 - 58, W, 112);
            ctx.fillStyle = state.bannerColor; ctx.font = '900 50px Inter, sans-serif';
            ctx.fillText(state.bannerText, W / 2, H / 2 + 8);
            if (state.bannerSub) { ctx.fillStyle = '#D9DADC'; ctx.font = '700 15px ui-monospace, monospace'; ctx.fillText(state.bannerSub, W / 2, H / 2 + 36); }
            ctx.restore();
        }
    }

    function render() {
        ctx.save();
        if (state.shake > 0) ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
        drawArena();
        if (state.p1 && state.p2) { drawFighter(state.p1); drawFighter(state.p2); }
        for (const b of state.beams) {
            ctx.save(); ctx.globalAlpha = Math.max(0, b.life / b.maxLife); ctx.fillStyle = b.color;
            if (b.vertical) ctx.fillRect(b.x - b.width / 2, 0, b.width, GROUND_Y);
            else ctx.fillRect(b.x, b.y - b.width / 2, b.dir > 0 ? W - b.x : -b.x, b.width);
            ctx.restore();
        }
        for (const p of state.projectiles) {
            ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2); ctx.fill();
        }
        for (const pt of state.particles) {
            ctx.fillStyle = pt.color; ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife); ctx.fillRect(pt.x, pt.y, pt.size, pt.size);
        }
        ctx.globalAlpha = 1;
        ctx.font = '800 15px ui-monospace, monospace'; ctx.textAlign = 'center';
        for (const ft of state.floatingTexts) {
            ctx.globalAlpha = Math.min(1, ft.life * 1.5); ctx.fillStyle = ft.color; ctx.fillText(ft.text, ft.x, ft.y);
        }
        ctx.globalAlpha = 1;
        ctx.restore();
        if (state.p1 && state.p2) drawHUD();
    }

    function loop(now) {
        if (!state.running) return;
        const dt = Math.min((now - state.lastTime) / 1000, 0.05);
        state.lastTime = now;
        updateGame(dt);
        render();
        for (const k in justPressed) justPressed[k] = false;
        requestAnimationFrame(loop);
    }

    return {
        start(cfg, onMatchOver) {
            state.config = cfg;
            state.onMatchOver = onMatchOver;
            state.round = 1; state.p1Wins = 0; state.p2Wins = 0;
            setupRound();
            if (!state.running) {
                state.running = true;
                state.lastTime = performance.now();
                requestAnimationFrame(loop);
            }
        },
        stop() { state.running = false; }
    };
})();
