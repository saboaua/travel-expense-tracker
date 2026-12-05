/** What the person chose for their dashboard, kept on their profile. */
export type WelcomeStyle = "full" | "simple";
export type DisplayPrefs = { welcome: WelcomeStyle; holidayCard: boolean };
export const DEFAULT_DISPLAY: DisplayPrefs = { welcome: "full", holidayCard: true };
export const DISPLAY_COLS = "welcome_style, show_holiday_card";
export const DISPLAY_KEY = "display-prefs";
export const DISPLAY_EVENT = "display-prefs-change";

export const isWelcomeStyle = (v: unknown): v is WelcomeStyle => v === "full" || v === "simple";

/** Reads a profile row or a stored value. Anything missing or odd falls back to the defaults, so an old database or a bad value never hides the dashboard. */
export function readDisplay(v: unknown): DisplayPrefs {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const welcome = o.welcome_style ?? o.welcome;
  const holiday = o.show_holiday_card ?? o.holidayCard;
  return { welcome: isWelcomeStyle(welcome) ? welcome : DEFAULT_DISPLAY.welcome, holidayCard: typeof holiday === "boolean" ? holiday : DEFAULT_DISPLAY.holidayCard };
}
export const toProfileRow = (p: DisplayPrefs) => ({ welcome_style: p.welcome, show_holiday_card: p.holidayCard });
