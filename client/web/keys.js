// Keyboard → scrcpy, the way native scrcpy does it (keyboard_sdk.c, default
// "mixed" inject mode): letters and space go as key events with Shift/Ctrl
// meta state, other printable characters go as text, and editing/navigation
// keys go as their real Android keycodes. Option is the shortcut key (native
// uses Option or Cmd; Cmd stays with the browser so Cmd-W/Cmd-Q still work).

import { AndroidKeyCode as K, AndroidKeyEventMeta as M } from "@yume-chan/scrcpy";

// Always sent as key events.
const SPECIAL = {
  Enter: K.Enter,
  NumpadEnter: K.NumpadEnter,
  Escape: K.Escape,
  Backspace: K.Backspace,
  Delete: K.Delete,
  Tab: K.Tab,
  Home: K.Home,
  End: K.End,
  PageUp: K.PageUp,
  PageDown: K.PageDown,
  ArrowUp: K.ArrowUp,
  ArrowDown: K.ArrowDown,
  ArrowLeft: K.ArrowLeft,
  ArrowRight: K.ArrowRight,
  ShiftLeft: K.ShiftLeft,
  ShiftRight: K.ShiftRight,
  ControlLeft: K.ControlLeft,
  ControlRight: K.ControlRight,
  // Not in native scrcpy: the Flip's soft keys and call keys have no PC key.
  F1: 1, // KEYCODE_SOFT_LEFT
  F2: 2, // KEYCODE_SOFT_RIGHT
  F3: K.AndroidCall,
  F4: K.AndroidEndCall,
};

// Option+key, as native scrcpy's MOD+key.
const SHORTCUTS = {
  KeyH: K.AndroidHome,
  KeyB: K.AndroidBack,
  Backspace: K.AndroidBack,
  KeyS: K.AndroidAppSwitch,
  KeyM: K.ContextMenu, // KEYCODE_MENU
  KeyP: K.Power,
  ArrowUp: K.VolumeUp,
  ArrowDown: K.VolumeDown,
};

function metaState(e) {
  let meta = 0;
  if (e.shiftKey) meta |= M.Shift | M.ShiftLeft;
  if (e.ctrlKey) meta |= M.Ctrl | M.CtrlLeft;
  if (e.getModifierState?.("CapsLock")) meta |= M.CapsLock;
  return meta;
}

/**
 * What a KeyboardEvent should do on the phone:
 *   {key, meta}  send a key event (down/up follows the browser event)
 *   {tap}        press and release a key (shortcuts; keydown only)
 *   {text}       inject text (keydown only)
 *   null         not ours, let the browser have it
 */
export function route(e) {
  if (e.metaKey) return null;
  if (e.altKey) return e.code in SHORTCUTS ? { tap: SHORTCUTS[e.code] } : null;
  const meta = metaState(e);
  if (e.code in SPECIAL) return { key: SPECIAL[e.code], meta };
  if (/^Key[A-Z]$/.test(e.code) || e.code === "Space") return { key: K[e.code], meta };
  if (e.key.length === 1 && !e.ctrlKey) return { text: e.key };
  return null;
}
