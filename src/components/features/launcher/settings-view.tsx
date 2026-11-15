import { useEffect, useState, type ReactNode } from "react";
import { FolderOpen, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Chip } from "@/components/ui/common/chip";
import { useLauncher } from "./provider";
import { Avatar, LogoutButton, updateText } from "./shell";
import { gameVersion, t, type Settings } from "./lib";

function Card({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-border bg-background-muted rounded-2xl border p-6">
      <div className="flex items-start justify-between gap-4">
        <h2 className="text-foreground-intense text-lg font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const ghost = "hm-btn hm-btn-quiet !min-h-10 !rounded-xl !px-4 !text-sm disabled:cursor-not-allowed disabled:opacity-45";

/** Settings: the ETS2 installation, the launcher updates, the account. (Support is not here: the game's own settings cover it.) */
export function SettingsView() {
  const { launcher, me, call } = useLauncher();
  const game = launcher?.game;
  const busy = Boolean(launcher?.busy);

  const badge = !launcher ? { tone: "neutral", text: "…" } : !game ? { tone: "warning", text: t("badgeNotFound") } : { tone: "success", text: t("badgeDetected") };

  return (
    <section className="h-full overflow-y-auto px-10 py-8">
      <div className="mx-auto grid max-w-3xl gap-5">
        <header>
          <p className="hm-eyebrow">Settings</p>
          <h1 className="hm-title text-3xl">Your installation</h1>
        </header>

        <Card title="Euro Truck Simulator 2" aside={<Chip tone={badge.tone}>{badge.text}</Chip>}>
          <p className="text-foreground-muted mt-1 text-sm">{game ? t("setVersion", gameVersion(game.version) || t("versionUnknown")) : t("noInstall")}</p>
          <p className="bg-background text-foreground-subtle mt-3 truncate rounded-xl px-4 py-2.5 font-mono text-xs select-text">{game?.root || t("noFolder")}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={ghost} disabled={busy} onClick={() => call("detect")}>
              <RefreshCw className="size-4" aria-hidden /> Scan
            </button>
            <button type="button" className={ghost} disabled={busy} onClick={() => call("chooseGame")}>
              <FolderOpen className="size-4" aria-hidden /> Choose folder
            </button>
          </div>
        </Card>

        <Card title="Launcher">
          <p className="text-foreground-muted mt-1 text-sm">{t("updVersion", launcher?.launcher?.version ?? "—")}</p>
          <p className="text-foreground-muted mt-2 text-sm">{updateText(null)}</p>
        </Card>

        <ServersCard />

        <Card title="Account">
          <div className="mt-3 flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-4">
              <Avatar name={me?.user.name ?? ""} src={me?.user.avatar} size="lg" />
              <div className="min-w-0">
                <p className="hm-eyebrow !text-[0.62rem]">In-game name</p>
                <p className="text-foreground-intense truncate text-xl font-semibold">{me?.user.gameName ?? "…"}</p>
                <p className="text-foreground-muted text-sm">{me?.user.signedIn ? "Signed in with Steam" : "Not signed in."}</p>
              </div>
            </div>
            <div className="w-36 shrink-0">
              <LogoutButton className="border-border-strong border" />
            </div>
          </div>
          <p className="text-foreground-subtle mt-4 text-xs">Your in-game name comes from your Steam profile. Nothing to type or import.</p>
        </Card>
      </div>
    </section>
  );
}

/** The servers of the list: added by address, read straight from their /health and /players. */
function ServersCard() {
  const { toast, bridge } = useLauncher();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [address, setAddress] = useState("");
  const [name, setName] = useState("");

  useEffect(() => {
    bridge?.getSettings().then(setSettings).catch(() => {});
  }, [bridge]);

  const save = async (extraServers: Settings["extraServers"], done: string) => {
    try {
      setSettings(await bridge!.saveSettings({ extraServers }));
      toast(done, "ok");
    } catch (error) {
      toast(String((error as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ""), "error");
    }
  };

  const input = "border-border bg-background focus:border-primary h-10 w-full rounded-xl border px-3 text-sm outline-none select-text";
  return (
    <Card title="Servers">
      <p className="text-foreground-muted mt-1 text-sm">There is no central list: add the address of each server you play on. The launcher reads its public description (name, state, game version, players); you join it with your Steam name.</p>
      <ul className="mt-4 grid gap-2">
        {settings?.extraServers.map((item) => (
          <li key={item.address} className="border-border bg-background flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm">
            <span className="min-w-0 truncate">{item.name ? `${item.name} · ` : ""}<span className="text-foreground-subtle font-mono text-xs">{item.address}</span></span>
            <button type="button" aria-label="Remove" className="text-foreground-subtle hover:text-error" onClick={() => save(settings.extraServers.filter((entry) => entry.address !== item.address), "Server removed.")}>
              <Trash2 className="size-4" aria-hidden />
            </button>
          </li>
        ))}
        {settings && settings.extraServers.length === 0 && <li className="text-foreground-subtle text-sm">No server yet.</li>}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <input className={`${input} sm:flex-1`} value={address} onChange={(event) => setAddress(event.target.value)} placeholder="https://my-server.example.com" aria-label="Server address" spellCheck={false} />
        <input className={`${input} sm:w-44`} value={name} onChange={(event) => setName(event.target.value)} placeholder="Name (optional)" aria-label="Server name" maxLength={40} />
        <button type="button" className={ghost} disabled={!settings || !address.trim()} onClick={async () => { await save([...(settings?.extraServers ?? []), { address, name }], "Server added."); setAddress(""); setName(""); }}>
          <Plus className="size-4" aria-hidden /> Add
        </button>
      </div>
    </Card>
  );
}
