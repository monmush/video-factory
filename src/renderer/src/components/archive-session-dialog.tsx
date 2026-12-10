import { ARCHIVE_DAYS } from "@shared/archive";
import type { Session } from "@shared/ipc";
import { useNavigate, useParams } from "@tanstack/react-router";
import { api } from "@/lib/api";
import { refreshWorkspace } from "@/lib/workspace";
import { ConfirmDialog } from "./confirm-dialog";

export function ArchiveSessionDialog({
  session,
  open,
  onOpenChange,
}: {
  session: Session;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as { sessionId?: string };

  const archive = async () => {
    await api.invoke("session:update", { id: session.id, archived: true });
    onOpenChange(false);
    if (params.sessionId === session.id) {
      await navigate({
        to: "/series/$seriesId",
        params: { seriesId: session.seriesId },
        replace: true,
      });
    }
    await refreshWorkspace();
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={<>Lưu trữ “{session.name}”?</>}
      action="Lưu trữ"
      onConfirm={archive}
    >
      <p className="leading-relaxed text-muted-foreground">
        Sau {ARCHIVE_DAYS} ngày, ảnh và clip của từng cảnh sẽ bị xóa khỏi máy. Video hoàn chỉnh,
        kịch bản và cuộc trò chuyện được giữ lại.
      </p>
    </ConfirmDialog>
  );
}
