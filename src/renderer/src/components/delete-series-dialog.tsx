import type { Series } from "@shared/ipc";
import { useNavigate, useParams } from "@tanstack/react-router";
import { api } from "@/lib/api";
import { useDeleteWarning } from "@/lib/making-videos";
import { forgetSeriesChoices } from "@/lib/shell-state";
import { refreshWorkspace, useWorkspace } from "@/lib/workspace";
import { ConfirmDialog } from "./confirm-dialog";

export function DeleteSeriesDialog({
  series,
  open,
  onOpenChange,
}: {
  series: Series;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const workspace = useWorkspace();
  const params = useParams({ strict: false }) as { seriesId?: string; sessionId?: string };
  const sessions = workspace.sessions.filter((s) => s.seriesId === series.id);
  const viewing = params.seriesId === series.id || sessions.some((s) => s.id === params.sessionId);
  const next = workspace.series.findLast((s) => s.id !== series.id);
  const warning = useDeleteWarning(
    open,
    sessions.map((s) => s.id),
  );

  const remove = async () => {
    await api.invoke("series:delete", series.id);
    forgetSeriesChoices(series.id);
    onOpenChange(false);
    if (viewing) {
      if (next) {
        await navigate({ to: "/series/$seriesId", params: { seriesId: next.id }, replace: true });
      } else await navigate({ to: "/", replace: true });
    }
    await refreshWorkspace();
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={<>Xóa “{series.name}”?</>}
      action="Xóa"
      variant="destructive"
      onConfirm={remove}
    >
      <p className="leading-relaxed text-muted-foreground">
        {sessions.length > 0
          ? `Series và ${sessions.length} lần tạo video trong đó sẽ bị xóa. Tệp video được chuyển vào Thùng rác của máy.`
          : "Series này sẽ bị xóa."}{" "}
        Nhân vật và sản phẩm trong thư viện vẫn giữ nguyên.
      </p>
      {warning && <p className="leading-relaxed text-muted-foreground">{warning}</p>}
    </ConfirmDialog>
  );
}
