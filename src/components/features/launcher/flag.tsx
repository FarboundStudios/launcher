import { cx } from "@/components/ui/common/cx";

/** Flag of a country (ISO 3166-1 alpha-2) from the flag-icons package: an image, so it shows on Windows too (no flag emoji there). */
export function Flag({ code, className }: { code: string | null | undefined; className?: string }) {
  if (!code || !/^[A-Za-z]{2}$/.test(code)) return null;
  return <span aria-hidden className={cx(`fi fi-${code.toLowerCase()} inline-block h-[0.95em] w-[1.27em] shrink-0 bg-cover align-[-0.1em]`, className)} />;
}
