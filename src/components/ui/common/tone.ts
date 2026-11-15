import type { CSSProperties } from "react";

// A tone is either a semantic token name or any raw CSS colour (hex, oklch, var(--x)…).
export type Tone =
  | "neutral"
  | "primary"
  | "secondary"
  | "success"
  | "warning"
  | "error"
  | "info"
  | (string & {});

const TOKENS: Record<string, string> = {
  neutral: "var(--foreground-subtle)",
  primary: "var(--primary)",
  secondary: "var(--secondary)",
  success: "var(--success)",
  warning: "var(--warning)",
  error: "var(--error)",
  info: "var(--info)",
};

export function toneColor(tone: Tone | undefined): string {
  if (!tone) return TOKENS.neutral;
  return TOKENS[tone] ?? tone;
}

// Sets --tone so Tailwind arbitrary values like `bg-(--tone)` / color-mix can use it.
export function toneStyle(tone: Tone | undefined, extra?: CSSProperties): CSSProperties {
  return { "--tone": toneColor(tone), ...extra } as CSSProperties;
}

// Translucent version of the tone, e.g. toneMix(tone, 20) -> 20 % tone over transparent.
export const mix = (percent: number) => `color-mix(in oklab, var(--tone) ${percent}%, transparent)`;
