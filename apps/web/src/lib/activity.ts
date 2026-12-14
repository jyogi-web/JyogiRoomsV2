// 利用者が操作しているかどうか
//
// 部室状況などの定期的な再取得は、利用者が最近操作しているときだけ行う。
// 画面を開いたまま放置された端末が DB に問い合わせ続けると、
// DB（Neon）が休止できず、無料枠の稼働時間を使い切ってしまうため。
import { useSyncExternalStore } from "react";

/** 最後の操作からこの時間が経つと「操作していない」とみなす */
const IDLE_AFTER_MS = 5 * 60 * 1000;
const EVENTS = [
  "pointerdown",
  "keydown",
  "scroll",
  "touchstart",
  "focus",
  "visibilitychange",
] as const;

let lastActivity = Date.now();
let active = true;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function setActive(value: boolean) {
  if (active === value) return;
  active = value;
  for (const listener of listeners) listener();
}

function scheduleIdle() {
  clearTimeout(timer);
  timer = setTimeout(() => setActive(false), IDLE_AFTER_MS - (Date.now() - lastActivity));
}

function onActivity() {
  if (document.visibilityState === "hidden") return;
  lastActivity = Date.now();
  setActive(true);
  scheduleIdle();
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    for (const event of EVENTS) window.addEventListener(event, onActivity, { passive: true });
    scheduleIdle();
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      for (const event of EVENTS) window.removeEventListener(event, onActivity);
      clearTimeout(timer);
    }
  };
}

/** 利用者が最近（5分以内に）操作しているか */
export function useIsUserActive() {
  return useSyncExternalStore(subscribe, () => active);
}
