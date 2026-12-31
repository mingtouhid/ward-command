/**
 * PsychOasis Rotary Scrollwheel — Synthesized Ceramic Sound Engine
 *
 * Zero-dependency Web Audio API synthesizer generating crisp ceramic detent
 * clicks (~14ms bandpass noise transient + 1500Hz -> 420Hz sine chirp) and
 * weighted ceramic end-stop thuds (170Hz -> 52Hz over 48ms + muted LP click).
 * Lazily initializes and resumes AudioContext on user gesture for mobile autoplay compliance.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module && typeof module.exports === "object") {
    module.exports = api;
  }
  if (root) {
    root.ROTARY_AUDIO_CONFIG = api.ROTARY_AUDIO_CONFIG;
    root.RotaryAudio = api;
    root.createRotaryAudio = api.createRotaryAudio;
  }
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const ROTARY_AUDIO_CONFIG = {
    // Master toggle & default gain (~0.16 tasteful low ceramic tick level)
    soundEnabled: true,
    volume: 0.16,
    // Ceramic detent click timing & synthesis (~14ms total)
    clickDurationSec: 0.014,
    noiseCenterHz: 2400,
    noiseQ: 2.0,
    sineStartHz: 1500,
    sineEndHz: 420,
    // Subtle organic variation (+/- 2%) and velocity-linked brightness
    pitchJitterPct: 0.02,
    velocityBrightBoost: 0.18,
    // Weighted end-stop thud synthesis (170Hz -> 52Hz over 48ms)
    endStopGainMultiplier: 1.15,
    thudStartHz: 170,
    thudEndHz: 52,
    thudDurationSec: 0.048,
    thudClickCutoffHz: 950,
    // Mechanical micro-switch press/release synthesis (center wheel button)
    switchGainMultiplier: 1.0,
    switchDownDurationSec: 0.012,
    switchDownNoiseHz: 1800,
    switchDownNoiseQ: 2.5,
    switchDownSineStartHz: 320,
    switchDownSineEndHz: 140,
    switchUpDurationSec: 0.009,
    switchUpNoiseHz: 2600,
    switchUpNoiseQ: 3.0,
    switchUpSineStartHz: 520,
    switchUpSineEndHz: 290,
    // Single crisp dome-switch click for instant (<pressLatchMs) taps (zero down+up overlap)
    switchQuickDurationSec: 0.011,
    switchQuickNoiseHz: 2150,
    switchQuickNoiseQ: 2.4,
    switchQuickSineStartHz: 420,
    switchQuickSineEndHz: 185,
    // Respect app-wide Wheel scroll click toggle in Appearance settings when present
    respectAppWheelSoundPref: true
  };

  function getAudioCtor() {
    if (typeof window === "undefined") return null;
    return window.AudioContext || window.webkitAudioContext || null;
  }

  function isAudioAllowed(cfg) {
    if (!cfg || !cfg.soundEnabled || !(Number(cfg.volume) > 0)) return false;
    if (cfg.respectAppWheelSoundPref) {
      try {
        if (typeof Feedback === "object" && Feedback && typeof Feedback.wheelSoundEnabled === "function") {
          if (!Feedback.wheelSoundEnabled()) return false;
        }
      } catch (e) {}
    }
    return true;
  }

  /**
   * Creates a rotary ceramic sound engine instance.
   * @param {Object} [options]
   * @param {Object} [options.config] Shared or custom ROTARY_AUDIO_CONFIG
   * @param {() => AudioContext|null} [options.getContext] Optional AudioContext provider
   * @param {() => number} [options.rand] Deterministic PRNG hook in [0,1) for tests
   */
  function createRotaryAudio(options) {
    const opts = options || {};
    const config = opts.config || ROTARY_AUDIO_CONFIG;
    const randFn = typeof opts.rand === "function" ? opts.rand : Math.random;
    const extGetCtx = typeof opts.getContext === "function" ? opts.getContext : null;

    let audioCtx = null;
    let noiseBuf = null;
    let noiseBufCtx = null;
    let pendingResumeFn = null;
    let pendingResumeQueuedAt = 0;
    let pendingResumeHooked = false;
    let destroyed = false;

    function resolveCtx() {
      if (destroyed) return null;
      if (extGetCtx) {
        try {
          const ext = extGetCtx();
          if (ext) audioCtx = ext;
        } catch (e) {}
      }
      if (audioCtx && audioCtx.state !== "closed") return audioCtx;
      try {
        if (typeof Feedback === "object" && Feedback && typeof Feedback.ctx === "function") {
          const shared = Feedback.ctx();
          if (shared && shared.state !== "closed") {
            audioCtx = shared;
            return audioCtx;
          }
        }
      } catch (e) {}
      const C = getAudioCtor();
      if (!C) return null;
      try {
        audioCtx = new C();
      } catch (e) {
        return null;
      }
      return audioCtx;
    }

    function ensureNoiseBuffer(a) {
      if (!a || typeof a.createBuffer !== "function") return null;
      if (noiseBuf && noiseBufCtx === a) return noiseBuf;
      try {
        const sr = a.sampleRate || 44100;
        const dur = Math.max(0.016, Number(config.clickDurationSec) || 0.014);
        const len = Math.max(16, Math.round(sr * (dur + 0.004)));
        const buf = a.createBuffer(1, len, sr);
        const ch = buf.getChannelData(0);
        const tau = sr * 0.0024;
        for (let i = 0; i < len; i++) {
          const env = Math.exp(-i / tau);
          const sample = i < 2 ? 0.92 : (randFn() * 2 - 1);
          ch[i] = sample * env;
        }
        noiseBuf = buf;
        noiseBufCtx = a;
        return buf;
      } catch (e) {
        return null;
      }
    }

    function unlock() {
      if (destroyed) return null;
      const a = resolveCtx();
      if (!a) return null;
      try {
        if (a.state === "suspended" && typeof a.resume === "function") {
          const r = a.resume();
          if (r && typeof r.catch === "function") r.catch(() => {});
        }
        ensureNoiseBuffer(a);
      } catch (e) {}
      return a;
    }

    function runWhenRunning(fn) {
      if (destroyed || !isAudioAllowed(config)) return false;
      const a = resolveCtx();
      if (!a) return false;
      if (a.state === "running" || typeof a.state !== "string") {
        pendingResumeFn = null;
        try { fn(a); return true; } catch (e) { return false; }
      }
      if (a.state === "suspended" && typeof a.resume === "function") {
        pendingResumeFn = fn;
        pendingResumeQueuedAt = Date.now();
        if (!pendingResumeHooked) {
          pendingResumeHooked = true;
          try {
            const p = a.resume();
            if (p && typeof p.then === "function") {
              p.then(() => {
                pendingResumeHooked = false;
                const queued = pendingResumeFn;
                const age = Date.now() - pendingResumeQueuedAt;
                pendingResumeFn = null;
                if (queued && age <= 120 && !destroyed && isAudioAllowed(config) && a.state === "running") {
                  try { queued(a); } catch (e) {}
                }
              }, () => {
                pendingResumeHooked = false;
                pendingResumeFn = null;
              });
            } else {
              pendingResumeHooked = false;
            }
          } catch (e) {
            pendingResumeHooked = false;
            pendingResumeFn = null;
          }
        }
      }
      return false;
    }

    /**
     * Play one crisp ceramic detent click (~14ms bandpass transient + 1500->420Hz sine).
     * Fired 1:1 on each integer activeIndex transition.
     * @param {Object} [params]
     * @param {number} [params.velocity=0] Instantaneous scroll velocity magnitude
     */
    function playClick(params) {
      const p = params || {};
      return runWhenRunning((a) => {
        const t = Number(a.currentTime) || 0;
        const baseVol = Math.max(0.01, Math.min(1, Number(config.volume) || 0.16));
        const velNorm = Math.max(0, Math.min(1, Math.abs(Number(p.velocity) || 0) / 1.5));
        const jitterPct = Math.max(0, Number(config.pitchJitterPct) || 0.02);
        const pitchVar = 1 + (randFn() * 2 - 1) * jitterPct;
        const brightBoost = 1 + velNorm * (Number(config.velocityBrightBoost) || 0.18);
        const dur = Math.max(0.006, Number(config.clickDurationSec) || 0.014);

        const buf = ensureNoiseBuffer(a);
        if (buf && typeof a.createBufferSource === "function" && typeof a.createBiquadFilter === "function") {
          const src = a.createBufferSource();
          src.buffer = buf;
          const bp = a.createBiquadFilter();
          bp.type = "bandpass";
          bp.frequency.setValueAtTime((Number(config.noiseCenterHz) || 2400) * pitchVar * brightBoost, t);
          bp.Q.setValueAtTime(Number(config.noiseQ) || 2.0, t);
          const ng = a.createGain();
          const nGain = baseVol * (0.72 + velNorm * 0.28);
          ng.gain.setValueAtTime(0.0001, t);
          ng.gain.exponentialRampToValueAtTime(nGain, t + 0.0007);
          ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
          src.connect(bp).connect(ng).connect(a.destination);
          src.start(t);
          src.stop(t + dur + 0.003);
        }

        if (typeof a.createOscillator === "function" && typeof a.createGain === "function") {
          const osc = a.createOscillator();
          const og = a.createGain();
          const f0 = Math.max(120, (Number(config.sineStartHz) || 1500) * pitchVar * brightBoost);
          const f1 = Math.max(80, (Number(config.sineEndHz) || 420) * pitchVar);
          osc.type = "sine";
          osc.frequency.setValueAtTime(f0, t);
          osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
          const oGain = baseVol * 0.62;
          og.gain.setValueAtTime(0.0001, t);
          og.gain.exponentialRampToValueAtTime(oGain, t + 0.0007);
          og.gain.exponentialRampToValueAtTime(0.0001, t + dur);
          osc.connect(og).connect(a.destination);
          osc.start(t);
          osc.stop(t + dur + 0.003);
        }
      });
    }

    /**
     * Play weighted ceramic end-stop thud (170Hz -> 52Hz over 48ms + muted LP click).
     * Fired when colliding with activeIndex === 0 or activeIndex === N - 1.
     * @param {Object} [params]
     * @param {number} [params.velocity=0.5] Collision velocity magnitude
     */
    function playEndStop(params) {
      const p = params || {};
      return runWhenRunning((a) => {
        const t = Number(a.currentTime) || 0;
        const baseVol = Math.max(0.01, Math.min(1, Number(config.volume) || 0.16));
        const mult = Number(config.endStopGainMultiplier) || 1.15;
        const vel = Math.abs(Number(p.velocity) || 0);
        const weight = 0.78 + Math.min(0.42, vel * 0.3);
        const dur = Math.max(0.024, Number(config.thudDurationSec) || 0.048);

        if (typeof a.createOscillator === "function" && typeof a.createGain === "function") {
          const osc = a.createOscillator();
          const og = a.createGain();
          const f0 = Number(config.thudStartHz) || 170;
          const f1 = Math.max(30, Number(config.thudEndHz) || 52);
          osc.type = "sine";
          osc.frequency.setValueAtTime(f0, t);
          osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
          const thudGain = Math.min(0.5, baseVol * mult * weight);
          og.gain.setValueAtTime(0.0001, t);
          og.gain.exponentialRampToValueAtTime(thudGain, t + 0.0014);
          og.gain.exponentialRampToValueAtTime(0.0001, t + dur);
          osc.connect(og).connect(a.destination);
          osc.start(t);
          osc.stop(t + dur + 0.004);
        }

        const buf = ensureNoiseBuffer(a);
        if (buf && typeof a.createBufferSource === "function" && typeof a.createBiquadFilter === "function") {
          const src = a.createBufferSource();
          src.buffer = buf;
          const lp = a.createBiquadFilter();
          lp.type = "lowpass";
          lp.frequency.setValueAtTime(Number(config.thudClickCutoffHz) || 950, t);
          lp.Q.setValueAtTime(1.1, t);
          const ng = a.createGain();
          const cGain = Math.min(0.4, baseVol * 0.78 * weight);
          ng.gain.setValueAtTime(0.0001, t);
          ng.gain.exponentialRampToValueAtTime(cGain, t + 0.0008);
          ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.016);
          src.connect(lp).connect(ng).connect(a.destination);
          src.start(t);
          src.stop(t + 0.018);
        }
      });
    }

    function emitSwitchTransient(a, tStart, spec) {
      const baseVol = Math.max(0.01, Math.min(1, Number(config.volume) || 0.16));
      const gainMult = Math.max(0.1, Number(config.switchGainMultiplier) || 1.0);
      const dur = Math.max(0.005, spec.dur);

      const buf = ensureNoiseBuffer(a);
      if (buf && typeof a.createBufferSource === "function" && typeof a.createBiquadFilter === "function") {
        const src = a.createBufferSource();
        src.buffer = buf;
        const bp = a.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(spec.noiseHz, tStart);
        bp.Q.setValueAtTime(spec.noiseQ, tStart);
        const ng = a.createGain();
        const nGain = Math.min(0.45, baseVol * gainMult * spec.noiseGain);
        ng.gain.setValueAtTime(0.0001, tStart);
        ng.gain.exponentialRampToValueAtTime(nGain, tStart + 0.0006);
        ng.gain.exponentialRampToValueAtTime(0.0001, tStart + dur);
        src.connect(bp).connect(ng).connect(a.destination);
        src.start(tStart);
        src.stop(tStart + dur + 0.003);
      }

      if (typeof a.createOscillator === "function" && typeof a.createGain === "function") {
        const osc = a.createOscillator();
        const og = a.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(spec.f0, tStart);
        osc.frequency.exponentialRampToValueAtTime(spec.f1, tStart + dur);
        const oGain = Math.min(0.45, baseVol * gainMult * spec.sineGain);
        og.gain.setValueAtTime(0.0001, tStart);
        og.gain.exponentialRampToValueAtTime(oGain, tStart + 0.0006);
        og.gain.exponentialRampToValueAtTime(0.0001, tStart + dur);
        osc.connect(og).connect(a.destination);
        osc.start(tStart);
        osc.stop(tStart + dur + 0.003);
      }
    }

    function downSpec() {
      return {
        dur: Number(config.switchDownDurationSec) || 0.012,
        noiseHz: Number(config.switchDownNoiseHz) || 1800,
        noiseQ: Number(config.switchDownNoiseQ) || 2.5,
        f0: Number(config.switchDownSineStartHz) || 320,
        f1: Math.max(40, Number(config.switchDownSineEndHz) || 140),
        noiseGain: 0.92,
        sineGain: 0.88
      };
    }

    function upSpec() {
      return {
        dur: Number(config.switchUpDurationSec) || 0.009,
        noiseHz: Number(config.switchUpNoiseHz) || 2600,
        noiseQ: Number(config.switchUpNoiseQ) || 3.0,
        f0: Number(config.switchUpSineStartHz) || 520,
        f1: Math.max(60, Number(config.switchUpSineEndHz) || 290),
        noiseGain: 0.78,
        sineGain: 0.56
      };
    }

    function quickSpec() {
      return {
        dur: Number(config.switchQuickDurationSec) || 0.011,
        noiseHz: Number(config.switchQuickNoiseHz) || 2150,
        noiseQ: Number(config.switchQuickNoiseQ) || 2.4,
        f0: Number(config.switchQuickSineStartHz) || 420,
        f1: Math.max(60, Number(config.switchQuickSineEndHz) || 185),
        noiseGain: 0.90,
        sineGain: 0.72
      };
    }

    /**
     * Play tactile dome-switch depression "tock" (12ms, ~1800Hz noise + 320->140Hz drop).
     */
    function playSwitchDown(params) {
      const p = params || {};
      return runWhenRunning((a) => {
        const delay = Math.max(0, Number(p.delaySec) || 0);
        const t = (Number(a.currentTime) || 0) + delay;
        emitSwitchTransient(a, t, downSpec());
      });
    }

    /**
     * Play crisp spring-return micro-switch "tik" (9ms, ~2600Hz noise + 520->290Hz chirp).
     */
    function playSwitchUp(params) {
      const p = params || {};
      return runWhenRunning((a) => {
        const delay = Math.max(0, Number(p.delaySec) || 0);
        const t = (Number(a.currentTime) || 0) + delay;
        emitSwitchTransient(a, t, upSpec());
      });
    }

    /**
     * Play one single crisp dome-switch click on instant tap (zero overlapping down+up).
     */
    function playQuickSwitch() {
      return runWhenRunning((a) => {
        const t0 = Number(a.currentTime) || 0;
        emitSwitchTransient(a, t0, quickSpec());
      });
    }

    function destroy() {
      destroyed = true;
      pendingResumeFn = null;
      pendingResumeHooked = false;
      noiseBuf = null;
      noiseBufCtx = null;
    }

    return {
      config,
      unlock,
      playClick,
      playEndStop,
      playSwitchDown,
      playSwitchUp,
      playQuickSwitch,
      destroy
    };
  }

  return {
    ROTARY_AUDIO_CONFIG,
    createRotaryAudio
  };
}));
