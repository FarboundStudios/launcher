import { studioImages, studioSrc, type StudioImage } from "@/lib/studio";
import { cx } from "@/components/ui/common/cx";

// Full-bleed art: the wide screenshot from tablets up, a portrait crop on phones.
export function StudioImage({
  name,
  className,
  priority,
  alt = "",
}: {
  name: StudioImage;
  className?: string;
  priority?: boolean;
  alt?: string;
}) {
  const src = studioSrc(name);
  return (
    <picture>
      <source media="(min-width: 768px)" srcSet={src.wide} />
      <img
        src={src.tall}
        alt={alt}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        style={{
          objectPosition: studioImages[name].pos,
          filter:
            studioImages[name].boost > 1
              ? `brightness(${studioImages[name].boost}) saturate(1.1)`
              : undefined,
        }}
        className={cx("h-full w-full object-cover", className)}
      />
    </picture>
  );
}
