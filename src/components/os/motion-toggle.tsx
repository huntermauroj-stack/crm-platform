"use client";

import { useSyncExternalStore } from "react";

const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};

/** Turns the moving globe on or off on this PC. Saved in the app's local storage. */
export function MotionToggle() {
  const off = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem("rapport.motion") === "off",
    () => false,
  );
  return (
    <label className="flex cursor-pointer items-center gap-3 text-sm text-zinc-300">
      <input
        type="checkbox"
        className="size-4 accent-[#ff791b]"
        checked={!off}
        onChange={(e) => {
          localStorage.setItem("rapport.motion", e.target.checked ? "on" : "off");
          window.location.reload();
        }}
      />
      Slowly turn the Earth behind the app (turn off to save battery)
    </label>
  );
}
