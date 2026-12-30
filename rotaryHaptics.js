/**
 * PsychOasis Rotary Scrollwheel — Velocity-Aware Haptic Feedback Engine
 *
 * Modular controller wrapping Web Vibration API with strict feature detection
 * (silent no-op on browsers without navigator.vibrate such as iOS Safari),
 * spatially locked ceramic scallop ticks, EMA velocity scaling, actuator
 * cooldown protection, section boundary detents, velocity-scaled end-stops with
 * anti-chatter hysteresis locking, and synchronized visuo-haptic impact hooks.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module && typeof module.exports === "object") {
    module.exports = api;
  }
  if (root) {
    root.HAPTIC_CONFIG = api.HAPTIC_CONFIG;
    root.RotaryHaptics = api;
    root.createRotaryHaptics = api.createRotaryHaptics;
  }
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const HAPTIC_CONFIG = {
    // Visual scallop repeat pitch in CSS px (synced from .ws-rotary-cell when mounted; 1 scallop = 1 card)
    scallopPitchPx: 22,
    // Contact micro-tick on pointerdown
    engageMs: 6,
    // Index-locked transition pulse widths (ms)
    slowTickMs: 8,            // active velocity < fastVelocityThreshold
    fastTickMs: 10,           // active velocity >= fastVelocityThreshold
    coastMinTickMs: 7,        // inertial coast step-down (10ms -> 7ms) at low speed
    // Hard actuator cooldown floor (ms) between rapid pulses so fast flicks stay textured
    cooldownFloorMs: 30,
    // Instantaneous velocity EMA thresholds (px/ms)
    fastVelocityThreshold: 0.35,
    coastStopVelocity: 0.05,
    velocityEmaAlpha: 0.35,
    // End-stop collision arrival velocity tiers (px/ms) & Vibration API patterns
    endStopSlowMaxVel: 0.4,
    endStopMedMaxVel: 1.2,
    endStopPatterns: {
      slow: 18,
      medium: [26, 14, 8],
      fast: [36, 16, 10]
    },
    // Center mouse-wheel physical switch press timings (ms)
    buttonPress: {
      pressDownMs: 14,
      pressUpMs: 10,
      quickClick: [14, 18, 9],
      pressCancelMs: 5
    },
    // Respect app-wide Haptic feedback toggle in Appearance settings when present
    respectAppHapticPref: true
  };

  function hasVibrateSupport() {
    return typeof navigator !== "undefined" && navigator !== null && typeof navigator.vibrate === "function";
  }

  function isAppHapticEnabled(cfg) {
    if (!cfg || !cfg.respectAppHapticPref) return true;
    try {
      if (typeof Feedback === "object" && Feedback && typeof Feedback.prefs === "function") {
        return Feedback.prefs().haptic !== false;
      }
    } catch (e) {}
    return true;
  }

  function fireVibrate(pattern, cfg) {
    if (!hasVibrateSupport() || !isAppHapticEnabled(cfg)) return false;
    try {
      return !!navigator.vibrate(pattern);
    } catch (e) {
      return false;
    }
  }

  function stopVibrate() {
    if (!hasVibrateSupport()) return false;
    try {
      return !!navigator.vibrate(0);
    } catch (e) {
      return false;
    }
  }

  /**
   * Creates an isolated index-driven rotary haptic controller instance.
   * Fires rotation rumbles strictly on integer activeIndex transitions with
   * index-based boundary hysteresis (locked at 0 / N-1 until moving back to 1 / N-2).
   * @param {Object} [options]
   * @param {Object} [options.config] Override or share HAPTIC_CONFIG object
   * @param {() => number} [options.now] Clock source in ms
   * @param {(evt: { side: 'top'|'bottom', velocity: number, pattern: number|number[] }) => void} [options.onEndStop]
   */
  function createRotaryHaptics(options) {
    const opts = options || {};
    const config = opts.config || HAPTIC_CONFIG;
    const nowFn = typeof opts.now === "function"
      ? opts.now
      : () => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now());
    const onEndStop = typeof opts.onEndStop === "function" ? opts.onEndStop : null;

    let emaVelocity = 0;
    let lastPulseAt = -Infinity;
    let boundaryLocked = null; // null | 'top' | 'bottom'
    let destroyed = false;

    function updateVelocity(instVel) {
      const alpha = Math.max(0.01, Math.min(1, Number(config.velocityEmaAlpha) || 0.35));
      const v = Math.abs(Number(instVel) || 0);
      emaVelocity = emaVelocity * (1 - alpha) + v * alpha;
      return emaVelocity;
    }

    function updateIndexHysteresis(index, count) {
      if (count <= 1) return;
      if (boundaryLocked === "top" && index >= 1) {
        boundaryLocked = null;
      } else if (boundaryLocked === "bottom" && index <= count - 2) {
        boundaryLocked = null;
      }
    }

    function endStopPatternForVelocity(vel) {
      const v = Math.abs(Number(vel) || 0);
      const patterns = config.endStopPatterns || HAPTIC_CONFIG.endStopPatterns;
      if (v < (Number(config.endStopSlowMaxVel) || 0.4)) return patterns.slow;
      if (v <= (Number(config.endStopMedMaxVel) || 1.2)) return patterns.medium;
      return patterns.fast;
    }

    function triggerEndStop(side, impactVel, now) {
      if (boundaryLocked === side) {
        return { fired: "locked", side, boundaryLocked, velocity: emaVelocity };
      }
      boundaryLocked = side;
      const vel = Math.abs(Number(impactVel) || emaVelocity || 0);
      const pattern = endStopPatternForVelocity(vel);
      fireVibrate(pattern, config);
      lastPulseAt = now;
      if (onEndStop) {
        try { onEndStop({ side, velocity: vel, pattern }); } catch (e) {}
      }
      return { fired: "end-stop", side, pattern, boundaryLocked, velocity: vel };
    }

    function onEngage() {
      if (destroyed) return false;
      emaVelocity = 0;
      const now = nowFn();
      const ok = fireVibrate(config.engageMs, config);
      lastPulseAt = now;
      return ok;
    }

    function buttonPressCfg() {
      return (config && config.buttonPress) || HAPTIC_CONFIG.buttonPress;
    }

    function onPressDown() {
      if (destroyed) return false;
      const ms = Number(buttonPressCfg().pressDownMs) || 14;
      const ok = fireVibrate(ms, config);
      lastPulseAt = nowFn();
      return ok;
    }

    function onPressUp() {
      if (destroyed) return false;
      const ms = Number(buttonPressCfg().pressUpMs) || 10;
      const ok = fireVibrate(ms, config);
      lastPulseAt = nowFn();
      return ok;
    }

    function onQuickClick() {
      if (destroyed) return false;
      const pat = buttonPressCfg().quickClick || [14, 18, 9];
      const ok = fireVibrate(pat, config);
      lastPulseAt = nowFn();
      return ok;
    }

    function onPressCancel() {
      if (destroyed) return false;
      const ms = Number(buttonPressCfg().pressCancelMs) || 5;
      return fireVibrate(ms, config);
    }

    /**
     * Handle an integer activeIndex transition (strictly 1:1 with patient cards).
     * Fires either a velocity-scaled heavy end-stop (at index 0 or N-1) or a single
     * rotation pulse subject to the ~30ms actuator cooldown floor.
     */
    function onIndexChange(evt) {
      if (destroyed) return { fired: null, boundaryLocked, velocity: emaVelocity };
      const e = evt || {};
      const now = e.now != null ? Number(e.now) : nowFn();
      const count = Math.max(0, Number(e.count) || 0);
      const prevIndex = Math.max(0, Number(e.prevIndex) || 0);
      const nextIndex = Math.max(0, Math.min(Math.max(0, count - 1), Number(e.nextIndex) || 0));
      const isCoasting = !!e.isCoasting;
      const dir = e.direction != null ? Math.sign(e.direction) : Math.sign(nextIndex - prevIndex);
      if (e.velocityPxMs != null) updateVelocity(e.velocityPxMs);

      updateIndexHysteresis(nextIndex, count);

      if (count <= 0 || nextIndex === prevIndex) {
        return { fired: null, boundaryLocked, velocity: emaVelocity };
      }

      const hitTop = nextIndex === 0 && (prevIndex > 0 || dir < 0);
      const hitBottom = nextIndex === count - 1 && (prevIndex < count - 1 || dir > 0);
      if (hitTop || hitBottom) {
        const side = hitTop ? "top" : "bottom";
        const impactVel = e.impactVelocity != null ? e.impactVelocity : emaVelocity;
        return triggerEndStop(side, impactVel, now);
      }

      if (boundaryLocked !== null) {
        return { fired: "silenced-by-lock", boundaryLocked, velocity: emaVelocity };
      }

      const fastThresh = Number(config.fastVelocityThreshold) || 0.35;
      const cooldown = Math.max(0, Number(config.cooldownFloorMs) || 30);
      if (now - lastPulseAt < cooldown) {
        return { fired: "cooldown", boundaryLocked, velocity: emaVelocity };
      }

      const isFast = emaVelocity >= fastThresh;
      const ms = isFast
        ? config.fastTickMs
        : (isCoasting ? config.coastMinTickMs : config.slowTickMs);

      fireVibrate(ms, config);
      lastPulseAt = now;
      return {
        fired: isCoasting ? "coast-tick" : (isFast ? "fast-tick" : "slow-tick"),
        ms,
        boundaryLocked,
        velocity: emaVelocity
      };
    }

    /**
     * Handle direct collision/overscroll against index 0 or N - 1 when already at boundary.
     * Ignored silently if boundaryLocked is already set on that edge.
     */
    function onBoundaryPush(evt) {
      if (destroyed) return { fired: null, boundaryLocked, velocity: emaVelocity };
      const e = evt || {};
      const now = e.now != null ? Number(e.now) : nowFn();
      const side = e.side === "top" || e.side === "bottom" ? e.side : null;
      const count = Math.max(0, Number(e.count) || 0);
      const index = Math.max(0, Number(e.index) || 0);
      if (e.velocityPxMs != null) updateVelocity(e.velocityPxMs);
      updateIndexHysteresis(index, count);
      if (!side) return { fired: null, boundaryLocked, velocity: emaVelocity };
      if (side === "top" && index > 0) return { fired: null, boundaryLocked, velocity: emaVelocity };
      if (side === "bottom" && index < Math.max(0, count - 1)) return { fired: null, boundaryLocked, velocity: emaVelocity };
      const impactVel = e.impactVelocity != null ? e.impactVelocity : emaVelocity;
      return triggerEndStop(side, impactVel, now);
    }

    function resetHysteresis() {
      boundaryLocked = null;
    }

    function cancel() {
      emaVelocity = 0;
      return stopVibrate();
    }

    function destroy() {
      if (destroyed) return;
      cancel();
      destroyed = true;
      boundaryLocked = null;
    }

    function getState() {
      return {
        emaVelocity,
        lastPulseAt,
        boundaryLocked,
        destroyed
      };
    }

    return {
      config,
      onEngage,
      onPressDown,
      onPressUp,
      onQuickClick,
      onPressCancel,
      onIndexChange,
      onBoundaryPush,
      updateVelocity,
      updateIndexHysteresis,
      resetHysteresis,
      cancel,
      destroy,
      getState,
      isBoundaryLocked: () => boundaryLocked !== null,
      getBoundaryLock: () => boundaryLocked
    };
  }

  return {
    HAPTIC_CONFIG,
    hasVibrateSupport,
    createRotaryHaptics
  };
}));
