import type { Session } from "@shared/ipc";
import { useNavigate, useParams } from "@tanstack/react-router";
import { api } from "@/lib/api";
import { forgetVersionPicks } from "@/lib/board";
import { useDeleteWarning } from "@/lib/making-videos";
import { refreshWorkspace } from "@/lib/workspace";
import { ConfirmDialog } from "./confirm-dialog";

export function DeleteSessionDialog({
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
  const warning = useDeleteWarning(open, [session.id]);

  const remove = async () => {
    await api.invoke("session:delete", session.id);
    forgetVersionPicks(session.id);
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
      title={<>Xóa “{session.name}”?</>}
      action="Xóa"
      variant="destructive"
      onConfirm={remove}
    >
      <p className="leading-relaxed text-muted-foreground">
        Kịch bản và cuộc trò chuyện sẽ bị xóa. Tệp được chuyển vào Thùng rác của máy.
      </p>
      {warning && <p className="leading-relaxed text-muted-foreground">{warning}</p>}
    </ConfirmDialog>
  );
}
