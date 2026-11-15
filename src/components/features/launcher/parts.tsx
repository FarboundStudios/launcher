import { ServerName } from "./server-name";
import { Flag } from "./flag";
import { Link } from "@/router";
import { Loader2, Play, Server as ServerIcon, Signal, Users } from "lucide-react";
import { cx } from "@/components/ui/common/cx";
import { useLauncher } from "./provider";
import { useBase } from "./shell";
import { gameVersion, t, type Srv } from "./lib";

/** Pieces shared by Home and Servers. */

export function ServerAvatar({ server, className = "size-12" }: { server?: Pick<Srv, "avatar" | "patreon"> | null; className?: string }) {
  const accent = server?.patreon ? "ring-2 ring-[#DE8F34]/70" : "";
  return server?.avatar ? (
    <img src={server.avatar} alt="" loading="lazy" className={cx("shrink-0 rounded-xl object-cover", accent, className)} />
  ) : (
    <span className={cx("bg-background-strong text-foreground-subtle grid shrink-0 place-items-center rounded-xl", accent, className)}>
      <ServerIcon className="size-1/2" aria-hidden />
    </span>
  );
}

export function StatusDot({ tone }: { tone: "ok" | "bad" | "idle" | "busy" }) {
  return (
    <i
      aria-hidden
      className={cx(
        "inline-block size-2.5 shrink-0 rounded-full",
        tone === "ok" && "bg-success shadow-[0_0_10px_var(--success)]",
        tone === "bad" && "bg-error",
        tone === "idle" && "bg-foreground-subtle",
        tone === "busy" && "bg-warning animate-pulse",
      )}
    />
  );
}

/** The Play button with the reason it is disabled above it (a link to Settings, a retry, the beta programme…). */
export function PlayControls({ className }: { className?: string }) {
  const { model, play, retry, me } = useLauncher();
  const base = useBase();
  const hintTone = model.danger ? "text-error" : model.goto || model.retry ? "text-primary" : "text-foreground-muted";
  const hint = model.hint ? (
    model.goto ? (
      <Link href={`${base}/${model.goto}`} className={cx("hover:underline", hintTone)}>{model.hint}</Link>
    ) : model.retry ? (
      <button type="button" onClick={retry} className={cx("text-right hover:underline", hintTone)}>{model.hint}</button>
    ) : (
      <span className={hintTone}>{model.hint}</span>
    )
  ) : null;
  return (
    <div className={cx("flex w-64 shrink-0 flex-col items-end gap-2", className)}>
      <div aria-live="polite" className="flex min-h-5 flex-col items-end gap-1 text-right text-sm leading-tight">
        {hint}
        {model.beta && me && (
          <a href={me.config.betaUrl} target="_blank" rel="noopener" className="text-primary font-semibold hover:underline">
            Join the beta
          </a>
        )}
      </div>
      <button
        type="button"
        disabled={model.disabled}
        onClick={() => void play()}
        className="hm-btn !min-h-16 w-full !rounded-2xl !text-xl !font-semibold tracking-wide uppercase shadow-[0_0_30px_-8px_var(--primary)] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:translate-y-0 disabled:hover:brightness-100"
      >
        {model.busy ? <Loader2 className="size-6 animate-spin" aria-hidden /> : <Play className="size-6 fill-current" aria-hidden />}
        {model.label}
      </button>
    </div>
  );
}

export const versionOf = (s: Pick<Srv, "game" | "gameVersion">) => [s.game, gameVersion(s.gameVersion)].filter(Boolean).join(" ");
export const count = (s: Pick<Srv, "playerCount" | "maxPlayers">) => `${s.playerCount ?? "—"}/${s.maxPlayers ?? "—"}`;

/**
 * Bottom bar of Home and Servers: the selected server (name, state, players, ping) and Play.
 */
export function SelectedBar() {
  const { selected, selectedId, me, launcher, players, serversFailed, connected, handshaking, selecting } = useLauncher();
  const name = selected?.name ?? (selectedId && selectedId === me?.config.defaultServerId ? me.config.defaultServerName : serversFailed ? t("serversDown") : t("loading"));
  const busy = selecting || Boolean(launcher?.config?.connecting) || handshaking;
  const online = connected || (!busy && Boolean(selected?.online));
  const label = connected ? t("online") : busy ? t("connecting") : selected ? (selected.online ? t("online") : t("offline")) : serversFailed ? t("unavailable") : t("connecting");
  const net = launcher?.network;
  const total = players?.count ?? selected?.playerCount;
  const max = players?.maxPlayers ?? selected?.maxPlayers;
  return (
    <div className="border-border bg-background relative z-10 flex shrink-0 flex-wrap items-end justify-between gap-4 border-t px-7 py-4">
      <div className="border-border-strong bg-background-muted flex h-[4.5rem] w-[26rem] max-w-full items-center gap-4 rounded-xl border px-4">
        <ServerAvatar server={selected} className="size-11" />
        <span className="min-w-0 flex-1">
          <span className="hm-eyebrow block !text-[0.6rem]">Selected server</span>
          <b className="text-foreground-intense block truncate text-base font-semibold"><Flag code={selected?.country} className="mr-2" /><ServerName name={name} colors={selected?.nameColors} /></b>
        </span>
        <span className="flex flex-col items-end gap-1 text-xs">
          <span className={cx("font-semibold tracking-widest uppercase", online ? "text-success" : busy ? "text-warning" : "text-error")}>{label}</span>
          <span className="text-foreground-muted inline-flex items-center gap-1.5 tabular-nums">
            <Users className="size-3.5" aria-hidden /> {total ?? "—"} / {max ?? "—"}
          </span>
        </span>
        {connected && Number.isFinite(net?.pingMs) && (
          <span className="border-border text-foreground-muted inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[0.7rem]" title="Latency to the multiplayer network">
            <Signal className="size-3" aria-hidden /> {Math.round(net!.pingMs as number)} ms
          </span>
        )}
      </div>
      <PlayControls />
    </div>
  );
}
