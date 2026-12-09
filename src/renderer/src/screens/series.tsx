import { daysUntilPacked } from "@shared/archive";
import { boardOrder } from "@shared/board";
import { availableFormat } from "@shared/formats";
import type { Session } from "@shared/ipc";
import { Link, useParams } from "@tanstack/react-router";
import { Ellipsis, LoaderCircle, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ArchivedGroup } from "@/components/archived-group";
import { Composer } from "@/components/composer";
import { DeleteSeriesDialog } from "@/components/delete-series-dialog";
import { useProductMention } from "@/components/mention-picker";
import { NotesList } from "@/components/notes-list";
import { Page } from "@/components/page";
import { ProductChoiceChip } from "@/components/product-choice-chip";
import { SeriesMaterial } from "@/components/series-material";
import { SeriesNameField, SeriesSettings, useSeriesSaver } from "@/components/series-settings";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { useCreateActions } from "@/lib/actions";
import { useBoard } from "@/lib/board";
import { useDraft } from "@/lib/drafts";
import { errorMessage } from "@/lib/errors";
import { useMaterial } from "@/lib/material";
import { onSeriesFocusRequest, takeSeriesFocus } from "@/lib/series-focus";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace";
import { NotFound } from "./not-found";

const VISIBLE_SESSIONS = 8;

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
  const hasMaterial = material.length > 0;
  const [chosenTab, setTab] = useDraft<SeriesTab>(`series-tab:${seriesId}`, "recent");
  const tab = hasMaterial ? chosenTab : "recent";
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
    <Page className="@container max-w-6xl">
      <div className="mb-5 flex items-center gap-2">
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

      <div className="grid grid-cols-1 gap-y-8 @4xl:grid-cols-[minmax(0,1fr)_24rem] @4xl:grid-rows-[auto_1fr] @4xl:gap-x-10">
        <div className="min-w-0 @4xl:col-start-1 @4xl:row-start-1">
          <div className="relative">
            <Composer
              textareaRef={input}
              onCaret={setCaret}
              onTextKeyDown={mention.keys}
              value={request}
              onChange={setRequest}
              onSubmit={start}
              busy={busy}
              rows={2}
              autoFocus
              placeholder="Hôm nay làm video gì? Ví dụ: 5 video về sự kiên nhẫn"
              submitLabel="Tạo video"
            >
              <ProductChoiceChip series={series} onError={setError} />
            </Composer>
            {mention.popup("inset-x-0", true)}
          </div>
          {error && <p className="mt-2 px-1 text-destructive-foreground">{error}</p>}
        </div>

        <div className="min-w-0 @4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1">
          <SeriesSettings series={series} saver={saver} />
        </div>

        <div className="flex min-w-0 flex-col gap-8 empty:hidden @4xl:col-start-1 @4xl:row-start-2">
          {hasMaterial && (
            <section>
              <SeriesTabs seriesId={series.id} tab={tab} onTab={setTab} />
              <div
                role="tabpanel"
                id={`${seriesId}-${tab}`}
                aria-labelledby={`${seriesId}-${tab}-tab`}
              >
                {tab === "recent" ? (
                  <RecentSessions seriesId={series.id} sessions={sessions} />
                ) : (
                  <SeriesMaterial series={series} items={material} />
                )}
              </div>
            </section>
          )}

          {!hasMaterial && sessions.length > 0 && (
            <section>
              <h2 className="mb-1 px-3 font-semibold">Gần đây</h2>
              <RecentSessions seriesId={series.id} sessions={sessions} />
            </section>
          )}

          {tab === "recent" && series.notes?.length ? (
            <section>
              <h2 className="mb-1 px-3 font-semibold">Ghi nhớ</h2>
              <NotesList notes={series.notes} />
            </section>
          ) : null}
        </div>
      </div>

      <DeleteSeriesDialog series={series} open={deleting} onOpenChange={setDeleting} />
    </Page>
  );
}

type SeriesTab = "recent" | "material";

const SERIES_TABS: { id: SeriesTab; label: string }[] = [
  { id: "recent", label: "Gần đây" },
  { id: "material", label: "Tư liệu" },
];

function SeriesTabs({
  seriesId,
  tab,
  onTab,
}: {
  seriesId: string;
  tab: SeriesTab;
  onTab: (tab: SeriesTab) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const switchTab = () => {
    const other: SeriesTab = tab === "recent" ? "material" : "recent";
    onTab(other);
    list.current
      ?.querySelector<HTMLButtonElement>(`#${CSS.escape(`${seriesId}-${other}-tab`)}`)
      ?.focus();
  };
  return (
    <div
      ref={list}
      role="tablist"
      className="mb-1 flex gap-4 px-3"
      onKeyDown={(e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        switchTab();
        e.preventDefault();
      }}
    >
      {SERIES_TABS.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`${seriesId}-${id}-tab`}
          aria-selected={tab === id}
          aria-controls={`${seriesId}-${id}`}
          tabIndex={tab === id ? 0 : -1}
          className={cn(
            "cursor-pointer rounded-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring",
            tab === id ? "text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
          onClick={() => onTab(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function RecentSessions({ seriesId, sessions: all }: { seriesId: string; sessions: Session[] }) {
  const [showAll, setShowAll] = useState(false);
  const sessions = all.filter((s) => !s.archivedAt);
  const archived = all.filter((s) => s.archivedAt);
  const visible = showAll ? sessions : sessions.slice(0, VISIBLE_SESSIONS);
  return (
    <>
      {visible.map((session, i) => (
        <SessionRow
          key={session.id}
          session={session}
          showDate={dayLabel(visible[i - 1]?.createdAt) !== dayLabel(session.createdAt)}
        />
      ))}
      {sessions.length > VISIBLE_SESSIONS && (
        <button
          type="button"
          className="cursor-pointer px-3 py-2.5 text-muted-foreground hover:text-foreground"
          onClick={() => setShowAll(!showAll)}
        >
          {showAll ? "Thu gọn" : "Xem thêm"}
        </button>
      )}
      {archived.length > 0 && (
        <ArchivedGroup
          storageKey={`archived-open:${seriesId}`}
          className="px-3 py-2.5 text-muted-foreground hover:text-foreground"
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
    </>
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
  else if (session.approvedAt) state = `Đã duyệt ${ready} kịch bản`;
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
      className="grid grid-cols-[5rem_minmax(0,1fr)_auto] items-baseline gap-x-3 rounded-lg px-3 py-2.5 hover:bg-accent"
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
