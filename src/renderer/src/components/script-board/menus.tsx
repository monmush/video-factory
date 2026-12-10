import type { Script } from "@shared/ipc";
import {
  Clapperboard,
  Copy,
  CopyPlus,
  Ellipsis,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Pin,
  PinOff,
  RotateCw,
  Trash2,
  WandSparkles,
} from "lucide-react";
import type { ComponentType, ReactElement } from "react";
import { useBoard } from "@/lib/board";
import { type ScriptStaging, stagingOf, useSeriesPlaces } from "@/lib/staging";
import { useVideoJobs } from "@/lib/video-jobs";
import { Button } from "../ui/button";
import {
  ContextMenu,
  ContextMenuPopup,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../ui/context-menu";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import type { SharedProps } from "./types";

export function ContextCardMenu({
  script,
  shared,
  children,
}: {
  script: Script;
  shared: SharedProps;
  children: ReactElement;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} />
      <ContextMenuPopup>
        <CardMenuItems script={script} shared={shared} Separator={ContextMenuSeparator} />
      </ContextMenuPopup>
    </ContextMenu>
  );
}

export function ScriptMenu({ script, shared }: { script: Script; shared: SharedProps }) {
  return (
    <Menu>
      <MenuTrigger render={<Button variant="ghost-muted" size="icon-sm" aria-label="Thêm" />}>
        <Ellipsis />
      </MenuTrigger>
      <MenuPopup align="end">
        <CardMenuItems script={script} shared={shared} Separator={MenuSeparator} />
      </MenuPopup>
    </Menu>
  );
}

function CardMenuItems({
  script,
  shared,
  Separator,
}: {
  script: Script;
  shared: SharedProps;
  Separator: ComponentType;
}) {
  const { refs, actions, selected } = shared;
  const group = selected.length > 1 && selected.includes(script.id) ? selected : null;
  const isSent = shared.jobOf(script.id) !== undefined;
  const toStage = useStageable(shared.sessionId, group ?? [script.id]);

  return group ? (
    <>
      <MenuItem onClick={() => actions.refMany(group)}>
        <MessageSquarePlus />
        Nhắc {group.length} kịch bản trong chat
      </MenuItem>
      {toStage.length > 0 && (
        <MenuItem onClick={() => actions.stageMany(toStage)}>
          <Clapperboard />
          Dàn dựng {toStage.length} kịch bản
        </MenuItem>
      )}
      <GroupDuplicateItem ids={group} shared={shared} />
      <GroupPinItem ids={group} shared={shared} />
      <Separator />
      <MenuItem destructive onClick={() => actions.removeMany(group)}>
        <Trash2 />
        Xóa {group.length} kịch bản
      </MenuItem>
    </>
  ) : (
    <>
      {toStage.length > 0 && (
        <MenuItem onClick={() => actions.stageMany(toStage)}>
          <Clapperboard />
          Dàn dựng
        </MenuItem>
      )}
      {isSent && (
        <MenuItem onClick={() => actions.edit(script.id)}>
          <Pencil />
          Sửa
        </MenuItem>
      )}
      {script.status === "ready" && (
        <>
          <MenuItem onClick={() => actions.duplicate([script.id])}>
            <Copy />
            Nhân bản
          </MenuItem>
          <MenuItem onClick={() => actions.variant(script.id)}>
            <CopyPlus />
            Tạo biến thể
          </MenuItem>
          <MenuItem onClick={() => actions.customise(script.id)}>
            <WandSparkles />
            Tùy chỉnh
          </MenuItem>
        </>
      )}
      {script.status === "failed" && (
        <MenuItem onClick={() => actions.retry(script.id)}>
          <RotateCw />
          Thử lại
        </MenuItem>
      )}
      <Separator />
      <MenuItem onClick={() => actions.toggleRef(script.id)}>
        {refs.includes(script.id) ? <MessageSquare /> : <MessageSquarePlus />}
        {refs.includes(script.id) ? "Bỏ nhắc trong chat" : "Nhắc trong chat"}
      </MenuItem>
      <MenuItem onClick={() => actions.pin(script.id, !script.pinned)}>
        {script.pinned ? <PinOff /> : <Pin />}
        {script.pinned ? "Bỏ ghim" : "Ghim"}
      </MenuItem>
      <Separator />
      <MenuItem destructive onClick={() => actions.remove(script.id)}>
        <Trash2 />
        Xóa
      </MenuItem>
    </>
  );
}

function GroupDuplicateItem({ ids, shared }: { ids: string[]; shared: SharedProps }) {
  const ready = ids.filter((id) => shared.sourceOf(id)?.status === "ready");
  if (!ready.length) return null;
  return (
    <MenuItem onClick={() => shared.actions.duplicate(ready)}>
      <Copy />
      Nhân bản {ready.length} kịch bản
    </MenuItem>
  );
}

function GroupPinItem({ ids, shared }: { ids: string[]; shared: SharedProps }) {
  const board = useBoard(shared.sessionId);
  const allPinned = ids.every((id) => board?.scripts.find((s) => s.id === id)?.pinned);
  return (
    <MenuItem onClick={() => shared.actions.pinMany(ids, !allPinned)}>
      {allPinned ? <PinOff /> : <Pin />}
      {allPinned ? `Bỏ ghim ${ids.length} kịch bản` : `Ghim ${ids.length} kịch bản`}
    </MenuItem>
  );
}

function useStageable(sessionId: string, ids: string[]): string[] {
  const board = useBoard(sessionId);
  const jobs = useVideoJobs(sessionId);
  const places = useSeriesPlaces(sessionId);
  if (!board || !jobs) return [];
  return ids.filter((id) => {
    const script = board.scripts.find((s) => s.id === id);
    return script && stagingOf(jobs.jobs.get(id), script, places).canStage;
  });
}

export const STAGING_LINK: Partial<Record<ScriptStaging["status"], string>> = {
  staging: "Đang dàn dựng",
  ready: "Đã dàn dựng",
  outdated: "Dàn dựng cũ",
  failed: "Lỗi dàn dựng",
};

export const STAGING_OPENS_VIDEO: ReadonlySet<ScriptStaging["status"]> = new Set([
  "ready",
  "outdated",
]);
