/**
 * PsychOasis Rotary Scrollwheel — Wheel Press Haptic Feedback Controller
 *
 * Modular controller wrapping Web Vibration API with strict feature detection
 * (silent no-op on browsers without navigator.vibrate such as iOS Safari).
 * Handles physical center mouse-wheel switch press haptics only; rotary scroll
 * rumble has been removed intentionally.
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
    // Center mouse-wheel physical switch press timings (ms)
    buttonPress: {
      pressDownMs: 14,
      pressUpMs: 10,
      quickClick: 14,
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
   * Creates an isolated wheel-press haptic controller instance.
   * Fires Vibration API feedback exclusively for physical wheel press/release
   * and cancel actions (zero scrolling rumble).
   * @param {Object} [options]
   * @param {Object} [options.config] Override or share HAPTIC_CONFIG object
   */
  function createRotaryHaptics(options) {
    const opts = options || {};
    const config = opts.config || HAPTIC_CONFIG;
    let destroyed = false;

    function buttonPressCfg() {
      return (config && config.buttonPress) || HAPTIC_CONFIG.buttonPress;
    }

    function onPressDown() {
      if (destroyed) return false;
      const ms = Number(buttonPressCfg().pressDownMs) || 14;
      return fireVibrate(ms, config);
    }

    function onPressUp() {
      if (destroyed) return false;
      const ms = Number(buttonPressCfg().pressUpMs) || 10;
      return fireVibrate(ms, config);
    }

    function onQuickClick() {
      if (destroyed) return false;
      const cfgPat = buttonPressCfg().quickClick;
      const pat = cfgPat != null ? cfgPat : 14;
      return fireVibrate(pat, config);
    }

    function onPressCancel() {
      if (destroyed) return false;
      const ms = Number(buttonPressCfg().pressCancelMs) || 5;
      return fireVibrate(ms, config);
    }

    function cancel() {
      return stopVibrate();
    }

    function destroy() {
      if (destroyed) return;
      cancel();
      destroyed = true;
    }

    function getState() {
      return { destroyed };
    }

    return {
      config,
      onPressDown,
      onPressUp,
      onQuickClick,
      onPressCancel,
      cancel,
      destroy,
      getState
    };
  }

  return {
    HAPTIC_CONFIG,
    hasVibrateSupport,
    createRotaryHaptics
  };
}));
