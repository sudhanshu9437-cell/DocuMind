import type { FolderKind } from "@documind/shared";
import { Car, Folder as FolderIcon, UserRound, type LucideIcon } from "lucide-react";

/** `back` colours the folder behind the papers, `chip` the small icon. */
export const KINDS: Record<
  FolderKind,
  { label: string; plural: string; icon: LucideIcon; back: string; chip: string }
> = {
  person: {
    label: "Person",
    plural: "People",
    icon: UserRound,
    back: "bg-[oklch(0.5_0.09_164)]",
    chip: "bg-[oklch(0.5_0.09_164)] text-white",
  },
  asset: {
    label: "Vehicle or home",
    plural: "Vehicles and home",
    icon: Car,
    back: "bg-[oklch(0.5_0.08_240)]",
    chip: "bg-[oklch(0.5_0.08_240)] text-white",
  },
  general: {
    label: "General",
    plural: "General",
    icon: FolderIcon,
    back: "bg-[oklch(0.62_0.12_70)]",
    chip: "bg-[oklch(0.5_0.1_65)] text-white",
  },
};

export const countLabel = (count: number) =>
  count === 0 ? "Empty" : `${count} ${count === 1 ? "document" : "documents"}`;
