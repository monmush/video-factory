import { RotateCw } from "lucide-react";
import { Page } from "./page";
import { Button } from "./ui/button";

export function LoadError({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <Page className="pt-0">
      <div className="flex items-center gap-2 pt-4">
        <span className="text-destructive-foreground">{error}</span>
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RotateCw />
          Thử lại
        </Button>
      </div>
    </Page>
  );
}
