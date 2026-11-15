import type { ComponentPropsWithoutRef, CSSProperties, ReactNode } from "react";
type RoleEffect = "NONE" | "GLOW" | "PULSE" | "SHIMMER" | "GRADIENT" | "RAINBOW";
import { cx } from "@/components/ui/common/cx";
import { toneStyle, type Tone } from "@/components/ui/common/tone";

const effectClass: Record<RoleEffect, string> = {
  NONE: "",
  GLOW: "hm-fx-glow",
  PULSE: "hm-fx-pulse",
  SHIMMER: "hm-fx-shimmer",
  GRADIENT: "hm-fx-gradient",
  RAINBOW: "hm-fx-rainbow",
};

type ChipProps = Omit<ComponentPropsWithoutRef<"span">, "color"> & {
  tone?: Tone;
  toneEnd?: string | null;
  effect?: RoleEffect | null;
  variant?: "soft" | "outline" | "solid" | "dot" | "plaque";
  shape?: "pill" | "block" | "notch";
  size?: "xs" | "sm" | "md";
  uppercase?: boolean;
  icon?: ReactNode;
  /** Petit point/accent coloré à gauche (style "socket"). */
  accent?: boolean;
};

const sizes = {
  xs: "h-5 px-1.5 text-[10px] gap-1",
  sm: "h-6 px-2.5 text-[11px] gap-1.5",
  md: "h-7 px-3 text-xs gap-2",
};

const shapes = {
  pill: "rounded-full",
  block: "rounded-[4px]",
  notch:
    "rounded-[3px] [clip-path:polygon(6px_0,100%_0,100%_calc(100%-6px),calc(100%-6px)_100%,0_100%,0_6px)]",
};

// Base commune "épaisse" : bordure réelle + relief interne + ombre colorée.
const base =
  "relative inline-flex items-center font-bold whitespace-nowrap select-none " +
  "border transition-colors " +
  // relief : lumière en haut, ombre douce en bas
  "shadow-[inset_0_1px_0_rgba(255,255,255,0.12),inset_0_-1px_0_rgba(0,0,0,0.25),0_1px_2px_rgba(0,0,0,0.35)]";

const variants = {
  // fond teinté + bordure marquée + léger dégradé vertical
  soft:
    "text-(--tone) " +
    "bg-linear-to-b from-[color-mix(in_oklab,var(--tone)_22%,transparent)] to-[color-mix(in_oklab,var(--tone)_10%,transparent)] " +
    "border-[color-mix(in_oklab,var(--tone)_45%,transparent)]",
  outline:
    "text-(--tone) bg-transparent " +
    "border-[color-mix(in_oklab,var(--tone)_55%,transparent)] " +
    "hover:bg-[color-mix(in_oklab,var(--tone)_12%,transparent)]",
  // plein, avec dégradé vertical pour le volume
  solid:
    "text-background " +
    "bg-linear-to-b from-[color-mix(in_oklab,var(--tone)_100%,white_15%)] to-(--tone) " +
    "border-[color-mix(in_oklab,var(--tone)_70%,black)] " +
    "shadow-[inset_0_1px_0_rgba(255,255,255,0.25),inset_0_-2px_0_rgba(0,0,0,0.2),0_2px_4px_color-mix(in_oklab,var(--tone)_40%,transparent)]",
  dot: "text-foreground-muted bg-transparent border-transparent shadow-none",
  // la version "plaque" : la plus massive
  plaque:
    "text-(--tone) uppercase tracking-wider " +
    "bg-linear-to-b from-[color-mix(in_oklab,var(--tone)_28%,transparent)] to-[color-mix(in_oklab,var(--tone)_14%,transparent)] " +
    "border-[color-mix(in_oklab,var(--tone)_60%,transparent)] " +
    "border-l-[3px] border-l-(--tone) " +
    "shadow-[inset_0_1px_0_rgba(255,255,255,0.15),inset_0_-1px_0_rgba(0,0,0,0.3),0_1px_2px_rgba(0,0,0,0.4)]",
};

export function Chip({
  tone = "neutral",
  toneEnd,
  effect,
  variant = "soft",
  shape = "pill",
  size = "sm",
  uppercase,
  icon,
  accent,
  className,
  style,
  children,
  ...rest
}: ChipProps) {
  const fx = effect ?? "NONE";
  const textFx = fx === "GRADIENT" || fx === "RAINBOW";
  return (
    <span
      {...rest}
      style={{
        ...toneStyle(tone),
        ...(toneEnd ? ({ "--tone-end": toneEnd } as CSSProperties) : null),
        ...style,
      }}
      className={cx(
        base,
        sizes[size],
        shapes[shape],
        variants[variant],
        uppercase && "uppercase tracking-wide",
        effectClass[fx],
        className,
      )}
    >
      {accent && (
        <span className="size-1.5 shrink-0 rounded-full bg-(--tone) shadow-[0_0_6px_var(--tone)]" />
      )}
      {variant === "dot" && (
        <span className="size-2 rounded-full bg-(--tone) shadow-[0_0_6px_var(--tone)]" />
      )}
      {icon}
      {textFx ? <span className="hm-fx-text">{children}</span> : children}
    </span>
  );
}

export type RoleLook = {
  name: string;
  color: string;
  colorEnd?: string | null;
  effect?: RoleEffect | null;
};

export function RoleChip({ name, color, colorEnd, effect }: RoleLook) {
  return (
    <Chip tone={color} toneEnd={colorEnd} effect={effect} variant="plaque" shape="notch" size="sm">
      {name}
    </Chip>
  );
}

export function TagChip({
  name,
  color,
  restricted,
}: {
  name: string;
  color: string;
  restricted?: boolean;
}) {
  return (
    <Chip
      tone={color}
      size="xs"
      variant="outline"
      shape="block"
      uppercase
      title={restricted ? "★" : undefined}
    >
      {name}
    </Chip>
  );
}
