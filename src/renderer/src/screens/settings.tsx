import { formatCost } from "@shared/credits";
import { formatBytes } from "@shared/disk-room";
import type {
  AgentSpending,
  AiStatus,
  AppInfo,
  ClaudeCodeStatus,
  DataCopyProgress,
  DevProfile,
  DevProfiles,
  ImportOutcome,
  ProductKeyStatus,
  StorageUsage,
  ThemePreference,
} from "@shared/ipc";
import { LoaderCircle, Trash2 } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { DeleteProfileDialog } from "@/components/delete-profile-dialog";
import { NotesList } from "@/components/notes-list";
import { Page } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { useClaudeInstall } from "@/lib/claude-setup";
import { useTheme } from "@/lib/theme";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace";
import { setWowMode, useWowMode } from "@/lib/wow-mode";

const THEMES: { value: ThemePreference; label: string }[] = [
  { value: "light", label: "Sáng" },
  { value: "dark", label: "Tối" },
  { value: "system", label: "Theo hệ thống" },
];

export function SettingsPage() {
  const { preference, setPreference } = useTheme();
  const wowMode = useWowMode();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const notes = useWorkspace().notes ?? [];
  const { run } = useAction();
  const devFeatures = info?.devFeatures === true;

  useEffect(() => {
    void run(async () => setInfo(await api.invoke("app:info")));
  }, [run]);

  return (
    <Page className="max-w-2xl">
      <Tabs defaultValue="general">
        <h1 className="mb-4 text-2xl font-semibold">Cài đặt</h1>
        <TabsList className="mb-8">
          <TabsTab value="general">Chung</TabsTab>
          <TabsTab value="system">Hệ thống</TabsTab>
          {devFeatures && <TabsTab value="developer">Nhà phát triển</TabsTab>}
        </TabsList>

        <TabsPanel value="general">
          <Section title="Giao diện">
            <fieldset className="inline-flex rounded-lg border p-0.5">
              <legend className="sr-only">Giao diện</legend>
              {THEMES.map((theme) => (
                <button
                  key={theme.value}
                  type="button"
                  aria-pressed={preference === theme.value}
                  onClick={() => setPreference(theme.value)}
                  className={cn(
                    "rounded-md px-3 py-1 text-muted-foreground",
                    preference === theme.value && "bg-accent text-foreground",
                  )}
                >
                  {theme.label}
                </button>
              ))}
            </fieldset>
          </Section>

          <ProductKeySection />

          <TextAiSection />

          <ClaudeDesktopSection />

          {notes.length > 0 && (
            <Section title="Ghi nhớ cho mọi series">
              <div className="-mx-3">
                <NotesList notes={notes} />
              </div>
            </Section>
          )}

          <ShareSetupSection />

          <Section title="Tính năng thử nghiệm">
            <Checkbox checked={wowMode} onChange={(e) => setWowMode(e.target.checked)}>
              Chế độ wow
            </Checkbox>
          </Section>
        </TabsPanel>

        <TabsPanel value="system">
          <ProblemReportSection />

          <ActivityExportSection />

          <StorageSection />

          {info && (
            <Section title="Dữ liệu">
              <div className="flex items-center gap-3">
                <code
                  className="min-w-0 flex-1 truncate text-xs text-muted-foreground"
                  data-selectable
                >
                  {info.dataDir}
                </code>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => run(() => api.invoke("app:open-data-dir"))}
                >
                  Mở thư mục
                </Button>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">Phiên bản {info.version}</p>
            </Section>
          )}
        </TabsPanel>

        {devFeatures && (
          <TabsPanel value="developer">
            <ProviderModeSection />

            <DevProfilesSection />
          </TabsPanel>
        )}
      </Tabs>
    </Page>
  );
}

function ProviderModeSection() {
  const [status, setStatus] = useState<ProductKeyStatus | null>(null);
  const { error, run } = useAction();

  useEffect(() => {
    void run(async () => setStatus(await api.invoke("product-key:status")));
  }, [run]);

  return (
    <Section title="Chế độ">
      {status && (
        <p className="text-muted-foreground">
          {status.mode === "fixture"
            ? "Chế độ thử: dùng kết quả mẫu, không gọi API trả phí."
            : "Gọi API thật: mỗi lần tạo có thể tốn phí."}
        </p>
      )}
      {error && <p className="text-xs text-destructive-foreground">{error}</p>}
    </Section>
  );
}

function importOutcome(added: { series: number; assets: number; skipped: number }): string {
  if (added.series === 0 && added.assets === 0) return "Mọi thứ trong tệp đã có sẵn.";
  const kept = added.skipped > 0 ? ` ${added.skipped} mục đã có, giữ nguyên.` : "";
  return `Đã thêm ${added.series} series, ${added.assets} mục thư viện.${kept}`;
}

const SAVED_TO_DOWNLOADS = "Đã lưu vào thư mục Tải về.";

function importOutcomeText(outcome: ImportOutcome): string {
  return outcome.kind === "data-copy" ? "Đang mở lại…" : importOutcome(outcome);
}

function progressText(progress: DataCopyProgress): string {
  return `${progress.action === "export" ? "Đang xuất" : "Đang mở"} ${progress.percent}%`;
}

function ShareSetupSection() {
  const ws = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [copyBytes, setCopyBytes] = useState<number | null>(null);
  const [progress, setProgress] = useState<DataCopyProgress | null>(null);
  const { error, run } = useAction();
  const empty = ws.series.length === 0 && ws.assets.length === 0;

  useEffect(() => api.on("data-copy:progress", setProgress), []);
  useEffect(() => {
    api
      .invoke("data-copy:size")
      .then((size) => setCopyBytes(size.bytes))
      .catch(() => setCopyBytes(null));
  }, []);

  const act = async (action: () => Promise<string | null>) => {
    setBusy(true);
    setOutcome(null);
    setProgress(null);
    await run(async () => setOutcome(await action()));
    setBusy(false);
  };
  const exportSetup = () =>
    act(async () => {
      await api.invoke("setup:export");
      return SAVED_TO_DOWNLOADS;
    });
  const exportEverything = () =>
    act(async () => {
      await api.invoke("data-copy:export");
      return SAVED_TO_DOWNLOADS;
    });
  const importFile = () =>
    act(async () => {
      const imported = await api.invoke("setup:import");
      return imported ? importOutcomeText(imported) : null;
    });

  return (
    <Section title="Chia sẻ thiết lập">
      <div className="flex gap-2">
        <Menu>
          <MenuTrigger render={<Button variant="outline" size="sm" disabled={busy} />}>
            Xuất
          </MenuTrigger>
          <MenuPopup align="start">
            <MenuItem disabled={empty} onClick={() => void exportSetup()}>
              Series và thư viện
            </MenuItem>
            <MenuItem onClick={() => void exportEverything()}>
              Toàn bộ dữ liệu
              {copyBytes !== null && (
                <span className="ml-auto pl-4 text-muted-foreground">{formatBytes(copyBytes)}</span>
              )}
            </MenuItem>
          </MenuPopup>
        </Menu>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void importFile()}>
          Nhập
        </Button>
      </div>
      {busy && progress && (
        <p className="mt-2 text-xs text-muted-foreground tabular-nums">{progressText(progress)}</p>
      )}
      {!busy && outcome && <p className="mt-2 text-xs text-muted-foreground">{outcome}</p>}
      {error && <p className="mt-2 text-xs text-destructive-foreground">{error}</p>}
    </Section>
  );
}

function ClaudeDesktopSection() {
  const [opening, setOpening] = useState(false);
  const { error, run } = useAction();

  const connect = async () => {
    setOpening(true);
    await run(() => api.invoke("agent:connect-claude"));
    setOpening(false);
  };

  return (
    <Section title="Claude Desktop">
      <Button variant="outline" size="sm" disabled={opening} onClick={() => void connect()}>
        Kết nối với Claude
      </Button>
      <AgentDailyLimit />
      {error && <p className="mt-2 text-xs text-destructive-foreground">{error}</p>}
    </Section>
  );
}

const usdField = (usd: number) => String(Math.round(usd * 100) / 100);

function AgentDailyLimit() {
  const [spending, setSpending] = useState<AgentSpending | null>(null);
  const [draft, setDraft] = useState("");
  const { error, run } = useAction();

  useEffect(() => {
    void run(async () => {
      const read = await api.invoke("agent:spending");
      setSpending(read);
      setDraft(usdField(read.limitUsd));
    });
  }, [run]);

  const save = () => {
    const limitUsd = Number(draft.replace(",", "."));
    if (!spending || !Number.isFinite(limitUsd) || limitUsd < 0) {
      if (spending) setDraft(usdField(spending.limitUsd));
      return;
    }
    if (limitUsd === spending.limitUsd) return;
    void run(async () => {
      const saved = await api.invoke("agent:set-daily-limit", limitUsd);
      setSpending(saved);
      setDraft(usdField(saved.limitUsd));
    });
  };

  const startOver = () =>
    void run(async () => setSpending(await api.invoke("agent:start-spending-over")));

  if (!spending) return null;
  return (
    <>
      <form
        className="mt-3 flex items-center gap-2 text-sm"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <label htmlFor="agent-daily-limit">Claude chi tối đa mỗi ngày $</label>
        <Input
          id="agent-daily-limit"
          size="sm"
          inputMode="decimal"
          className="w-20"
          value={draft}
          onValueChange={setDraft}
          onBlur={save}
        />
        {spending.spentUsd > 0 && (
          <span className="text-xs text-muted-foreground tabular-nums">
            hôm nay {formatCost(spending.spentUsd)}
          </span>
        )}
        {error && <span className="text-xs text-destructive-foreground">{error}</span>}
      </form>
      {spending.unreadable && (
        <div className="mt-2 flex items-center gap-2 text-xs text-destructive-foreground">
          Không đọc được số Claude đã chi hôm nay.
          <Button variant="outline" size="xs" onClick={startOver}>
            Tính lại từ $0
          </Button>
        </div>
      )}
    </>
  );
}

function ProblemReportSection() {
  const [creating, setCreating] = useState(false);
  const [saved, setSaved] = useState(false);
  const { error, run } = useAction();

  const create = async () => {
    setCreating(true);
    setSaved(false);
    setSaved(await run(() => api.invoke("app:problem-report")));
    setCreating(false);
  };

  return (
    <Section title="Báo lỗi">
      <Button variant="outline" size="sm" disabled={creating} onClick={() => void create()}>
        Tạo tệp báo lỗi
      </Button>
      {saved && <p className="mt-2 text-xs text-muted-foreground">Đã lưu vào thư mục Tải về.</p>}
      {error && <p className="mt-2 text-xs text-destructive-foreground">{error}</p>}
    </Section>
  );
}

function StorageSection() {
  const [usage, setUsage] = useState<StorageUsage | null>(null);

  useEffect(() => {
    let live = true;
    void api
      .invoke("storage:usage")
      .then((next) => live && setUsage(next))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  return (
    <Section title="Dung lượng">
      {usage && (
        <dl className="text-sm">
          <StorageRow label="Video" bytes={usage.videos} />
          <StorageRow label="Tư liệu" bytes={usage.material} />
          <StorageRow label="Thư viện" bytes={usage.library} />
          {usage.free !== null && (
            <StorageRow label="Còn trống trên máy" bytes={usage.free} apart />
          )}
        </dl>
      )}
    </Section>
  );
}

function StorageRow({ label, bytes, apart }: { label: string; bytes: number; apart?: boolean }) {
  return (
    <div
      className={cn(
        "flex items-center justify-between py-1",
        apart && "mt-2 border-t border-border pt-3",
      )}
    >
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{formatBytes(bytes)}</dd>
    </div>
  );
}

function ActivityExportSection() {
  const [exporting, setExporting] = useState(false);
  const [saved, setSaved] = useState(false);
  const { error, run } = useAction();

  const exportActivity = async () => {
    setExporting(true);
    setSaved(false);
    setSaved(await run(() => api.invoke("app:activity-export")));
    setExporting(false);
  };

  return (
    <Section title="Dữ liệu sử dụng">
      <p className="mb-3 text-xs text-muted-foreground">
        Gồm thao tác, yêu cầu, kịch bản, chi phí và lỗi. Không gồm ảnh hay video.
      </p>
      <Button
        variant="outline"
        size="sm"
        disabled={exporting}
        onClick={() => void exportActivity()}
      >
        Xuất dữ liệu sử dụng
      </Button>
      {saved && <p className="mt-2 text-xs text-muted-foreground">Đã lưu vào thư mục Tải về.</p>}
      {error && <p className="mt-2 text-xs text-destructive-foreground">{error}</p>}
    </Section>
  );
}

function DevProfilesSection() {
  const [state, setState] = useState<DevProfiles | null>(null);
  const [name, setName] = useState("");
  const [switching, setSwitching] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<DevProfile | null>(null);
  const { error, run } = useAction();

  useEffect(() => {
    void run(async () => setState(await api.invoke("dev:profiles")));
  }, [run]);

  if (!state) return null;

  const switchTo = async (id: string) => {
    setSwitching(id);
    if (!(await run(() => api.invoke("dev:switch-profile", id)))) setSwitching(null);
  };

  return (
    <Section title="Hồ sơ thử nghiệm">
      {state.fixed ? (
        <p className="text-muted-foreground">Thư mục dữ liệu do HYAN_DATA_DIR đặt.</p>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            {state.profiles.map((profile) => (
              <div key={profile.id} className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={profile.active}
                  disabled={profile.active || switching !== null}
                  onClick={() => void switchTo(profile.id)}
                  className={cn(
                    "flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-left disabled:cursor-default",
                    profile.active ? "border-ring bg-accent" : "hover:bg-accent/50",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{profile.name}</span>
                  {profile.active && (
                    <span className="text-xs text-muted-foreground">Đang dùng</span>
                  )}
                  {switching === profile.id && (
                    <LoaderCircle className="size-3.5 animate-spin text-muted-foreground" />
                  )}
                </button>
                {!profile.isDefault && !profile.active && (
                  <Button
                    variant="ghost-muted"
                    size="icon-sm"
                    aria-label={`Xóa ${profile.name}`}
                    title="Xóa"
                    disabled={switching !== null}
                    onClick={() => setDeleting(profile)}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
            ))}
          </div>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                setState(await api.invoke("dev:create-profile", name));
                setName("");
              });
            }}
          >
            <Input placeholder="Tên hồ sơ" value={name} onValueChange={setName} />
            <Button type="submit" variant="outline" disabled={!name.trim() || switching !== null}>
              Tạo
            </Button>
          </form>
        </>
      )}
      {error && <p className="mt-2 text-xs text-destructive-foreground">{error}</p>}
      <DeleteProfileDialog
        profile={deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        onDeleted={setState}
      />
    </Section>
  );
}

function TextAiSection() {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const { error, run } = useAction();
  const installer = useClaudeInstall(
    useCallback(
      (claudeCode: ClaudeCodeStatus) =>
        setStatus((current) => current && { ...current, claudeCode }),
      [],
    ),
  );

  const refresh = useCallback(async () => {
    setChecking(true);
    await run(async () => setStatus(await api.invoke("ai:status")));
    setChecking(false);
  }, [run]);
  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  const errorLine = error && <p className="mt-2 text-xs text-destructive-foreground">{error}</p>;
  if (!status) {
    if (!error) return null;
    return (
      <Section title="AI viết văn bản">
        <Button variant="ghost-muted" size="sm" onClick={refresh} disabled={checking}>
          {checking ? "Đang kiểm tra…" : "Kiểm tra lại"}
        </Button>
        {errorLine}
      </Section>
    );
  }
  const cc = status.claudeCode;
  const ccReady = cc.installed && cc.loggedIn;
  const account = cc.account ?? "Đã đăng nhập Claude";
  const claudeState = ccReady
    ? cc.plan
      ? `${account} (gói ${cc.plan.charAt(0).toUpperCase()}${cc.plan.slice(1)})`
      : account
    : cc.installed
      ? "Claude Code đã cài nhưng chưa đăng nhập."
      : "Chưa cài Claude Code trên máy này.";

  return (
    <Section title="AI viết văn bản">
      <p className="text-muted-foreground" data-selectable>
        {claudeState}
      </p>
      <div className="mt-2 flex gap-1.5">
        {!ccReady &&
          (cc.installed ? (
            <Button
              size="sm"
              onClick={() => void run(() => api.invoke("ai:open-terminal", "login"))}
            >
              Đăng nhập Claude
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={installer.installing}
              onClick={() => void installer.install()}
            >
              {installer.installing && <LoaderCircle className="animate-spin" />}
              {installer.installing ? "Đang cài…" : "Cài Claude"}
            </Button>
          ))}
        {!cc.installed && installer.error && (
          <Button variant="outline" size="sm" onClick={installer.openTerminal}>
            Mở Terminal để cài
          </Button>
        )}
        {ccReady && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void run(() => api.invoke("ai:open-terminal", "switch"))}
          >
            Đổi tài khoản
          </Button>
        )}
        <Button variant="ghost-muted" size="sm" onClick={refresh} disabled={checking}>
          {checking ? "Đang kiểm tra…" : "Kiểm tra lại"}
        </Button>
      </div>
      {!cc.installed && installer.error && (
        <p className="mt-2 text-xs text-destructive-foreground">{installer.error}</p>
      )}
      {errorLine}
    </Section>
  );
}

function ProductKeySection() {
  const [status, setStatus] = useState<ProductKeyStatus | null>(null);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const { error: loadError, run } = useAction();

  const load = useCallback(
    () => run(async () => setStatus(await api.invoke("product-key:status"))),
    [run],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const close = () => {
    setEditing(false);
    setValue("");
    setSaveError(null);
  };
  const save = async () => {
    setSaving(true);
    setSaveError(null);
    await run(async () => {
      const saved = await api.invoke("product-key:save", value);
      if (!saved.ok) {
        setSaveError(saved.error);
        return;
      }
      setStatus(saved.status);
      close();
    });
    setSaving(false);
  };

  return (
    <Section title="Mã sản phẩm">
      {loadError && !status && (
        <div className="flex items-center gap-2">
          <span className="text-xs text-destructive-foreground">{loadError}</span>
          <Button variant="ghost-muted" size="sm" onClick={load}>
            Thử lại
          </Button>
        </div>
      )}
      {status && (
        <div className="rounded-lg border px-4 py-3">
          <div className="flex items-center gap-3">
            <span className={cn("flex-1 tabular-nums", !status.tail && "text-muted-foreground")}>
              {status.tail ?? "Chưa nhập"}
            </span>
            {status.source !== "env" && !editing && (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                {status.present ? "Đổi mã" : "Nhập mã"}
              </Button>
            )}
          </div>
          {editing && status.source !== "env" && (
            <form
              className="mt-3 flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <Input
                type="password"
                placeholder="Dán mã sản phẩm"
                value={value}
                onValueChange={setValue}
                autoComplete="off"
                autoFocus
              />
              <Button type="submit" variant="outline" disabled={saving || !value.trim()}>
                {saving && <LoaderCircle className="animate-spin" />}
                Lưu
              </Button>
              <Button type="button" variant="ghost-muted" disabled={saving} onClick={close}>
                Hủy
              </Button>
            </form>
          )}
          {(saveError ?? loadError) && (
            <p className="mt-2 text-xs text-destructive-foreground">{saveError ?? loadError}</p>
          )}
        </div>
      )}
    </Section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-10">
      <h2 className="mb-3 font-semibold">{title}</h2>
      {children}
    </section>
  );
}
