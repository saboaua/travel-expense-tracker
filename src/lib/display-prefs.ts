/** What the person chose for their dashboard, kept on their profile. */
export type WelcomeStyle = "full" | "simple";
/** "simple" is the banner and the See all row; "full" adds the next two holidays and the bridge-day tip. */
export type HolidayStyle = "simple" | "full";
export type DisplayPrefs = { welcome: WelcomeStyle; holidayCard: boolean; holidayStyle: HolidayStyle };
export const DEFAULT_DISPLAY: DisplayPrefs = { welcome: "full", holidayCard: true, holidayStyle: "simple" };
export const DISPLAY_COLS_BASE = "welcome_style, show_holiday_card";
export const DISPLAY_COLS = `${DISPLAY_COLS_BASE}, holiday_card_style`;
export const DISPLAY_KEY = "display-prefs";
export const DISPLAY_EVENT = "display-prefs-change";

export const isHolidayStyle = (v: unknown): v is HolidayStyle => v === "simple" || v === "full";
export const isWelcomeStyle = (v: unknown): v is WelcomeStyle => v === "full" || v === "simple";

/** Reads a profile row or a stored value. Anything missing or odd falls back to the defaults, so an old database or a bad value never hides the dashboard. */
export function readDisplay(v: unknown): DisplayPrefs {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const welcome = o.welcome_style ?? o.welcome;
  const holiday = o.show_holiday_card ?? o.holidayCard;
  const style = o.holiday_card_style ?? o.holidayStyle;
  return { welcome: isWelcomeStyle(welcome) ? welcome : DEFAULT_DISPLAY.welcome, holidayCard: typeof holiday === "boolean" ? holiday : DEFAULT_DISPLAY.holidayCard, holidayStyle: isHolidayStyle(style) ? style : DEFAULT_DISPLAY.holidayStyle };
}
export const toProfileRow = (p: DisplayPrefs) => ({ welcome_style: p.welcome, show_holiday_card: p.holidayCard, holiday_card_style: p.holidayStyle });
/** The same without the newer column, for a database that has not been updated yet. */
export const toProfileRowBase = (p: DisplayPrefs) => ({ welcome_style: p.welcome, show_holiday_card: p.holidayCard });
