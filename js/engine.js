window.Doomsday = window.Doomsday || {};

window.Doomsday.Engine = (() => {
    const ROSTER = window.Doomsday.ROSTER;
    const Sound = window.Doomsday.Sound;

    const canvas = document.getElementById('game-canvas');
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    const GROUND_Y = 468;
    const GRAVITY = 2000;

    // Preload transparent hero PNGs for in-game combat
    const sprites = {};
    Object.values(ROSTER).forEach(hero => {
        const img = new Image();
        img.src = hero.fullImg;
        sprites[hero.id] = img;
    });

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
        bannerColor: '#ED1D24',
        hitstop: 0,
        timeScale: 1,
        shake: 0,
        darkSky: 0,
        bgLightning: 0,
        nextLightning: 3.5,
        cutIn: null,
        cam: { x: W / 2, y: H / 2, zoom: 1 },
        p1: null,
        p2: null,
        projectiles: [],
        beams: [],
        particles: [],
        afterimages: [],
        shockwaves: [],
        slashes: [],
        floatingTexts: [],
        embers: Array.from({ length: 36 }, () => ({
            x: Math.random() * W,
            y: Math.random() * GROUND_Y,
            r: 1 + Math.random() * 2.5,
            vy: -18 - Math.random() * 35,
            vx: (Math.random() - 0.5) * 24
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
            this.height = 178;
            this.facing = facing;
            this.hp = data.maxHp;
            this.displayHp = data.maxHp;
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
            this.trailTimer = 0;
            this.aiThinkTimer = 0;
            this.aiDecision = 'idle';
        }
        get onGround() { return this.y >= GROUND_Y - 0.5; }
        get isBlocking() { return this.state === 'block'; }
        get centerY() { return this.y - this.height * 0.52; }
        gainMeter(n) { this.meter = Math.min(100, this.meter + n); }
    }

    function spawnParticles(x, y, color, count = 14, speed = 280) {
        for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const spd = 70 + Math.random() * speed;
            state.particles.push({
                x, y,
                vx: Math.cos(angle) * spd,
                vy: Math.sin(angle) * spd - 70,
                size: 2.5 + Math.random() * 4.5,
                color,
                life: 0.25 + Math.random() * 0.35,
                maxLife: 0.6
            });
        }
    }

    function spawnShockwave(x, y, color, maxRadius = 150) {
        state.shockwaves.push({
            x, y, color,
            radius: 16,
            maxRadius,
            life: 0.34,
            maxLife: 0.34
        });
    }

    function spawnSlash(x, y, facing, color, heavy = false) {
        state.slashes.push({
            x, y, facing, color,
            radius: heavy ? 78 : 54,
            thickness: heavy ? 12 : 7,
            life: 0.16,
            maxLife: 0.16
        });
    }

    function spawnAfterimage(f, color = null) {
        state.afterimages.push({
            id: f.id,
            x: f.x,
            y: f.y,
            facing: f.facing,
            color: color || f.data.accent,
            alpha: 0.55,
            life: 0.22,
            maxLife: 0.22
        });
    }

    function spawnFloatingText(x, y, text, color = '#FFFFFF') {
        state.floatingTexts.push({ x, y, text, color, life: 0.95, vy: -60 });
    }

    function setupRound() {
        state.p1 = new Fighter(state.config.p1Char, 250, 1, true);
        state.p2 = new Fighter(state.config.p2Char, W - 250, -1, false);
        state.timer = 99;
        state.projectiles = [];
        state.beams = [];
        state.particles = [];
        state.afterimages = [];
        state.shockwaves = [];
        state.slashes = [];
        state.floatingTexts = [];
        state.darkSky = 0;
        state.timeScale = 1;
        state.cutIn = null;
        state.cam = { x: W / 2, y: H / 2, zoom: 1.02 };
        state.phase = 'intro';
        state.phaseTimer = 1.65;
        state.bannerText = `ROUND ${state.round}`;
        state.bannerSub = 'PREPARE FOR BATTLE';
        state.bannerColor = '#FFFFFF';
    }

    function applyDamage(attacker, defender, rawDmg, knockX, knockY, isHeavy = false, stunTime = 0.26) {
        if (defender.state === 'ko') return;
        if (state.phase === 'finish_him' && defender.state === 'dizzy') {
            finishOpponent(attacker, defender, false);
            return;
        }

        let dmg = rawDmg;
        if (defender.isBlocking && defender.state !== 'dizzy') {
            dmg = Math.round(rawDmg * 0.2);
            defender.vx = attacker.facing * (knockX * 0.45);
            defender.gainMeter(6);
            attacker.gainMeter(4);
            Sound.block();
            spawnParticles(defender.x - defender.facing * 24, defender.centerY, '#FFFFFF', 10, 190);
            spawnFloatingText(defender.x, defender.y - defender.height - 10, 'GUARD', '#D1D5DB');
        } else {
            defender.state = 'hitstun';
            defender.stateTimer = stunTime;
            defender.attackType = null;
            defender.vx = attacker.facing * knockX;
            if (knockY) defender.vy = -knockY;
            defender.flashTimer = 0.16;
            defender.gainMeter(10);
            attacker.gainMeter(isHeavy ? 15 : 9);
            attacker.comboCount++;
            attacker.comboTimer = 1.4;

            if (isHeavy) {
                Sound.hitHeavy();
                state.hitstop = 0.07;
                state.shake = 12;
                spawnShockwave(defender.x, defender.centerY, attacker.data.accent, 95);
            } else {
                Sound.hitLight();
                state.hitstop = 0.032;
                state.shake = 5;
            }
            spawnParticles(defender.x, defender.centerY, attacker.data.accent, isHeavy ? 22 : 12, isHeavy ? 380 : 240);
            spawnParticles(defender.x, defender.centerY, '#FFFFFF', isHeavy ? 8 : 4, 220);
            spawnFloatingText(defender.x, defender.y - defender.height - 14, `-${dmg}`, isHeavy ? '#ED1D24' : '#FFFFFF');
        }

        defender.hp = Math.max(0, defender.hp - dmg);
        if (defender.hp <= 0) {
            const attackerWins = attacker.isP1 ? state.p1Wins : state.p2Wins;
            if (attackerWins === 1 && state.phase === 'fight') {
                defender.hp = 1;
                defender.state = 'dizzy';
                defender.stateTimer = 4.4;
                defender.vx = 0;
                state.phase = 'finish_him';
                state.phaseTimer = 4.4;
                state.darkSky = 0.72;
                state.bannerText = 'FINISH THEM!';
                state.bannerSub = `PRESS ${attacker.isP1 ? 'T' : 'I'} FOR DOOMSDAY FINISHER`;
                state.bannerColor = '#ED1D24';
                Sound.thunder();
            } else {
                finishOpponent(attacker, defender, false);
            }
        }
    }

    function finishOpponent(attacker, defender, isFatality) {
        defender.hp = 0;
        defender.state = 'ko';
        defender.vx = attacker.facing * (isFatality ? 560 : 320);
        defender.vy = isFatality ? -540 : -340;
        state.shake = isFatality ? 26 : 15;
        state.hitstop = isFatality ? 0.16 : 0.09;
        state.timeScale = 0.3;
        Sound.ko();
        spawnShockwave(defender.x, GROUND_Y, '#ED1D24', 240);

        if (attacker.isP1) state.p1Wins++;
        else state.p2Wins++;

        if (isFatality) {
            state.phase = 'fatality';
            state.phaseTimer = 2.8;
            state.darkSky = 0.88;
            state.bannerText = 'DOOMSDAY FINISHER';
            state.bannerSub = `${attacker.data.name.toUpperCase()} WINS`;
            state.bannerColor = '#ED1D24';
            spawnParticles(defender.x, defender.centerY, attacker.data.accent, 55, 560);
            spawnParticles(defender.x, defender.centerY, '#ED1D24', 36, 460);
        } else {
            state.phase = 'round_over';
            state.phaseTimer = 2.4;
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
            f.attackDuration = 0.62;
            f.attackElapsed = 0;
            f.attackHasHit = false;
            f.vx = 0;
            state.shake = 16;
            state.darkSky = Math.max(state.darkSky, 0.68);
            state.cutIn = { fighter: f, timer: 0.72, maxTimer: 0.72 };
            Sound.superCast();

            if (f.id === 'doom' || f.id === 'ironman') {
                state.beams.push({
                    owner: f, x: f.x + f.facing * 32, y: f.centerY - 12, dir: f.facing,
                    color: f.data.accent, life: 0.52, maxLife: 0.52, width: 56, hitDone: false, isFinisher
                });
            } else if (f.id === 'thor') {
                Sound.thunder();
                for (let i = -1; i <= 1; i++) {
                    state.beams.push({
                        owner: f, vertical: true, x: opp.x + i * 62, y: 0,
                        color: '#60A5FA', life: 0.55, maxLife: 0.55, width: 44, hitDone: false, isFinisher
                    });
                }
                spawnShockwave(opp.x, GROUND_Y, '#60A5FA', 220);
            } else if (f.id === 'spiderman') {
                for (let s = 0; s < 4; s++) spawnAfterimage(f, '#E63946');
                f.x = Math.max(70, Math.min(W - 70, opp.x - f.facing * 60));
                spawnParticles(opp.x, opp.centerY, '#F8FAFC', 36, 400);
                spawnShockwave(opp.x, opp.centerY, '#E63946', 160);
                if (isFinisher) finishOpponent(f, opp, true);
                else applyDamage(f, opp, 250, 460, 400, true, 0.52);
            }
            return;
        }

        if (type === 's1') {
            if (f.s1Cd > 0) return;
            f.s1Cd = 1.35;
            f.state = 'attack'; f.attackType = 's1'; f.attackDuration = 0.34; f.attackElapsed = 0; f.attackHasHit = true;
            if (f.id === 'thor') {
                Sound.thunder();
                state.projectiles.push({ owner: f, kind: 'mjolnir', x: f.x + f.facing * 40, y: f.centerY - 10, vx: f.facing * 720, radius: 22, color: '#CBD5E1', dmg: 112, returning: false, life: 1.4 });
            } else if (f.id === 'spiderman') {
                Sound.web();
                state.projectiles.push({ owner: f, kind: 'web', x: f.x + f.facing * 36, y: f.centerY - 10, vx: f.facing * 800, radius: 14, color: '#F8FAFC', dmg: 68, slow: 1.5, life: 1.2 });
            } else {
                Sound.blast();
                state.projectiles.push({ owner: f, kind: 'energy', x: f.x + f.facing * 40, y: f.centerY - 10, vx: f.facing * 760, radius: 16, color: f.data.accent, dmg: 98, life: 1.3 });
            }
            return;
        }

        if (type === 's2') {
            if (f.s2Cd > 0) return;
            f.s2Cd = 2.5;
            f.state = 'attack'; f.attackType = 's2'; f.attackDuration = 0.42; f.attackElapsed = 0; f.attackHasHit = false;
            if (f.id === 'doom') {
                Sound.teleport();
                spawnAfterimage(f, '#38D39F');
                spawnParticles(f.x, f.centerY, '#38D39F', 22, 240);
                f.x = Math.max(60, Math.min(W - 60, opp.x + opp.facing * -82));
                f.facing = opp.x >= f.x ? 1 : -1;
                spawnParticles(f.x, f.centerY, '#38D39F', 22, 240);
            } else if (f.id === 'ironman') {
                Sound.blast();
                f.vx = f.facing * 820;
                f.trailTimer = 0.34;
                spawnParticles(f.x - f.facing * 24, f.centerY, '#38BDF8', 20, 220);
            } else if (f.id === 'spiderman') {
                Sound.web();
                if (Math.abs(opp.x - f.x) < 520 && opp.state !== 'ko') {
                    spawnAfterimage(opp, '#F8FAFC');
                    opp.x = f.x + f.facing * 80; opp.vx = 0;
                    applyDamage(f, opp, 58, 40, 140, false, 0.42);
                    spawnFloatingText(opp.x, opp.y - opp.height - 20, 'WEB YANK!', '#F8FAFC');
                    state.beams.push({
                        owner: f, x: f.x + f.facing * 24, y: f.centerY - 8, dir: f.facing,
                        color: '#F8FAFC', life: 0.16, maxLife: 0.16, width: 6, hitDone: true
                    });
                }
                f.attackHasHit = true;
            } else if (f.id === 'thor') {
                Sound.thunder();
                f.vy = -290; state.shake = 12;
                spawnShockwave(f.x, GROUND_Y, '#60A5FA', 190);
                spawnParticles(f.x, GROUND_Y - 10, '#60A5FA', 30, 360);
            }
            return;
        }

        f.state = 'attack';
        f.attackType = type;
        f.attackDuration = type === 'light' ? 0.24 : 0.40;
        f.attackElapsed = 0;
        f.attackHasHit = false;
        spawnSlash(f.x + f.facing * 42, f.centerY - 12, f.facing, f.data.accent, type === 'heavy');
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
            if (Math.abs(opp.x - ai.x) > 150) { ai.vx = (opp.x > ai.x ? 1 : -1) * ai.data.speed; ai.state = 'walk'; }
            else triggerAttack(ai, opp, 'ult');
            return;
        }

        const rates = { easy: { think: 0.42, aggro: 0.35, block: 0.18 }, normal: { think: 0.24, aggro: 0.60, block: 0.35 }, brutal: { think: 0.12, aggro: 0.85, block: 0.58 } }[state.config.difficulty];
        ai.aiThinkTimer -= dt;
        const dist = Math.abs(opp.x - ai.x);
        const dir = opp.x >= ai.x ? 1 : -1;

        if (ai.aiThinkTimer <= 0) {
            ai.aiThinkTimer = rates.think + Math.random() * 0.14;
            if (opp.state === 'attack' && dist < 140 && Math.random() < rates.block) ai.aiDecision = 'block';
            else if (ai.meter >= 100 && dist < 460 && Math.random() < rates.aggro) return triggerAttack(ai, opp, 'ult');
            else if (dist < 115) {
                const r = Math.random();
                if (r < rates.aggro * 0.55) return triggerAttack(ai, opp, 'light');
                if (r < rates.aggro) return triggerAttack(ai, opp, 'heavy');
                if (ai.s2Cd <= 0 && r < 0.92) return triggerAttack(ai, opp, 's2');
                ai.aiDecision = 'retreat';
            } else if (dist < 400) {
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

        // Smooth delayed damage drain bar
        if (f.displayHp > f.hp) {
            f.displayHp = Math.max(f.hp, f.displayHp - 380 * dt);
        }

        // Dash afterimages
        if (f.trailTimer > 0) {
            f.trailTimer -= dt;
            if (Math.random() < 0.6) spawnAfterimage(f);
        }

        if (!['attack', 'ko', 'hitstun'].includes(f.state)) f.facing = opp.x >= f.x ? 1 : -1;

        if (f.state === 'hitstun') {
            f.stateTimer -= dt; f.vx *= 0.9;
            if (f.stateTimer <= 0) f.state = f.onGround ? 'idle' : 'jump';
        } else if (f.state === 'dizzy') {
            f.vx *= 0.85;
        } else if (f.state === 'attack') {
            f.attackElapsed += dt;
            if (f.attackType !== 's2' || f.id !== 'ironman') f.vx *= 0.85;
            if (!f.attackHasHit && f.attackElapsed >= f.attackDuration * 0.22 && f.attackElapsed <= f.attackDuration * 0.65) {
                const dist = Math.abs(opp.x - f.x), yDiff = Math.abs(opp.y - f.y), facingOpp = (opp.x - f.x) * f.facing >= -20;
                if (f.attackType === 'light' && dist < 110 && yDiff < 100 && facingOpp) { f.attackHasHit = true; applyDamage(f, opp, f.data.lightDmg, 190, 0, false, 0.22); }
                else if (f.attackType === 'heavy' && dist < 132 && yDiff < 105 && facingOpp) { f.attackHasHit = true; applyDamage(f, opp, f.data.heavyDmg, 360, 230, true, 0.34); }
                else if (f.attackType === 's2' && dist < (f.id === 'thor' ? 185 : 135) && yDiff < 120) { f.attackHasHit = true; applyDamage(f, opp, 118, 380, 270, true, 0.36); }
            }
            if (f.attackElapsed >= f.attackDuration) { f.attackType = null; f.state = f.onGround ? 'idle' : 'jump'; }
        }

        const wasAir = !f.onGround;
        f.vy += GRAVITY * dt; f.x += f.vx * dt; f.y += f.vy * dt;
        if (f.y >= GROUND_Y) {
            f.y = GROUND_Y; f.vy = 0;
            if (wasAir && f.state !== 'ko') spawnShockwave(f.x, GROUND_Y, 'rgba(255,255,255,0.35)', 52);
            if (f.state === 'jump') f.state = 'idle';
            if (f.state === 'ko') f.vx *= 0.82;
        }
        f.x = Math.max(58, Math.min(W - 58, f.x));
    }

    function updateCamera(dt) {
        if (!state.p1 || !state.p2) return;
        const midX = (state.p1.x + state.p2.x) * 0.5;
        const dist = Math.abs(state.p1.x - state.p2.x);

        let targetZoom = 1.0 + Math.max(0, (520 - dist) / 520) * 0.16;
        let targetY = H * 0.52;

        if (state.phase === 'round_over' || state.phase === 'fatality') {
            targetZoom = 1.28;
            targetY = H * 0.56;
        }

        state.cam.zoom += (targetZoom - state.cam.zoom) * Math.min(1, dt * 6);
        const clampedX = Math.max(W / (2 * state.cam.zoom), Math.min(W - W / (2 * state.cam.zoom), midX));
        state.cam.x += (clampedX - state.cam.x) * Math.min(1, dt * 7);
        state.cam.y += (targetY - state.cam.y) * Math.min(1, dt * 6);
    }

    function updateGame(rawDt) {
        // Ultimate Cut-In Freeze
        if (state.cutIn) {
            state.cutIn.timer -= rawDt;
            if (state.cutIn.timer <= 0) state.cutIn = null;
            return;
        }

        // Smoothly recover from KO slow-motion
        if (state.timeScale < 1) {
            state.timeScale = Math.min(1, state.timeScale + rawDt * 0.85);
        }
        const dt = rawDt * state.timeScale;

        // Ambient storm lightning
        state.nextLightning -= rawDt;
        if (state.nextLightning <= 0) {
            state.bgLightning = 0.45;
            state.nextLightning = 4 + Math.random() * 6;
        }
        if (state.bgLightning > 0) state.bgLightning = Math.max(0, state.bgLightning - rawDt * 1.8);

        for (const em of state.embers) {
            em.y += em.vy * rawDt; em.x += em.vx * rawDt;
            if (em.y < 0) { em.y = GROUND_Y; em.x = Math.random() * W; }
        }
        if (state.shake > 0) state.shake = Math.max(0, state.shake - 42 * rawDt);
        if (state.phase === 'fight' && state.darkSky > 0) state.darkSky = Math.max(0, state.darkSky - 1.2 * rawDt);
        if (state.hitstop > 0) { state.hitstop -= rawDt; return; }

        if (state.phase === 'intro') {
            state.phaseTimer -= rawDt;
            if (state.phaseTimer <= 0.55) { state.bannerText = 'FIGHT!'; state.bannerSub = ''; state.bannerColor = '#ED1D24'; }
            if (state.phaseTimer <= 0) { state.phase = 'fight'; state.bannerText = ''; }
        } else if (state.phase === 'fight') {
            state.timer = Math.max(0, state.timer - dt);
            if (state.timer <= 0) {
                const w = state.p1.hp >= state.p2.hp ? state.p1 : state.p2;
                finishOpponent(w, w === state.p1 ? state.p2 : state.p1, false);
            }
        } else if (state.phase === 'finish_him') {
            state.phaseTimer -= rawDt;
            if (state.phaseTimer <= 0) {
                const l = state.p1.state === 'dizzy' ? state.p1 : state.p2;
                finishOpponent(l === state.p1 ? state.p2 : state.p1, l, false);
            }
        } else if (state.phase === 'round_over' || state.phase === 'fatality') {
            state.phaseTimer -= rawDt;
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
        updateCamera(rawDt);

        const overlap = 56 - Math.abs(state.p1.x - state.p2.x);
        if (overlap > 0 && Math.abs(state.p1.y - state.p2.y) < 110 && state.p1.state !== 'ko' && state.p2.state !== 'ko') {
            const push = overlap * 0.5;
            if (state.p1.x < state.p2.x) { state.p1.x -= push; state.p2.x += push; }
            else { state.p1.x += push; state.p2.x -= push; }
        }

        for (let i = state.projectiles.length - 1; i >= 0; i--) {
            const p = state.projectiles[i], opp = p.owner.isP1 ? state.p2 : state.p1;
            p.life -= dt; p.x += p.vx * dt;
            if (p.kind === 'mjolnir' && !p.returning && p.life < 0.85) { p.returning = true; p.vx = -p.vx; }
            if (p.returning && Math.abs(p.x - p.owner.x) < 42) { state.projectiles.splice(i, 1); continue; }
            if (Math.abs(p.x - opp.x) < 46 && Math.abs(p.y - opp.centerY) < 76) {
                applyDamage(p.owner, opp, p.dmg, 250, 120, p.kind === 'mjolnir', 0.28);
                if (p.slow) opp.slowTimer = p.slow;
                if (p.kind !== 'mjolnir') { state.projectiles.splice(i, 1); continue; }
            }
            if (p.life <= 0 || p.x < -50 || p.x > W + 50) state.projectiles.splice(i, 1);
        }

        for (let i = state.beams.length - 1; i >= 0; i--) {
            const b = state.beams[i], opp = b.owner.isP1 ? state.p2 : state.p1;
            b.life -= dt;
            if (!b.hitDone) {
                const hit = b.vertical ? Math.abs(opp.x - b.x) < 64 : ((opp.x - b.x) * b.dir > -15 && Math.abs(opp.centerY - b.y) < 95);
                if (hit) {
                    b.hitDone = true;
                    if (b.isFinisher) finishOpponent(b.owner, opp, true);
                    else applyDamage(b.owner, opp, 240, 460, 340, true, 0.48);
                }
            }
            if (b.life <= 0) state.beams.splice(i, 1);
        }

        for (let i = state.particles.length - 1; i >= 0; i--) {
            const pt = state.particles[i];
            pt.life -= dt; pt.vy += 680 * dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt;
            if (pt.life <= 0) state.particles.splice(i, 1);
        }
        for (let i = state.afterimages.length - 1; i >= 0; i--) {
            const ai = state.afterimages[i];
            ai.life -= rawDt;
            if (ai.life <= 0) state.afterimages.splice(i, 1);
        }
        for (let i = state.shockwaves.length - 1; i >= 0; i--) {
            const sw = state.shockwaves[i];
            sw.life -= rawDt;
            sw.radius += (sw.maxRadius - sw.radius) * Math.min(1, rawDt * 12);
            if (sw.life <= 0) state.shockwaves.splice(i, 1);
        }
        for (let i = state.slashes.length - 1; i >= 0; i--) {
            const sl = state.slashes[i];
            sl.life -= rawDt;
            if (sl.life <= 0) state.slashes.splice(i, 1);
        }
        for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
            const ft = state.floatingTexts[i];
            ft.life -= rawDt; ft.y += ft.vy * rawDt;
            if (ft.life <= 0) state.floatingTexts.splice(i, 1);
        }
    }

    // ==========================================
    // CINEMATIC PARALLAX ARENA RENDERER
    // ==========================================
    function drawArena() {
        const camShift = (state.cam.x - W / 2);

        // Sky
        const grad = ctx.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0, '#070709');
        grad.addColorStop(0.55, '#18141A');
        grad.addColorStop(1, '#0F0D12');
        ctx.fillStyle = grad;
        ctx.fillRect(-100, -100, W + 200, H + 200);

        // Random background storm lightning flash
        if (state.bgLightning > 0) {
            ctx.fillStyle = `rgba(237, 29, 36, ${state.bgLightning * 0.25})`;
            ctx.fillRect(-100, -100, W + 200, H + 200);
        }

        // Parallax Layer 1: Red Doomsday Eclipse
        const moonX = W * 0.5 - camShift * 0.12;
        ctx.save();
        const halo = ctx.createRadialGradient(moonX, 155, 40, moonX, 155, 190);
        halo.addColorStop(0, 'rgba(237, 29, 36, 0.32)');
        halo.addColorStop(1, 'rgba(237, 29, 36, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath(); ctx.arc(moonX, 155, 190, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = '#ED1D24';
        ctx.beginPath(); ctx.arc(moonX, 155, 62, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0B0B0D';
        ctx.beginPath(); ctx.arc(moonX + 10, 150, 56, 0, Math.PI * 2); ctx.fill();
        ctx.restore();

        // Parallax Layer 2: Ruined Cityscape & Fortress
        ctx.save();
        ctx.translate(-camShift * 0.28, 0);
        ctx.fillStyle = '#111116';
        const towers = [
            [-40, 210, 90], [70, 165, 65], [160, 240, 95], [290, 195, 70],
            [640, 185, 75], [735, 145, 68], [830, 225, 90], [940, 175, 85]
        ];
        for (const [tx, ty, tw] of towers) {
            ctx.fillRect(tx, ty, tw, GROUND_Y - ty);
            // Subtle glowing windows
            ctx.fillStyle = 'rgba(237, 29, 36, 0.25)';
            ctx.fillRect(tx + 12, ty + 20, 6, 12);
            ctx.fillRect(tx + tw - 20, ty + 46, 6, 12);
            ctx.fillStyle = '#111116';
        }
        ctx.restore();

        if (state.darkSky > 0) {
            ctx.fillStyle = `rgba(5, 5, 8, ${state.darkSky})`;
            ctx.fillRect(-100, -100, W + 200, GROUND_Y + 100);
        }

        // Embers
        for (const em of state.embers) {
            ctx.fillStyle = 'rgba(237, 29, 36, 0.55)';
            ctx.beginPath(); ctx.arc(em.x, em.y, em.r, 0, Math.PI * 2); ctx.fill();
        }

        // 3D Perspective Arena Floor
        const floorGrad = ctx.createLinearGradient(0, GROUND_Y, 0, H);
        floorGrad.addColorStop(0, '#1B1B22');
        floorGrad.addColorStop(1, '#09090C');
        ctx.fillStyle = floorGrad;
        ctx.fillRect(-120, GROUND_Y, W + 240, H - GROUND_Y + 100);

        // Glowing horizon rim
        ctx.fillStyle = '#ED1D24';
        ctx.fillRect(-120, GROUND_Y, W + 240, 2.5);

        // Perspective grid lines
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 1;
        for (let gx = -128; gx <= W + 128; gx += 72) {
            ctx.beginPath();
            ctx.moveTo(gx, GROUND_Y);
            ctx.lineTo((gx - W / 2) * 1.6 + W / 2, H + 40);
            ctx.stroke();
        }
    }

    function drawFighterSprite(id, x, y, facing, scaleX, scaleY, rot, alpha = 1, glowColor = null) {
        const img = sprites[id];
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.scale(facing * scaleX, scaleY);
        ctx.globalAlpha = alpha;

        if (img && img.complete && img.naturalWidth > 0) {
            const targetH = 182;
            const targetW = (img.naturalWidth / img.naturalHeight) * targetH;
            if (glowColor) {
                ctx.shadowColor = glowColor;
                ctx.shadowBlur = 22;
            }
            ctx.drawImage(img, -targetW / 2, -targetH, targetW, targetH);
        } else {
            // Sleek fallback if PNG hasn't loaded yet
            const c = ROSTER[id];
            ctx.fillStyle = c.primary;
            ctx.fillRect(-22, -135, 44, 135);
            ctx.fillStyle = c.accent;
            ctx.beginPath(); ctx.arc(0, -105, 10, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
    }

    function drawFighter(f) {
        const t = performance.now() * 0.008;

        // Ground shadow
        ctx.save();
        const shadowScale = Math.max(0.45, 1 - (GROUND_Y - f.y) / 360);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.beginPath();
        ctx.ellipse(f.x, GROUND_Y + 4, 46 * shadowScale, 11 * shadowScale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Dynamic 2.5D pose math
        let scaleX = 1, scaleY = 1, rot = 0, offsetX = 0;
        if (f.state === 'idle') {
            scaleY = 1 + Math.sin(t) * 0.024;
            scaleX = 1 - Math.sin(t) * 0.014;
        } else if (f.state === 'walk') {
            rot = f.facing * 0.09;
            scaleY = 1 + Math.abs(Math.sin(t * 2)) * 0.04;
        } else if (f.state === 'attack') {
            const lunge = f.attackType === 'heavy' ? 24 : 14;
            offsetX = f.facing * lunge;
            rot = f.facing * (f.attackType === 'heavy' ? 0.2 : 0.12);
            scaleX = 1.08;
            scaleY = 0.96;
        } else if (f.state === 'hitstun') {
            rot = f.facing * -0.22;
            scaleX = 0.94;
        } else if (f.state === 'dizzy') {
            rot = Math.sin(t * 1.8) * 0.16;
        } else if (f.state === 'ko') {
            rot = f.facing * -Math.PI * 0.48;
        }

        const glow = f.flashTimer > 0 ? '#FFFFFF' : (f.state === 'attack' || f.meter >= 100 ? f.data.accent : null);
        drawFighterSprite(f.id, f.x + offsetX, f.y, f.facing, scaleX, scaleY, rot, 1, glow);

        // Energy Block Shield
        if (f.isBlocking) {
            ctx.save();
            ctx.strokeStyle = '#FFFFFF';
            ctx.shadowColor = '#ED1D24';
            ctx.shadowBlur = 14;
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.arc(f.x + f.facing * 26, f.centerY, 54, -Math.PI * 0.42, Math.PI * 0.42);
            ctx.stroke();
            ctx.restore();
        }
    }

    function drawHUD() {
        const pad = 26, barW = 365, barH = 22;

        // Center Marvel Timer
        ctx.save();
        ctx.fillStyle = '#0B0B0D';
        ctx.strokeStyle = '#ED1D24';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(W / 2 - 42, 14);
        ctx.lineTo(W / 2 + 42, 14);
        ctx.lineTo(W / 2 + 34, 62);
        ctx.lineTo(W / 2 - 34, 62);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = '900 28px Anton, Impact, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(String(Math.ceil(state.timer)).padStart(2, '0'), W / 2, 48);
        ctx.restore();

        const drawSide = (f, wins, isLeft) => {
            const x = isLeft ? pad + 56 : W - pad - 56 - barW;
            const hpPct = Math.max(0, f.hp / f.maxHp);
            const dispPct = Math.max(0, f.displayHp / f.maxHp);
            const mPct = Math.max(0, f.meter / 100);

            // Portrait Box
            const px = isLeft ? pad : W - pad - 48;
            ctx.save();
            ctx.fillStyle = '#141418';
            ctx.strokeStyle = isLeft ? '#ED1D24' : '#FFFFFF';
            ctx.lineWidth = 2;
            ctx.fillRect(px, 16, 48, 56);
            ctx.strokeRect(px, 16, 48, 56);
            const img = sprites[f.id];
            if (img && img.complete && img.naturalWidth > 0) {
                ctx.beginPath(); ctx.rect(px + 2, 18, 44, 52); ctx.clip();
                ctx.drawImage(img, px - 6, 16, 60, 110);
            }
            ctx.restore();

            // Fighter Name & Round Pips
            ctx.fillStyle = '#FFFFFF';
            ctx.font = '700 17px Anton, Impact, sans-serif';
            ctx.textAlign = isLeft ? 'left' : 'right';
            ctx.fillText(f.data.name.toUpperCase(), isLeft ? x : x + barW, 25);

            for (let r = 0; r < 2; r++) {
                const rx = isLeft ? x + barW - 10 - r * 18 : x + 10 + r * 18;
                ctx.fillStyle = r < wins ? '#ED1D24' : '#2C2C35';
                ctx.beginPath(); ctx.arc(rx, 19, 5.5, 0, Math.PI * 2); ctx.fill();
            }

            // Health Bar Background
            ctx.fillStyle = '#141418';
            ctx.fillRect(x, 32, barW, barH);

            // Delayed Damage Drain Bar
            ctx.fillStyle = '#FFFFFF';
            const dispW = barW * dispPct;
            ctx.fillRect(isLeft ? x + (barW - dispW) : x, 32, dispW, barH);

            // Active Health Fill
            ctx.fillStyle = hpPct > 0.28 ? '#ED1D24' : '#FF5500';
            const fillW = barW * hpPct;
            ctx.fillRect(isLeft ? x + (barW - fillW) : x, 32, fillW, barH);

            ctx.strokeStyle = '#383A40';
            ctx.lineWidth = 2;
            ctx.strokeRect(x, 32, barW, barH);

            // Super Meter
            const mW = 240, mx = isLeft ? x : x + barW - mW;
            ctx.fillStyle = '#141418';
            ctx.fillRect(mx, 62, mW, 10);
            ctx.fillStyle = mPct >= 1 ? '#FFFFFF' : f.data.accent;
            ctx.fillRect(isLeft ? mx : mx + mW * (1 - mPct), 62, mW * mPct, 10);
            ctx.strokeStyle = '#2C2C35';
            ctx.strokeRect(mx, 62, mW, 10);

            if (mPct >= 1) {
                ctx.fillStyle = '#ED1D24';
                ctx.font = '700 11px Oswald, sans-serif';
                ctx.textAlign = isLeft ? 'left' : 'right';
                ctx.fillText(`ULTIMATE READY (${isLeft ? 'T' : 'I'})`, isLeft ? mx : mx + mW, 86);
            }

            if (f.comboCount >= 2) {
                ctx.fillStyle = '#ED1D24';
                ctx.font = '900 28px Anton, Impact, sans-serif';
                ctx.textAlign = isLeft ? 'left' : 'right';
                ctx.fillText(`${f.comboCount} HIT COMBO!`, isLeft ? pad : W - pad, 134);
            }
        };

        drawSide(state.p1, state.p1Wins, true);
        drawSide(state.p2, state.p2Wins, false);

        // Ultimate Cut-In Banner
        if (state.cutIn) {
            const f = state.cutIn.fighter;
            ctx.save();
            ctx.fillStyle = 'rgba(11, 11, 13, 0.88)';
            ctx.fillRect(0, H / 2 - 86, W, 172);
            ctx.fillStyle = '#ED1D24';
            ctx.fillRect(0, H / 2 - 86, W, 5);
            ctx.fillRect(0, H / 2 + 81, W, 5);

            const img = sprites[f.id];
            if (img && img.complete && img.naturalWidth > 0) {
                ctx.save();
                ctx.beginPath(); ctx.rect(0, H / 2 - 81, W, 162); ctx.clip();
                ctx.drawImage(img, f.isP1 ? 70 : W - 290, H / 2 - 110, 220, 380);
                ctx.restore();
            }

            ctx.textAlign = 'center';
            ctx.fillStyle = '#FFFFFF';
            ctx.font = '900 54px Anton, Impact, sans-serif';
            ctx.fillText(f.data.ultName, W / 2, H / 2 + 12);
            ctx.fillStyle = '#ED1D24';
            ctx.font = '700 16px Oswald, sans-serif';
            ctx.fillText(f.data.name.toUpperCase(), W / 2, H / 2 + 44);
            ctx.restore();
            return;
        }

        // Center Announcement Banner
        if (state.bannerText) {
            ctx.save();
            ctx.textAlign = 'center';
            ctx.fillStyle = 'rgba(11, 11, 13, 0.78)';
            ctx.fillRect(0, H / 2 - 60, W, 118);
            ctx.fillStyle = state.bannerColor;
            ctx.font = '900 56px Anton, Impact, sans-serif';
            ctx.fillText(state.bannerText, W / 2, H / 2 + 12);
            if (state.bannerSub) {
                ctx.fillStyle = '#D1D5DB';
                ctx.font = '700 15px Oswald, sans-serif';
                ctx.fillText(state.bannerSub, W / 2, H / 2 + 42);
            }
            ctx.restore();
        }
    }

    function render() {
        ctx.save();
        // Apply 2.5D Camera Transform
        ctx.translate(W / 2, H / 2);
        ctx.scale(state.cam.zoom, state.cam.zoom);
        ctx.translate(-state.cam.x, -state.cam.y);

        if (state.shake > 0) {
            ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
        }

        drawArena();

        // Ground Shockwaves
        for (const sw of state.shockwaves) {
            ctx.save();
            ctx.strokeStyle = sw.color;
            ctx.globalAlpha = Math.max(0, sw.life / sw.maxLife);
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.ellipse(sw.x, sw.y, sw.radius, sw.radius * 0.28, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }

        // Afterimage Trails
        for (const ai of state.afterimages) {
            const a = (ai.life / ai.maxLife) * ai.alpha;
            drawFighterSprite(ai.id, ai.x, ai.y, ai.facing, 1, 1, 0, a, ai.color);
        }

        if (state.p1 && state.p2) {
            drawFighter(state.p1);
            drawFighter(state.p2);
        }

        // Directional Melee Slash Arcs
        for (const sl of state.slashes) {
            ctx.save();
            ctx.translate(sl.x, sl.y);
            ctx.scale(sl.facing, 1);
            ctx.strokeStyle = sl.color;
            ctx.shadowColor = sl.color;
            ctx.shadowBlur = 16;
            ctx.globalAlpha = Math.max(0, sl.life / sl.maxLife);
            ctx.lineWidth = sl.thickness;
            ctx.beginPath();
            ctx.arc(0, 0, sl.radius, -Math.PI * 0.42, Math.PI * 0.38);
            ctx.stroke();
            ctx.restore();
        }

        // Beams & Lightning
        for (const b of state.beams) {
            ctx.save();
            ctx.globalAlpha = Math.max(0, b.life / b.maxLife);
            ctx.shadowColor = b.color;
            ctx.shadowBlur = 24;
            ctx.fillStyle = b.color;
            if (b.vertical) {
                ctx.fillRect(b.x - b.width / 2, 0, b.width, GROUND_Y);
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(b.x - b.width / 5, 0, b.width * 0.4, GROUND_Y);
            } else {
                const len = b.dir > 0 ? W - b.x + 100 : -b.x - 100;
                ctx.fillRect(b.x, b.y - b.width / 2, len, b.width);
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(b.x, b.y - b.width / 5, len, b.width * 0.4);
            }
            ctx.restore();
        }

        // Projectiles
        for (const p of state.projectiles) {
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.shadowColor = p.color;
            ctx.shadowBlur = 18;
            if (p.kind === 'mjolnir') {
                ctx.rotate(performance.now() * 0.03);
                ctx.fillStyle = '#CBD5E1'; ctx.fillRect(-16, -10, 32, 20);
                ctx.fillStyle = '#60A5FA'; ctx.fillRect(-9, -6, 18, 12);
            } else {
                ctx.fillStyle = p.color;
                ctx.beginPath(); ctx.arc(0, 0, p.radius, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = '#FFFFFF';
                ctx.beginPath(); ctx.arc(0, 0, p.radius * 0.48, 0, Math.PI * 2); ctx.fill();
            }
            ctx.restore();
        }

        // Hit Sparks & Particles
        for (const pt of state.particles) {
            ctx.fillStyle = pt.color;
            ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
            ctx.fillRect(pt.x, pt.y, pt.size, pt.size);
        }
        ctx.globalAlpha = 1;

        // Floating Damage Numbers
        ctx.font = '800 18px Anton, Impact, sans-serif';
        ctx.textAlign = 'center';
        for (const ft of state.floatingTexts) {
            ctx.globalAlpha = Math.min(1, ft.life * 1.5);
            ctx.fillStyle = ft.color;
            ctx.fillText(ft.text, ft.x, ft.y);
        }
        ctx.globalAlpha = 1;
        ctx.restore();

        // HUD stays locked to screen space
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
