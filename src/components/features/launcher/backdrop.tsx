import { StudioImage } from "@/components/features/studio/studio-image";

/** The photo behind every launcher screen (a studio picture, dimmed). */
export function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-0">
      <StudioImage name="dusk" priority />
      <div className="from-background/55 via-background/75 to-background absolute inset-0 bg-gradient-to-b" />
      <div className="from-background absolute inset-0 bg-gradient-to-r via-transparent to-transparent" />
    </div>
  );
}
