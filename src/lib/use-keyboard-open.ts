"use client";

import { useEffect, useState } from "react";

// Fields that bring up the on-screen keyboard (a checkbox, radio, button or file picker does not)
const NO_KEYBOARD = new Set(["checkbox", "radio", "button", "submit", "reset", "file", "range", "color", "image"]);

function opensKeyboard(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly;
  if (el instanceof HTMLInputElement) return !el.readOnly && !NO_KEYBOARD.has(el.type);
  return el.isContentEditable;
}

/**
 * True while a text field is focused on a phone. The bottom menu uses it to step aside: with the keyboard up,
 * iOS lifts the fixed menu above the keys, where it covers the form being filled in.
 */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!window.matchMedia("(max-width: 767px)").matches) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onIn = (e: FocusEvent) => {
      if (!opensKeyboard(e.target)) return;
      clearTimeout(timer);
      setOpen(true);
    };
    // Moving from one field to the next fires out then in; wait a beat so the menu does not flicker back
    const onOut = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (!opensKeyboard(document.activeElement)) setOpen(false); }, 120);
    };
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);
  return open;
}
