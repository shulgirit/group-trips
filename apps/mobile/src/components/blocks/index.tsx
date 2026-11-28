import { type AnyBlock, type BlockType, isBlockType } from "@together/shared/layout/client";
import type { ComponentType } from "react";
import { Bingo } from "./Bingo";
import { ButtonBlock } from "./ButtonBlock";
import { ButtonRow } from "./ButtonRow";
import { CardList } from "./CardList";
import { Checklist } from "./Checklist";
import { CountdownBlock } from "./CountdownBlock";
import { Embed } from "./Embed";
import { Hero } from "./Hero";
import { ImageBlock } from "./ImageBlock";
import { Leaderboard } from "./Leaderboard";
import { PageCard } from "./PageCard";
import { ProgressMap } from "./ProgressMap";
import { Quiz } from "./Quiz";
import { RichText } from "./RichText";
import { BlockBoundary, type BlockProps } from "./shared";
import { GalleryBlock } from "@/components/gallery/GalleryBlock";
import { TrailNextBlock, TrailOutingsBlock, TrailPhotosBlock } from "@/components/trail/TrailBlocks";
import { TrailMap } from "@/components/trail/TrailMap";
import { TrailProgressBlock } from "@/components/trail/TrailProgressBlock";

/**
 * Block type → native component. Whole-screen built-ins (now, guide, schedule, places, map, more) are not here:
 * they are rendered as their original screens by ScreenContent. A type this bundle doesn't know is skipped.
 */
const REGISTRY: Partial<Record<BlockType, ComponentType<BlockProps<any>>>> = {
  hero: Hero,
  richText: RichText,
  image: ImageBlock,
  button: ButtonBlock,
  buttonRow: ButtonRow,
  cardList: CardList,
  countdown: CountdownBlock,
  checklist: Checklist,
  progressMap: ProgressMap,
  quiz: Quiz,
  bingo: Bingo,
  leaderboard: Leaderboard,
  embed: Embed,
  polls: PageCard,
  expenses: PageCard,
  documents: PageCard,
  members: PageCard,
  families: PageCard,
  // Route expedition (renderer 2)
  trailMap: TrailMap,
  trailProgress: TrailProgressBlock,
  trailOutings: TrailOutingsBlock,
  trailNext: TrailNextBlock,
  trailPhotos: TrailPhotosBlock,
  // Gallery (renderer 3)
  gallery: GalleryBlock,
};

export function Block({ block }: { block: AnyBlock }) {
  if (!isBlockType(block.type)) return null;
  const Component = REGISTRY[block.type];
  if (!Component) return null;
  return (
    <BlockBoundary>
      <Component block={block} config={block.config ?? {}} />
    </BlockBoundary>
  );
}
