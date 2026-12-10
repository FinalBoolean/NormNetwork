// Color theme setting (/profile, migration 024). "system" follows the device's
// light/dark setting; public/css/dark.css reads <html data-theme>.

export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_OPTIONS: { value: Theme; label: string; description: string }[] = [
  { value: "system", label: "Match my device", description: "Switches with your phone or computer’s light/dark setting." },
  { value: "light", label: "Light", description: "Always light." },
  { value: "dark", label: "Dark", description: "Always dark." },
];

export const isTheme = (value: unknown): value is Theme =>
  typeof value === "string" && (THEMES as readonly string[]).includes(value);

/** The <meta name="color-scheme"> value for a theme, so form controls and scrollbars match. */
export const colorSchemeFor = (theme: Theme) => (theme === "system" ? "light dark" : theme);
