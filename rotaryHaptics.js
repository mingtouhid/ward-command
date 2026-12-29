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
    // Visual scallop repeat pitch in CSS px (synced automatically from .ws-rotary-cell when mounted; defaults to 16px)
    scallopPitchPx: 16,
    // Contact micro-tick on pointerdown
    engageMs: 6,
    // Spatially locked rotation pulse widths (ms)
    slowTickMs: 8,            // active velocity < fastVelocityThreshold
    fastTickMs: 10,           // active velocity >= fastVelocityThreshold
    coastMinTickMs: 7,        // inertial coast step-down (10ms -> 7ms) at low speed
    // Mid-weight bump when a section header crosses the top viewport boundary
    sectionDetentMs: 16,
    // Hard actuator cooldown floor (ms) between rapid pulses for smooth mechanical purr
    cooldownFloorMs: 32,
    // Instantaneous velocity EMA thresholds (px/ms)
    fastVelocityThreshold: 0.35,
    coastStopVelocity: 0.05,
    velocityEmaAlpha: 0.35,
    // End-stop collision tolerance & anti-chatter hysteresis lock distance (px)
    endStopTolerancePx: 1,
    hysteresisClearPx: 24,
    // Collision arrival velocity tiers (px/ms) & Vibration API patterns
    endStopSlowMaxVel: 0.4,
    endStopMedMaxVel: 1.2,
    endStopPatterns: {
      slow: 18,
      medium: [26, 14, 8],
      fast: [36, 16, 10]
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
   * Creates an isolated rotary haptic controller instance.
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

    let accumDeltaY = 0;
    let emaVelocity = 0;
    let lastPulseAt = -Infinity;
    let boundaryLocked = null; // null | 'top' | 'bottom'
    let destroyed = false;

    function resolvePitch() {
      const p = Number(config.scallopPitchPx);
      return p > 0 ? p : 16;
    }

    function updateHysteresis(scrollTop, maxScroll) {
      const clearDist = Math.max(1, Number(config.hysteresisClearPx) || 24);
      const effectiveClear = maxScroll > 0 && maxScroll < clearDist * 2 ? Math.min(clearDist, maxScroll * 0.5) : clearDist;
      if (boundaryLocked === "top" && scrollTop >= effectiveClear) {
        boundaryLocked = null;
      } else if (boundaryLocked === "bottom" && (maxScroll <= 0 || scrollTop <= maxScroll - effectiveClear)) {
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

    function onEngage() {
      if (destroyed) return false;
      accumDeltaY = 0;
      emaVelocity = 0;
      const now = nowFn();
      const ok = fireVibrate(config.engageMs, config);
      lastPulseAt = now;
      return ok;
    }

    /**
     * Advance haptic state for a drag, scroll, or inertial momentum step.
     * @param {Object} frame
     * @param {number} [frame.deltaY=0] Wheel vertical displacement since last step (px)
     * @param {number} [frame.dtMs=16] Elapsed frame time (ms)
     * @param {number} [frame.scrollTop=0] Current container scrollTop (px)
     * @param {number} [frame.maxScroll=0] Maximum scrollable offset (px)
     * @param {boolean} [frame.isCoasting=false] True while decelerating after release
     * @param {boolean} [frame.activeWheel=true] False for passive outside-wheel scroll
     * @param {number} [frame.direction] Explicit push direction (-1 up, +1 down)
     * @param {number} [frame.velocityPxMs] Explicit instantaneous speed override (px/ms)
     * @param {number} [frame.impactVelocity] Optional collision impact speed (px/ms)
     * @param {boolean} [frame.sectionChanged=false] Section header crossed top boundary this frame
     */
    function step(frame) {
      if (destroyed) return { fired: null, boundaryLocked, velocity: emaVelocity };
      const f = frame || {};
      const now = f.now != null ? Number(f.now) : nowFn();
      const deltaY = Number(f.deltaY) || 0;
      const dt = Math.max(1, Number(f.dtMs) || 16);
      const scrollTop = Math.max(0, Number(f.scrollTop) || 0);
      const maxScroll = Math.max(0, Number(f.maxScroll) || 0);
      const isCoasting = !!f.isCoasting;
      const activeWheel = f.activeWheel !== false;
      const alpha = Math.max(0.01, Math.min(1, Number(config.velocityEmaAlpha) || 0.35));
      const instVel = f.velocityPxMs != null ? Math.abs(Number(f.velocityPxMs) || 0) : Math.abs(deltaY) / dt;
      emaVelocity = emaVelocity * (1 - alpha) + instVel * alpha;

      updateHysteresis(scrollTop, maxScroll);

      const dir = f.direction != null ? Math.sign(f.direction) : (deltaY !== 0 ? Math.sign(deltaY) : 0);
      const tol = Math.max(0, Number(config.endStopTolerancePx) || 1);
      const hitTop = scrollTop <= tol && dir < 0;
      const hitBottom = (maxScroll <= tol ? dir > 0 : scrollTop >= maxScroll - tol && dir > 0);

      if (hitTop || hitBottom) {
        const side = hitTop ? "top" : "bottom";
        accumDeltaY = 0;
        if (boundaryLocked === side) {
          return { fired: "locked", side, boundaryLocked, velocity: emaVelocity };
        }
        boundaryLocked = side;
        const impactVel = f.impactVelocity != null ? Math.abs(Number(f.impactVelocity) || 0) : emaVelocity;
        const pattern = endStopPatternForVelocity(impactVel);
        fireVibrate(pattern, config);
        lastPulseAt = now;
        if (onEndStop) {
          try { onEndStop({ side, velocity: impactVel, pattern }); } catch (e) {}
        }
        return { fired: "end-stop", side, pattern, boundaryLocked, velocity: impactVel };
      }

      if (boundaryLocked !== null) {
        accumDeltaY = 0;
        return { fired: "silenced-by-lock", boundaryLocked, velocity: emaVelocity };
      }

      if (f.sectionChanged && activeWheel) {
        accumDeltaY = 0;
        fireVibrate(config.sectionDetentMs, config);
        lastPulseAt = now;
        return { fired: "section-detent", ms: config.sectionDetentMs, boundaryLocked, velocity: emaVelocity };
      }

      if (!activeWheel || deltaY === 0) {
        return { fired: null, boundaryLocked, velocity: emaVelocity };
      }

      const stopVel = Number(config.coastStopVelocity) || 0.05;
      if (isCoasting && emaVelocity < stopVel) {
        accumDeltaY = 0;
        return { fired: "coast-stopped", boundaryLocked, velocity: emaVelocity };
      }

      if (accumDeltaY !== 0 && Math.sign(deltaY) !== Math.sign(accumDeltaY)) {
        accumDeltaY = 0;
      }
      accumDeltaY += deltaY;

      const pitch = resolvePitch();
      if (Math.abs(accumDeltaY) < pitch) {
        return { fired: null, boundaryLocked, velocity: emaVelocity };
      }

      accumDeltaY = accumDeltaY % pitch;

      const fastThresh = Number(config.fastVelocityThreshold) || 0.35;
      const cooldown = Math.max(0, Number(config.cooldownFloorMs) || 32);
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

    function cancel() {
      accumDeltaY = 0;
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
        accumDeltaY,
        emaVelocity,
        lastPulseAt,
        boundaryLocked,
        destroyed
      };
    }

    return {
      config,
      onEngage,
      step,
      cancel,
      destroy,
      getState,
      isBoundaryLocked: () => boundaryLocked !== null
    };
  }

  return {
    HAPTIC_CONFIG,
    hasVibrateSupport,
    createRotaryHaptics
  };
}));
