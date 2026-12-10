import type { DevProfile, DevProfiles } from "@shared/ipc";
import { useState } from "react";
import { api } from "@/lib/api";
import { ConfirmDialog } from "./confirm-dialog";

export function DeleteProfileDialog({
  profile,
  onOpenChange,
  onDeleted,
}: {
  profile: DevProfile | null;
  onOpenChange: (open: boolean) => void;
  onDeleted: (profiles: DevProfiles | null) => void;
}) {
  const [shown, setShown] = useState(profile);
  if (profile && profile !== shown) setShown(profile);

  const remove = async () => {
    if (!shown) return;
    onDeleted(await api.invoke("dev:delete-profile", shown.id));
    onOpenChange(false);
  };

  return (
    <ConfirmDialog
      open={profile !== null}
      onOpenChange={onOpenChange}
      title={<>Xóa hồ sơ “{shown?.name}”?</>}
      action="Xóa"
      variant="destructive"
      onConfirm={remove}
    >
      <p className="leading-relaxed text-muted-foreground">
        Toàn bộ dữ liệu của hồ sơ này sẽ bị xóa.
      </p>
    </ConfirmDialog>
  );
}
