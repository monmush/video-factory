import { daysUntilPacked } from "@shared/archive";
import { boardOrder } from "@shared/board";
import { availableFormat } from "@shared/formats";
import type { Series, Session } from "@shared/ipc";
import type { MaterialItem } from "@shared/material";
import { Link, useParams } from "@tanstack/react-router";
import { Ellipsis, LoaderCircle, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { ArchivedGroup } from "@/components/archived-group";
import { Composer } from "@/components/composer";
import { DeleteSeriesDialog } from "@/components/delete-series-dialog";
import { useProductMention } from "@/components/mention-picker";
import { NotesList } from "@/components/notes-list";
import { Page } from "@/components/page";
import { ProductChoiceChip } from "@/components/product-choice-chip";
import { SeriesMaterial } from "@/components/series-material";
import {
  SeriesNameField,
  type SeriesSaver,
  SeriesSettings,
  useSeriesSaver,
} from "@/components/series-settings";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { useCreateActions } from "@/lib/actions";
import { useBoard } from "@/lib/board";
import { useDraft } from "@/lib/drafts";
import { errorMessage } from "@/lib/errors";
import { useMaterial } from "@/lib/material";
import { onSeriesFocusRequest, takeSeriesFocus } from "@/lib/series-focus";
import { usePersistentChoice } from "@/lib/shell-state";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace";
import { NotFound } from "./not-found";

const VISIBLE_SESSIONS = 3;

export function SeriesPage() {
  const { seriesId } = useParams({ from: "/series/$seriesId" });
  return <SeriesView key={seriesId} seriesId={seriesId} />;
}

function SeriesView({ seriesId }: { seriesId: string }) {
  const workspace = useWorkspace();
  const { createSession } = useCreateActions();
  const [request, setRequest, clearRequest] = useDraft(`series-request:${seriesId}`, "");
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(
    () =>
      onSeriesFocusRequest(() => {
        if (!takeSeriesFocus(seriesId)) return;
        requestAnimationFrame(() => input.current?.focus());
      }),
    [seriesId],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [caret, setCaret] = useState(0);
  const saver = useSeriesSaver(seriesId);
  const series = workspace.series.find((s) => s.id === seriesId);
  const material = useMaterial(seriesId);
  const [tab, setTab] = usePersistentChoice(`series-tab:${seriesId}`, SERIES_TABS, "settings");
  const mention = useProductMention({
    text: request,
    caret,
    onText: (next, at) => {
      setRequest(next);
      setCaret(at);
    },
    input,
    seriesProductIds: series?.productIds ?? [],
  });
  if (!series) return <NotFound />;

  const format = availableFormat(series.format);
  const sessions = workspace.sessions
    .filter((s) => s.seriesId === series.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const start = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await createSession(series.id, request);
      clearRequest();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page className="@container flex min-h-full max-w-6xl flex-col pb-0">
      <div className="mb-6 flex items-center gap-2">
        <SeriesNameField series={series} save={saver.save} />
        {format && <span className="shrink-0 text-xs text-muted-foreground">{format.title}</span>}
        <Menu>
          <MenuTrigger
            render={<Button variant="ghost-muted" size="icon" aria-label="Tùy chọn series" />}
          >
            <Ellipsis />
          </MenuTrigger>
          <MenuPopup>
            <MenuItem destructive onClick={() => setDeleting(true)}>
              <Trash2 />
              Xóa
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>

      <RecentSessions seriesId={series.id} sessions={sessions} />

      <SeriesSections series={series} saver={saver} material={material} tab={tab} onTab={setTab} />

      <div className="pointer-events-none sticky bottom-0 z-10 mt-auto bg-linear-to-t from-background from-60% to-transparent pt-8 pb-4">
        <div className="pointer-events-auto relative mx-auto w-full max-w-3xl">
          <Composer
            textareaRef={input}
            onCaret={setCaret}
            onTextKeyDown={mention.keys}
            value={request}
            onChange={setRequest}
            onSubmit={start}
            busy={busy}
            rows={1}
            autoFocus
            placeholder="Hôm nay làm video gì? Ví dụ: 5 video về sự kiên nhẫn"
            submitLabel="Tạo video"
            className="shadow-lg/5"
          >
            <ProductChoiceChip series={series} onError={setError} />
          </Composer>
          {mention.popup("inset-x-0")}
          {error && <p className="mt-2 px-1 text-destructive-foreground">{error}</p>}
        </div>
      </div>

      <DeleteSeriesDialog series={series} open={deleting} onOpenChange={setDeleting} />
    </Page>
  );
}

const SERIES_TABS = ["settings", "notes", "material"] as const;

type SeriesTab = (typeof SERIES_TABS)[number];

function SeriesSections({
  series,
  saver,
  material,
  tab,
  onTab,
}: {
  series: Series;
  saver: SeriesSaver;
  material: MaterialItem[];
  tab: SeriesTab;
  onTab: (tab: SeriesTab) => void;
}) {
  const notes = series.notes ?? [];
  return (
    <Tabs value={tab} onValueChange={(value: SeriesTab) => onTab(value)}>
      <TabsList activateOnFocus className="mb-6">
        <TabsTab value="settings">Cài đặt</TabsTab>
        <TabsTab value="notes" className="gap-1.5">
          Ghi nhớ
          {notes.length > 0 && <span className="text-muted-foreground">{notes.length}</span>}
        </TabsTab>
        <TabsTab value="material">Tư liệu</TabsTab>
      </TabsList>
      <TabsPanel value="settings" keepMounted>
        <SeriesSettings series={series} saver={saver} />
      </TabsPanel>
      <TabsPanel value="notes" keepMounted>
        {notes.length > 0 ? (
          <div className="-mx-3">
            <NotesList notes={notes} />
          </div>
        ) : (
          <p className="text-muted-foreground">Chưa có ghi nhớ.</p>
        )}
      </TabsPanel>
      <TabsPanel value="material">
        {material.length > 0 ? (
          <div className="-mx-3">
            <SeriesMaterial series={series} items={material} />
          </div>
        ) : (
          <p className="text-muted-foreground">Chưa có tư liệu.</p>
        )}
      </TabsPanel>
    </Tabs>
  );
}

function RecentSessions({ seriesId, sessions: all }: { seriesId: string; sessions: Session[] }) {
  const headingId = useId();
  const [showAll, setShowAll] = useState(false);
  if (all.length === 0) return null;
  const sessions = all.filter((s) => !s.archivedAt);
  const archived = all.filter((s) => s.archivedAt);
  const visible = showAll ? sessions : sessions.slice(0, VISIBLE_SESSIONS);
  const hasMore = sessions.length > VISIBLE_SESSIONS || archived.length > 0;
  return (
    <section aria-labelledby={headingId} className="mb-8">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h2 id={headingId} className="text-xs font-medium">
          Gần đây
        </h2>
        {hasMore && (
          <button
            type="button"
            aria-expanded={showAll}
            className="cursor-pointer rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setShowAll(!showAll)}
          >
            {showAll ? "Thu gọn" : `Xem tất cả ${all.length}`}
          </button>
        )}
      </div>
      <div className="-mx-3 flex flex-col">
        {visible.map((session, i) => (
          <SessionRow
            key={session.id}
            session={session}
            showDate={dayLabel(visible[i - 1]?.createdAt) !== dayLabel(session.createdAt)}
          />
        ))}
        {showAll && archived.length > 0 && (
          <ArchivedGroup
            storageKey={`archived-open:${seriesId}`}
            className="px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            {archived.map((session, i) => (
              <SessionRow
                key={session.id}
                session={session}
                showDate={dayLabel(archived[i - 1]?.createdAt) !== dayLabel(session.createdAt)}
              />
            ))}
          </ArchivedGroup>
        )}
      </div>
    </section>
  );
}

function SessionRow({ session, showDate }: { session: Session; showDate: boolean }) {
  const board = useBoard(session.id);
  const scripts = board ? boardOrder(board.scripts) : [];
  const titles = scripts.map((s) => s.title).filter(Boolean);
  const writing = scripts.some((s) => s.status === "writing");
  const failed = scripts.filter((s) => s.status === "failed").length;
  const ready = scripts.length - failed;
  const needsYou = !session.archivedAt && !session.approvedAt && !writing && ready > 0;
  const daysLeft = daysUntilPacked(session, Date.now());

  let state: ReactNode = null;
  if (daysLeft) state = `còn ${daysLeft} ngày`;
  else if (writing)
    state = (
      <>
        <LoaderCircle className="size-3.5 animate-spin" />
        Đang viết
      </>
    );
  else if (session.approvedAt && ready > 0) state = `Đã duyệt ${ready} kịch bản`;
  else if (ready > 0)
    state = (
      <>
        <span className="size-1.5 rounded-full bg-foreground" />
        Duyệt {ready} kịch bản
      </>
    );

  return (
    <Link
      to="/sessions/$sessionId"
      params={{ sessionId: session.id }}
      className="grid grid-cols-[5rem_minmax(0,1fr)_auto] items-baseline gap-x-3 rounded-lg px-3 py-1.5 hover:bg-accent"
    >
      <span className="text-xs text-muted-foreground">
        {showDate && dayLabel(session.createdAt)}
      </span>
      <span className={cn("truncate", needsYou && "font-medium")}>
        {titles.length > 0 ? titles.join(" · ") : session.request || session.name}
      </span>
      <span
        className={cn(
          "flex items-center gap-1.5 text-xs whitespace-nowrap",
          needsYou ? "font-medium" : "text-muted-foreground",
        )}
      >
        {state}
        {failed > 0 && <span className="text-destructive-foreground">· {failed} lỗi</span>}
      </span>
    </Link>
  );
}

const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

function dayLabel(iso: string | undefined) {
  if (!iso) return "";
  const date = new Date(iso);
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(date)) / 86_400_000);
  if (days === 0) return "Hôm nay";
  if (days === 1) return "Hôm qua";
  const dm = `${date.getDate()}/${date.getMonth() + 1}`;
  if (date.getFullYear() !== new Date().getFullYear()) return `${dm}/${date.getFullYear() % 100}`;
  return `${WEEKDAYS[date.getDay()]} ${dm}`;
}
