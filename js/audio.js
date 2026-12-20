window.Doomsday = window.Doomsday || {};

window.Doomsday.Sound = (() => {
    let ctx = null;
    let enabled = true;
    let bgm = null;

    function ensureCtx() {
        if (!enabled) return null;
        if (!ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) ctx = new AudioCtx();
        }
        if (ctx && ctx.state === 'suspended') ctx.resume();
        return ctx;
    }

    function playTone(freqStart, freqEnd, duration, type = 'sawtooth', gainVal = 0.12) {
        const c = ensureCtx();
        if (!c) return;
        const now = c.currentTime;
        const osc = c.createOscillator();
        const gain = c.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freqStart, now);
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
        gain.gain.setValueAtTime(gainVal, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
        osc.connect(gain);
        gain.connect(c.destination);
        osc.start(now);
        osc.stop(now + duration);
    }

    function playNoise(duration, gainVal = 0.15) {
        const c = ensureCtx();
        if (!c) return;
        const bufferSize = Math.floor(c.sampleRate * duration);
        const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
        const src = c.createBufferSource();
        src.buffer = buffer;
        const gain = c.createGain();
        gain.gain.setValueAtTime(gainVal, c.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + duration);
        src.connect(gain);
        gain.connect(c.destination);
        src.start();
    }

    return {
        toggle() {
            enabled = !enabled;
            if (bgm) {
                if (enabled) bgm.play().catch(() => {});
                else bgm.pause();
            }
            return enabled;
        },
        playMusic(src) {
            if (!enabled) return;
            try {
                if (bgm) bgm.pause();
                bgm = new Audio(src);
                bgm.loop = true;
                bgm.volume = 0.35;
                bgm.play().catch(() => {});
            } catch {}
        },
        stopMusic() {
            if (bgm) { bgm.pause(); bgm.currentTime = 0; }
        },
        select() { playTone(440, 660, 0.08, 'triangle', 0.1); },
        hitLight() { playTone(220, 75, 0.08, 'triangle', 0.14); playNoise(0.05, 0.09); },
        hitHeavy() { playTone(160, 42, 0.16, 'sawtooth', 0.2); playNoise(0.11, 0.16); },
        block() { playTone(520, 260, 0.07, 'square', 0.09); },
        blast() { playTone(760, 190, 0.18, 'sawtooth', 0.12); },
        web() { playTone(980, 320, 0.11, 'sine', 0.1); },
        thunder() { playNoise(0.32, 0.22); playTone(120, 35, 0.34, 'sawtooth', 0.18); },
        teleport() { playTone(320, 920, 0.14, 'sine', 0.11); },
        superCast() { playTone(180, 880, 0.35, 'sawtooth', 0.18); playNoise(0.22, 0.14); },
        ko() { playTone(140, 36, 0.65, 'sawtooth', 0.24); playNoise(0.35, 0.2); }
    };
})();
