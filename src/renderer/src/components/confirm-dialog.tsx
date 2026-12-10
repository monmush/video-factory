import { type ReactNode, useState } from "react";
import { errorMessage } from "@/lib/errors";
import { Button } from "./ui/button";
import { Dialog, DialogClose, DialogFooter, DialogPopup, DialogTitle } from "./ui/dialog";

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  children,
  action,
  variant = "default",
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  children: ReactNode;
  action: string;
  variant?: "default" | "destructive";
  onConfirm: () => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setError(null);
  }

  const confirm = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await onConfirm();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-md" showCloseButton={false}>
        <div className="flex flex-col gap-2 p-5">
          <DialogTitle>{title}</DialogTitle>
          {children}
          {error && <p className="text-destructive-foreground">{error}</p>}
        </div>
        <DialogFooter className="justify-end">
          <DialogClose render={<Button variant="ghost" />}>Hủy</DialogClose>
          <Button variant={variant} disabled={busy} onClick={confirm}>
            {action}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
