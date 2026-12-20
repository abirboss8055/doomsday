(() => {
    const ROSTER = window.Doomsday.ROSTER;
    const Sound = window.Doomsday.Sound;
    const Engine = window.Doomsday.Engine;

    const config = {
        mode: '1p',
        difficulty: 'normal',
        activeSlot: 'p1',
        p1Char: 'doom',
        p2Char: 'ironman'
    };

    const els = {
        selectScreen: document.getElementById('select-screen'),
        arenaScreen: document.getElementById('arena-screen'),
        posterGrid: document.getElementById('poster-grid'),
        slotP1Btn: document.getElementById('slot-p1-btn'),
        slotP2Btn: document.getElementById('slot-p2-btn'),
        p1SkillBox: document.getElementById('p1-skill-box'),
        p2SkillBox: document.getElementById('p2-skill-box'),
        aiDiffWrap: document.getElementById('ai-diff-wrap'),
        btnSound: document.getElementById('btn-sound'),
        btnBackMenu: document.getElementById('btn-back-menu'),
        btnStartMatch: document.getElementById('btn-start-match'),
        matchOverlay: document.getElementById('match-overlay'),
        overlayBadge: document.getElementById('overlay-badge'),
        overlayWinner: document.getElementById('overlay-winner'),
        overlaySub: document.getElementById('overlay-sub'),
        btnRematch: document.getElementById('btn-rematch'),
        btnChangeFighters: document.getElementById('btn-change-fighters')
    };

    function renderSkillBox(container, label, charId) {
        const c = ROSTER[charId];
        container.innerHTML = `
            <div class="flex items-center justify-between mb-2">
                <span class="font-extrabold uppercase tracking-wider text-white">${label}: ${c.name}</span>
                <span class="font-mono text-[#FFC93C]">HP ${c.maxHp} &middot; SPD ${c.speed}</span>
            </div>
            <div class="grid grid-cols-3 gap-2 text-[11px] font-mono text-[#94969C]">
                <div class="bg-[#1E2024] border border-[#383A40] rounded-lg p-2"><span class="text-[#FFC93C] block">S1</span>${c.s1Name}</div>
                <div class="bg-[#1E2024] border border-[#383A40] rounded-lg p-2"><span class="text-[#FFC93C] block">S2</span>${c.s2Name}</div>
                <div class="bg-[#1E2024] border border-[#383A40] rounded-lg p-2"><span class="text-[#FFC93C] block">ULT</span>${c.ultName}</div>
            </div>
        `;
    }

    function renderPosters() {
        els.posterGrid.innerHTML = Object.values(ROSTER).map(c => {
            const isP1 = config.p1Char === c.id;
            const isP2 = config.p2Char === c.id;
            let badge = '';
            if (isP1 && isP2) badge = `<span class="slot-pill bg-[#FFC93C] text-[#2B2D31]">P1 &amp; P2</span>`;
            else if (isP1) badge = `<span class="slot-pill bg-[#FFC93C] text-[#2B2D31]">PLAYER 1</span>`;
            else if (isP2) badge = `<span class="slot-pill bg-[#D9DADC] text-[#2B2D31]">${config.mode === '1p' ? 'AI' : 'PLAYER 2'}</span>`;

            return `
                <div class="poster-stage">
                    <div
                        class="hero-poster ${isP1 ? 'is-p1' : ''} ${isP2 ? 'is-p2' : ''}"
                        data-char="${c.id}"
                        style="--hero-bg:${c.posterBg}; --hero-primary:${c.primary}; --hero-accent:${c.accent};"
                    >
                        ${badge}
                        <div class="poster-top">
                            <div class="poster-giant-text" style="background-image:url('${c.faceImg}');">${c.shortName}</div>
                        </div>

                        <div class="poster-bottom">
                            <div class="poster-title-block">
                                <div class="poster-name">${c.shortName}</div>
                                <div class="poster-sub">${c.subtitle}</div>
                            </div>
                            <div class="text-[10px] font-mono font-bold text-[#2B2D31]/70 uppercase">
                                ${c.ultName}
                            </div>
                        </div>

                        <div class="poster-cutout-wrap">
                            <img
                                src="${c.fullImg}"
                                alt="${c.name}"
                                class="poster-cutout-img"
                                onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"
                            />
                            <div class="poster-fallback-emblem" style="display:none;">
                                <div class="poster-fallback-glow"></div>
                                <span class="text-[10px] font-mono font-bold text-white/80 tracking-widest">${c.shortName}</span>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        // Bind 3D hover tilt
        document.querySelectorAll('.hero-poster').forEach(card => {
            card.addEventListener('mousemove', (e) => {
                const rect = card.getBoundingClientRect();
                const x = (e.clientX - rect.left) / rect.width - 0.5;
                const y = (e.clientY - rect.top) / rect.height - 0.5;
                card.style.transform = `rotateY(${x * 16}deg) rotateX(${-y * 14}deg) scale(1.02)`;
            });
            card.addEventListener('mouseleave', () => {
                card.style.transform = 'rotateY(0deg) rotateX(0deg) scale(1)';
            });
            card.addEventListener('click', () => {
                Sound.select();
                if (config.activeSlot === 'p1') config.p1Char = card.dataset.char;
                else config.p2Char = card.dataset.char;
                updateSelectionUI();
            });
        });

        updateSlotButtons();
        renderSkillBox(els.p1SkillBox, 'Player 1', config.p1Char);
        renderSkillBox(els.p2SkillBox, config.mode === '1p' ? 'Opponent (AI)' : 'Player 2', config.p2Char);
    }

    function updateSlotButtons() {
        els.slotP1Btn.textContent = `P1: ${ROSTER[config.p1Char].shortName}`;
        els.slotP2Btn.textContent = `${config.mode === '1p' ? 'AI' : 'P2'}: ${ROSTER[config.p2Char].shortName}`;

        els.slotP1Btn.className = config.activeSlot === 'p1'
            ? 'px-3 py-1.5 rounded-lg bg-[#FFC93C] text-[#2B2D31] text-xs font-extrabold transition-colors'
            : 'px-3 py-1.5 rounded-lg bg-[#1E2024] border border-[#383A40] text-[#D9DADC] text-xs font-bold transition-colors';

        els.slotP2Btn.className = config.activeSlot === 'p2'
            ? 'px-3 py-1.5 rounded-lg bg-[#FFC93C] text-[#2B2D31] text-xs font-extrabold transition-colors'
            : 'px-3 py-1.5 rounded-lg bg-[#1E2024] border border-[#383A40] text-[#D9DADC] text-xs font-bold transition-colors';
    }

    function updateSelectionUI() {
        renderPosters();
    }

    els.slotP1Btn.addEventListener('click', () => { config.activeSlot = 'p1'; updateSlotButtons(); });
    els.slotP2Btn.addEventListener('click', () => { config.activeSlot = 'p2'; updateSlotButtons(); });

    document.addEventListener('click', (e) => {
        const modeBtn = e.target.closest('.mode-btn');
        if (modeBtn) {
            config.mode = modeBtn.dataset.mode;
            document.querySelectorAll('.mode-btn').forEach(b => {
                b.className = b.dataset.mode === config.mode
                    ? 'mode-btn px-4 py-2 rounded-lg bg-[#FFC93C] text-[#2B2D31] text-xs font-bold transition-colors'
                    : 'mode-btn px-4 py-2 rounded-lg bg-[#1E2024] hover:bg-[#383A40] border border-[#383A40] text-[#D9DADC] text-xs font-semibold transition-colors';
            });
            els.aiDiffWrap.classList.toggle('hidden', config.mode === '2p');
            renderPosters();
        }

        const diffBtn = e.target.closest('.diff-btn');
        if (diffBtn) {
            config.difficulty = diffBtn.dataset.diff;
            document.querySelectorAll('.diff-btn').forEach(b => {
                b.className = b.dataset.diff === config.difficulty
                    ? 'diff-btn px-3 py-1.5 rounded-lg bg-[#FFC93C] text-[#2B2D31] text-xs font-bold transition-colors'
                    : 'diff-btn px-3 py-1.5 rounded-lg bg-[#1E2024] hover:bg-[#383A40] border border-[#383A40] text-[#D9DADC] text-xs font-medium transition-colors';
            });
        }
    });

    function startFight() {
        els.matchOverlay.classList.add('hidden');
        els.selectScreen.classList.add('hidden');
        els.arenaScreen.classList.remove('hidden');
        els.btnBackMenu.classList.remove('hidden');
        Sound.playMusic('assets/audio/fight-theme.mp3');

        Engine.start(config, (champ, p1Wins, p2Wins, wasFatality) => {
            els.overlayBadge.textContent = wasFatality ? 'DOOMSDAY FINISHER' : 'MATCH COMPLETE';
            els.overlayWinner.textContent = `${champ.data.name.toUpperCase()} WINS`;
            els.overlaySub.textContent = `Final Score: ${p1Wins} - ${p2Wins}`;
            els.matchOverlay.classList.remove('hidden');
        });
    }

    function returnToMenu() {
        Engine.stop();
        Sound.stopMusic();
        els.arenaScreen.classList.add('hidden');
        els.matchOverlay.classList.add('hidden');
        els.btnBackMenu.classList.add('hidden');
        els.selectScreen.classList.remove('hidden');
    }

    els.btnStartMatch.addEventListener('click', startFight);
    els.btnRematch.addEventListener('click', startFight);
    els.btnBackMenu.addEventListener('click', returnToMenu);
    els.btnChangeFighters.addEventListener('click', returnToMenu);
    els.btnSound.addEventListener('click', () => {
        els.btnSound.textContent = `Sound: ${Sound.toggle() ? 'ON' : 'OFF'}`;
    });

    renderPosters();
})();
