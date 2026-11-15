import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, usePathname } from "@/router";
import { asset } from "@/lib/asset";
import { AlertTriangle, Check, LogOut, Minus, Square, X } from "lucide-react";
import { cx } from "@/components/ui/common/cx";
import { LauncherProvider, useLauncher } from "./provider";
import { t } from "./lib";

/** Links of the screens. The whole site is the launcher: no prefix. */
export function useBase() {
  return "";
}

export function LauncherShell({ children }: { children: ReactNode }) {
  return (
    <LauncherProvider>
      <div className="hm-launcher bg-background text-foreground fixed inset-0 flex flex-col overflow-hidden select-none">
        <TopBar />
        <UpdateBar />
        {/* The blocking window covers the screens, not the top bar: the window can still be minimized or closed. */}
        <main className="relative min-h-0 flex-1">
          {children}
          <Blocker />
        </main>
        <Toasts />
      </div>
    </LauncherProvider>
  );
}

// ── Top bar: logo, the three screens as a menu, the account ────────────────────────────────────────────────────
const NAV = [
  { href: "", label: "Servers" },
  { href: "/settings", label: "Settings" },
] as const;

const condensed = "font-[family-name:var(--font-condensed)]";

function TopBar() {
  const { me, bridge, call } = useLauncher();
  const base = useBase();
  const pathname = usePathname();
  const here = pathname.startsWith(base) ? pathname.slice(base.length) || "" : pathname;
  const phase = me?.config.phase;
  const win = "grid size-8 place-items-center rounded-md text-foreground-subtle transition hover:bg-white/10 hover:text-foreground-intense";

  return (
    <header className="hm-drag border-border bg-background relative z-30 flex h-[4.5rem] shrink-0 items-center border-b px-7">
      <Link href={base || "/"} className="hm-nodrag flex items-center gap-3" aria-label="HeavyMP">
        <img src={asset("logo.webp")} alt="HeavyMP" className="h-8 w-auto" />
        {phase && phase !== "release" && (
          <span className="border-primary/60 text-primary rounded-md border px-1.5 py-0.5 text-[0.6rem] font-bold tracking-[0.18em] uppercase">
            {phase === "private_beta" ? "Closed beta" : "Beta"}
          </span>
        )}
      </Link>

      <nav aria-label="Main navigation" className="hm-nodrag absolute left-1/2 flex h-full -translate-x-1/2 items-stretch gap-10">
        {NAV.map(({ href, label }) => {
          const active = href === "" ? here === "" || here === "/" : here.startsWith(href);
          return (
            <Link
              key={label}
              href={`${base}${href}` || "/"}
              aria-current={active ? "page" : undefined}
              className={cx(
                "group relative flex items-center text-[0.95rem] font-semibold tracking-[0.14em] uppercase transition-colors",
                condensed,
                active ? "text-white" : "text-foreground-muted hover:text-white",
              )}
            >
              {label}
              {/* The current screen: a short glowing bar under the word, like the line of the site's banners. */}
              <span
                aria-hidden
                className={cx(
                  "bg-primary absolute bottom-3 left-1/2 h-0.5 -translate-x-1/2 rounded-full shadow-[0_0_10px_var(--primary)] transition-all duration-300",
                  active ? "w-6 opacity-100" : "w-0 opacity-0 group-hover:w-3 group-hover:opacity-70",
                )}
              />
            </Link>
          );
        })}
      </nav>

      <div className="hm-nodrag ml-auto flex items-center gap-5">
        <UserMenu />
        {bridge && (
          <div className="border-border flex border-l pl-3">
            <button type="button" className={win} aria-label="Minimize" onClick={() => call("windowControl", "minimize")}>
              <Minus className="size-4" aria-hidden />
            </button>
            <button type="button" className={win} aria-label="Maximize" onClick={() => call("windowControl", "toggleMaximize")}>
              <Square className="size-3" aria-hidden />
            </button>
            <button type="button" className={cx(win, "hover:!bg-error/80 hover:!text-white")} aria-label="Close" onClick={() => call("windowControl", "close")}>
              <X className="size-4" aria-hidden />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}

/** The account, top right: square avatar, name in capitals, role under it; a menu with the sign-in provider and Log out. */
function UserMenu() {
  const { me, launcher } = useLauncher();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const rank = launcher?.account?.rank;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const name = me?.user.name ?? "";
  return (
    <div ref={box} className="relative">
      <button type="button" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((v) => !v)} className="group flex items-center gap-3 text-right">
        <span className="min-w-0">
          <span className={cx("block max-w-48 truncate text-lg leading-none font-bold tracking-wide text-white uppercase", condensed)}>{name || "…"}</span>
          <span className={cx("mt-1 block text-xs leading-none tracking-[0.16em] uppercase", condensed)} style={{ color: rank?.color ?? "var(--foreground-muted)" }}>
            {rank?.name ?? "Driver"}
          </span>
        </span>
        <Avatar name={name} src={me?.user.avatar} />
      </button>
      {open && (
        <div role="menu" className="border-border bg-background-muted absolute top-full right-0 z-40 mt-3 w-60 rounded-xl border p-2 shadow-2xl">
          <p className="text-foreground-subtle px-3 pt-1 pb-2 text-xs">{me?.user.signedIn ? "Signed in with Steam" : "Not signed in"}</p>
          <LogoutButton />
        </div>
      )}
    </div>
  );
}

export function LogoutButton({ className }: { className?: string }) {
  const { call, bridge } = useLauncher();
  return (
    // Signing out forgets the Steam identity and every server token stored on this PC.
    <button
      type="button"
      role="menuitem"
      onClick={async () => {
        await bridge?.signOut();
        void call("state");
      }}
      className={cx("text-foreground-muted hover:text-foreground-intense flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition hover:bg-white/8", className)}
    >
      <LogOut className="size-4.5" aria-hidden /> Sign out
    </button>
  );
}

export function Avatar({ name, src, size = "md" }: { name: string; src?: string | null; size?: "md" | "lg" }) {
  const box = size === "lg" ? "size-16 text-2xl rounded-xl" : "size-11 text-lg rounded-lg";
  return (
    <span className={cx("bg-background-strong text-primary border-primary/60 relative grid shrink-0 place-items-center overflow-hidden border-2 font-bold", box)}>
      {(name || "?").charAt(0).toUpperCase()}
      {src && (
        <img src={src} alt="" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover" onError={(e) => e.currentTarget.remove()} />
      )}
    </span>
  );
}

// ── Updates ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** Text for state.update; statuses: idle · checking · downloading · available (portable) · ready · restarting · uptodate · error; null = development. */
export function updateText(update: NonNullable<ReturnType<typeof useLauncher>["launcher"]>["update"]) {
  if (!update) return t("updUnavailable");
  switch (update.status) {
    case "checking": return t("updChecking");
    case "downloading": return t("updDownloading", update.version ?? "", Math.round((update.progress ?? 0) * 100));
    case "available": return t("updAvailable", update.version);
    case "ready": return t("updReady", update.version);
    case "restarting": return t("updRestarting", update.version);
    case "uptodate": return t("updUpToDate");
    case "error": return update.error === "invalid" ? t("updErrInvalid") : update.error === "network" ? t("updErrNetwork") : t("updNever");
    default: return t("updNever");
  }
}

/** A slim bar under the top bar, only when something happens (download, ready to install). */
function UpdateBar() {
  const { launcher, call } = useLauncher();
  const update = launcher?.update;
  const status = update?.status;
  const visible = Boolean(update) && (["downloading", "available", "ready", "restarting"].includes(status ?? "") || (status === "error" && update?.error === "invalid"));
  if (!visible || !update) return null;
  const canAct = status === "ready" || status === "available";
  const hint = status === "ready" ? (launcher?.running ? t("updBlockedGame") : t("updReadyHint")) : status === "available" ? t("updPortableHint") : "";
  return (
    <div aria-live="polite" className="border-primary/30 bg-primary/10 relative z-20 flex shrink-0 items-center gap-4 border-b px-5 py-2 text-sm">
      <span className="font-semibold">{updateText(update)}</span>
      {status === "downloading" && (
        <span className="bg-background-strong h-1.5 w-48 overflow-hidden rounded-full">
          <span className="bg-primary block h-full rounded-full transition-all duration-300" style={{ width: `${Math.round((update.progress ?? 0) * 100)}%` }} />
        </span>
      )}
      {hint && <span className="text-foreground-muted text-xs">{hint}</span>}
      {canAct && (
        <button type="button" className="hm-btn ml-auto !min-h-8 !rounded-lg !px-4 !text-sm" disabled={status === "ready" && Boolean(launcher?.running)} onClick={() => call("update", status === "available" ? "download" : "install")}>
          {status === "available" ? t("updDownload") : t("updRestart")}
        </button>
      )}
    </div>
  );
}

/** "Update required" window over everything: the site or the game server asks for a newer launcher (state.updateRequired). */
function Blocker() {
  const { launcher, call, updateRequired: required } = useLauncher();
  if (!required) return null;
  const update = launcher?.update;
  let status: string = t("blockUpdateChecking");
  let action: ["check" | "download", string] | null = null;
  let progress: number | null = null;
  if (!update) { status = t("blockUpdateDev"); action = ["download", t("updDownload")]; }
  else if (update.status === "downloading") { progress = update.progress ?? 0; status = t("updDownloading", update.version ?? "", Math.round(progress * 100)); }
  else if (update.status === "ready" || update.status === "restarting") status = launcher?.running ? t("blockUpdateGame") : t("updRestarting", update.version);
  else if (update.status === "available") { status = t("updPortableHint"); action = ["download", t("updDownload")]; }
  else if (update.status === "uptodate") { status = t("blockUpdateNone"); action = ["check", t("updCheckNow")]; }
  else if (update.status === "error") { status = update.error === "invalid" ? t("updErrInvalid") : t("updErrNetwork"); action = ["check", t("updCheckNow")]; }
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="blocker-title" className="bg-background/95 absolute inset-0 z-[60] grid place-items-center p-6 backdrop-blur-md">
      <div className="border-border bg-background-muted w-[min(30rem,100%)] rounded-3xl border p-8 text-center">
        <img src={asset("logo.webp")} alt="HeavyMP" className="mx-auto h-auto w-3/4" />
        <h2 id="blocker-title" className="hm-title mt-5 text-2xl">{t("blockUpdateTitle")}</h2>
        <p className="text-foreground-muted mt-2 text-sm">{t("blockUpdateText", required.minVersion || "—")}</p>
        {progress !== null && (
          <div className="bg-background-strong mt-5 h-1.5 overflow-hidden rounded-full">
            <div className="bg-primary h-full rounded-full transition-all duration-300" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        )}
        <p className="text-primary mt-4 text-sm font-semibold" aria-live="polite">{status}</p>
        {action && (
          <button type="button" className="hm-btn mt-5 w-full" onClick={() => call("update", action![0])}>
            {action[1]}
          </button>
        )}
      </div>
    </div>
  );
}

function Toasts() {
  const { toasts } = useLauncher();
  return (
    <div role="status" className="pointer-events-none absolute right-5 bottom-5 z-50 grid gap-2">
      {toasts.map((item) => (
        <div key={item.id} className={cx("border-border bg-background-muted pointer-events-auto flex max-w-sm items-start gap-3 rounded-2xl border px-4 py-3 text-sm shadow-xl", item.kind === "error" && "border-error/50", item.kind === "ok" && "border-success/50")}>
          <span className={item.kind === "error" ? "text-error" : item.kind === "ok" ? "text-success" : "text-primary"}>
            {item.kind === "error" ? <AlertTriangle className="size-5" aria-hidden /> : <Check className="size-5" aria-hidden />}
          </span>
          <span>{item.message}</span>
        </div>
      ))}
    </div>
  );
}
