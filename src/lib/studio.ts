// In-game screenshots used as art direction across the site (optimised in /public/images/studio).
// `pos` is the object-position that keeps the subject visible on wide and portrait crops;
// `boost` brightens screenshots that are naturally dark.
export const studioImages = {
  convoy: { pos: "50% 50%", boost: 1.7 },
  heavy: { pos: "76% 50%", boost: 1.1 },
  autumn: { pos: "35% 50%", boost: 1 },
  cab: { pos: "50% 55%", boost: 1.15 },
  desert: { pos: "55% 50%", boost: 1 },
  forest: { pos: "45% 50%", boost: 1 },
  container: { pos: "55% 50%", boost: 1 },
  city: { pos: "50% 50%", boost: 1 },
  dusk: { pos: "50% 50%", boost: 1.5 },
} as const;

export type StudioImage = keyof typeof studioImages;

import { asset } from "@/lib/asset";

export const studioSrc = (name: StudioImage) => ({
  wide: asset(`images/studio/${name}.webp`),
  tall: asset(`images/studio/${name}-m.webp`),
});
