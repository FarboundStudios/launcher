// Shared pieces of the launcher interface: types, texts and the Electron bridge (window.launcher).
// There is no API: you sign in with Steam in the launcher, then pick a server from your list (read through its public discovery API).

export type Ban = { scope?: "site" | "game"; until?: string | null; reason?: string | null };

export type ServerContentProgress = { serverId: string; revision: string | null; activity?: string[] } & (
  | { stage: "empty" }
  | { stage: "failed" }
  | { stage: "checking"; file?: string; totalFiles?: number }
  | { stage: "required" | "downloading" | "verifying" | "ready"; file?: string; totalFiles: number; completedFiles: number; cachedFiles: number; receivedBytes: number; totalBytes: number }
);
export type CachedServerFile = { name: string; size: number; sha256: string; cached: boolean };
export type ServerOptionalMods =
  | { status: "ready"; mods: { name: string; source: "local" | "workshop"; match: string; downloadUrl?: string | null }[] }
  | { status: "offline" | "disabled" | "unavailable" };
export type ServerPageContent = {
  schema: 1; description: string; bannerUrl: string; websiteUrl: string;
  discordUrl: string; whatsappUrl: string; html: string; css: string;
};
export type ServerPage = {
  page: ServerPageContent | null;
  optionalMods: ServerOptionalMods;
  online: boolean;
  collisions: boolean | null;
  traffic: boolean | null;
};

export type CareerChoice = {
  token: string;
  careers: { name: string; location: "Steam Cloud" | "Local" | null }[];
  preferredIndex: number;
};
export type CareerSelection = number | "shared" | null;

/** State sent by the Electron application (see launcher/main.mjs, state()). */
export type LauncherState = {
  game?: { version?: string; root?: string; compatible?: boolean; requiredVersion?: string } | null;
  /** Each game's own installation (ETS2 and ATS are listed separately in the settings). */
  installs?: Record<string, { id: string; name: string; short: string; version: string | null; root: string | null; detected: boolean }>;
  running?: boolean;
  busy?: boolean;
  autoLauncherUpdates?: boolean;
  autoServerUpdates?: boolean;
  sessionReady?: boolean;
  serverContent?: ServerContentProgress | null;
  careerChoice?: CareerChoice | null;
  phase?: string;
  error?: string;
  network?: { connected?: boolean; error?: string; pingMs?: number; announcement?: string | null; refusal?: { code: string; reason?: string | null } | null };
  config?: { ready?: boolean; serverId?: string; connecting?: boolean };
  account?: { ban?: Ban | null; steamLinked?: boolean; betaAccess?: boolean; signedIn?: boolean; name?: string | null; rank?: { name: string; color?: string } | null };
  update?: { status: string; version?: string; progress?: number; notes?: string; error?: string } | null;
  updateRequired?: { minVersion?: string } | null;
  launcher?: { version?: string; releasesUrl?: string; autoUpdateSupported?: boolean };
};

/** A server of the directory (data/server-browser). Never an address or a port. */
export type Srv = {
  id: string;
  name: string;
  /** Color of each letter of the name ("ff0000,,00ff00"); null = plain name. */
  nameColors?: string | null;
  address?: string;
  /** ISO country code of the machine ("FR"), shown as a flag; null = unknown. */
  country?: string | null;
  summary: string | null;
  category: "OFFICIAL" | "PARTNER" | "COMMUNITY";
  game: "ETS2" | "ATS";
  map: string | null;
  contentRevision?: string | null;
  cachedRevision?: string | null;
  hasCache?: boolean;
  cachedFileCount?: number;
  allowOptionalMods?: boolean;
  gameVersion: string | null;
  minimumVersion: string | null;
  outdated: boolean;
  traffic: boolean | null;
  collisions: boolean | null;
  avatar: string | null;
  banner: string | null;
  promoted: boolean;
  patreon: boolean;
  online: boolean;
  restricted: boolean;
  playerCount: number | null;
  maxPlayers: number | null;
  popularity?: number;
  regularity?: number;
};

/** An announcement of the forum (data/news). */
export type News = { id: string; title: string; tag: string; image: string | null; author: string; excerpt: string; url: string; date: string };

/** The site or the game server refuses this launcher version (state.updateRequired from the application). */
export type UpdateRequired = { minVersion?: string; downloadUrl?: string };
export const UPDATE_REQUIRED_EVENT = "hm-update-required";

export type Me = {
  user: { name: string; gameName: string; provider: string; avatar: string | null; signedIn: boolean };
  config: {
    phase: "private_beta" | "public_beta" | "release";
    betaUrl: string;
    siteUrl: string;
    discordUrl: string;
    defaultServerId: string;
    defaultServerName: string;
  };
};

export type Bridge = {
  state(): Promise<LauncherState>;
  detect(): Promise<Result>;
  chooseGame(game?: string): Promise<Result>;
  /** `interactive: false` (start-up, automatic reconnection) never opens the browser for Steam. */
  selectServer(id: string, interactive?: boolean): Promise<Result>;
  prepareServer(id: string, download: boolean): Promise<Result>;
  launch(): Promise<Result>;
  respondCareer(token: string, selection: CareerSelection): Promise<boolean>;
  update(command: "check" | "install" | "download"): Promise<Result>;
  autoUpdate(category: "autoLauncherUpdates" | "autoServerUpdates", enabled: boolean): Promise<Result>;
  windowControl(action: "minimize" | "toggleMaximize" | "close"): Promise<unknown>;
  onState(callback: (state: LauncherState) => void): () => void;
  /** Steam sign-in of the launcher: opens the browser, waits for Steam, then reads the public profile. */
  signIn(): Promise<{ ok: boolean; error?: string }>;
  /** The player: Steam identity confirmed to the launcher (null name = not signed in) and the ids of the servers in the list. */
  me(): Promise<{ signedIn: boolean; name: string | null; avatar: string | null; servers: { id: string; name: string }[] }>;
  players(id: string): Promise<{ count?: number; maxPlayers?: number; players?: { name: string }[] } | null>;
  signOut(): Promise<{ ok: boolean }>;
  cancelLogin(): Promise<{ ok: boolean }>;
  openExternal(url: string): Promise<{ ok: boolean }>;
  getSettings(): Promise<Settings>;
  saveSettings(settings: Partial<Settings>): Promise<Settings>;
  directServers(): Promise<Srv[]>;
  serverPage(id: string): Promise<ServerPage>;
  cachedFiles(id: string): Promise<CachedServerFile[]>;
  cacheLocation(): Promise<string>;
  chooseCacheLocation(): Promise<Result>;
  openCache(id: string, digest?: string): Promise<Result>;
  removeCachedFile(id: string, digest?: string): Promise<Result>;
  onNavigate(callback: (route: string) => void): () => void;
};
export type Settings = { extraServers: { address: string; name: string }[] };
export type Result = { ok?: boolean; error?: string; state?: LauncherState } | undefined;

declare global {
  interface Window {
    launcher?: Bridge;
  }
}

import { currentRoute } from "@/router";

// ── Texts (English only) ────────────────────────────────────────────────────────────────────────────────────────
const strings: Record<string, string> = {
  online: "Online", offline: "Offline", loading: "Loading…", connecting: "Connecting…", unavailable: "Unavailable",
  serversDown: "Servers unreachable", selectedToast: "Server selected: {0}",
  play: "Play", launching: "Launching…", gameRunning: "Game running",
  gameRunningHint: "The game is already running. Close it to start a new session.",
  noGameHint: "Game not found: choose its folder in Settings.",
  versionMismatch: "Your game is {0} but this server runs {1}: the versions must match to join.",
  outdatedHint: "This server runs game version {0}, a version that is no longer supported (minimum {1}). Its owner must update it.",
  authHint: "Authenticating with the server…", connectingHint: "Connecting to the server…",
  connectFailed: "Could not connect to the server. Click here to retry.",
  offlineHint: "This server looks offline. You can pick another one.", launched: "Multiplayer session started. Safe travels!",
  gameSearching: "Looking for the game…", gameDetecting: "Scanning Steam libraries", gameNotFound: "Game not found",
  gameNotFoundHint: "Choose its folder in Settings", gameReady: "Ready to roll", gameCompatible: "Compatible",
  setVersion: "Version {0}", versionUnknown: "unknown", noInstall: "No installation detected", noFolder: "No folder selected",
  badgeNotFound: "Not found", badgeDetected: "Detected",
  updVersion: "Version {0}", updChecking: "Checking for updates…", updUpToDate: "The launcher is up to date.",
  updDownloading: "Downloading update {0}… {1}%", updReady: "Update {0} ready", updRestarting: "Installing update {0}… restarting",
  updReadyHint: "It will also apply at the next start.", updRestart: "Restart now", updBlockedGame: "Close the game to restart.",
  updUnavailable: "No automatic updates: install new versions manually.", updErrInvalid: "Update rejected: the security check failed.",
  updErrNetwork: "Could not reach the update server.", updNever: "Not checked yet.", updNotes: "What’s new: {0}",
  updAvailable: "New version {0} available", updCheckNow: "Check now", updDownload: "Download",
  updPortableHint: "The portable version cannot update itself: download the new one.",
  banGamePerm: "You are banned from the game permanently. The website remains accessible.",
  banGameUntil: "You are banned from the game until {0}. The website remains accessible.",
  banSitePerm: "Your account is suspended (website and game).",
  banSiteUntil: "Your account is suspended until {0} (website and game).", banReason: "Reason: {0}",
  betaRequired: "The game is in private beta and your account has no access yet.",
  steamRequired: "Sign in with Steam to play.",
  refusalTitle: "You were removed from the server",
  refusalVehicleTitle: "Modded vehicle refused",
  refusalVehicleText: "Your truck or trailer uses a mod this server does not provide, so the server removed you to protect the other players: their game would crash.",
  refusalVehicleFix: "Select a profile without modded trucks or trailers (or ask the server owner to add the mod), then join again.",
  refusalFile: "Unknown file: {0}",
  refusalDismiss: "Understood",
  blockUpdateTitle: "Update required",
  blockUpdateText: "A newer launcher version is required (version {0} minimum). Install it manually.",
  blockUpdateHint: "A newer launcher is required.", blockUpdateGame: "Close the game to finish the update.",
  blockUpdateChecking: "Looking for the update…", blockUpdateDev: "Install the latest launcher version manually.",
  blockUpdateNone: "No update found yet: retrying automatically.",
  bridgeMissing: "Launcher bridge unavailable: open this page from the application.", stateFail: "Launcher state unavailable.",
  sbConnectUnknown: "This server is not available for your account.", sbConnecting: "Connecting to {0}…",
  sbConnected: "Connected to {0}. Click Play.", sbConnectOffline: "{0} is offline right now.",
  sbConnectFull: "{0} is full right now: try again in a moment.",
  sbConnectSlow: "Connecting to {0} is taking longer than expected: try again from the home screen.",
};

/** t("updDownloading", "1.2", 40) replaces {0}, {1}… ; an unknown key is shown as is. */
export const t = (key: string, ...args: unknown[]) => (strings[key] ?? key).replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? ""));

/** "1.61.1.9 (05126873bfae…)" → "1.61.1.9": the build fingerprint is not shown. */
export const gameVersion = (version?: string | null) => String(version ?? "").replace(/\s*\(.*\)\s*$/, "").trim();

export function banMessage(ban?: Ban | null) {
  if (!ban) return "";
  const date = ban.until ? new Date(ban.until) : null;
  const until = date && !Number.isNaN(date.getTime()) ? date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : "";
  const main = ban.scope === "site" ? (until ? t("banSiteUntil", until) : t("banSitePerm")) : until ? t("banGameUntil", until) : t("banGamePerm");
  return ban.reason ? `${main} ${t("banReason", ban.reason)}` : main;
}

// ── Data ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** In development, ?mock in the address serves fixtures (no API needed). Never active in a production build. */
export const mocked = () => {
  if (!import.meta.env.DEV || typeof location === "undefined") return false;
  try {
    const flag = new URLSearchParams(location.search).get("mock");
    if (flag !== null) flag === "0" ? sessionStorage.removeItem("hm-mock") : sessionStorage.setItem("hm-mock", "1");
    return sessionStorage.getItem("hm-mock") === "1";
  } catch {
    return false;
  }
};

// A link heavymp://server-connect/<id> opens the launcher with ?connect=<id>. If the player is not signed in, that request ends on the sign-in page:
// the id waits in sessionStorage (10 minutes) and is given back, in the address, to the screen the player lands on after signing in.
const CONNECT_KEY = "launcher-connect";
export function rememberConnect() {
  try {
    const id = currentRoute().query.get("connect");
    if (id && /^[a-z0-9_-]{1,32}$/.test(id)) sessionStorage.setItem(CONNECT_KEY, JSON.stringify({ id, at: Date.now() }));
  } catch {
    /* storage unavailable: the link is simply lost */
  }
}
export function takeConnect(): string | null {
  try {
    const raw = sessionStorage.getItem(CONNECT_KEY);
    sessionStorage.removeItem(CONNECT_KEY);
    const saved = raw ? (JSON.parse(raw) as { id?: string; at?: number }) : null;
    return saved?.id && /^[a-z0-9_-]{1,32}$/.test(saved.id) && Date.now() - (saved.at ?? 0) < 10 * 60 * 1000 ? saved.id : null;
  } catch {
    return null;
  }
}

const noServers = { servers: [] as Srv[] };

/** Data of the screens, read through the application (no network request from the page): servers, players, the player. */
export async function getJSON<T>(path: string): Promise<T> {
  if (mocked()) {
    const { mockApi } = await import("./mock");
    return mockApi(path) as T;
  }
  const bridge = window.launcher;
  if (!bridge) throw new Error("bridge");
  if (path === "/data/me") {
    const me = await bridge.me();
    const first = me.servers[0];
    return {
      user: { name: me.name ?? "Not signed in", gameName: me.name ?? "—", provider: "steam", avatar: me.avatar, signedIn: me.signedIn },
      config: { phase: "release", betaUrl: "", siteUrl: "", discordUrl: "", defaultServerId: first?.id ?? "", defaultServerName: first?.name ?? "" },
    } as T;
  }
  if (path === "/data/server-browser") return { servers: await bridge.directServers().catch(() => noServers.servers) } as T;
  if (path === "/data/servers") {
    const list = await bridge.directServers().catch(() => noServers.servers);
    return { servers: list.map(({ id, name, online, playerCount, maxPlayers, outdated }) => ({ id, name, online, playerCount, maxPlayers, outdated })) } as T;
  }
  if (path === "/data/news") return { news: [] } as T;
  const players = /^\/data\/servers\/([a-z0-9_-]{1,32})\/players$/.exec(path);
  if (players) {
    const data = await bridge.players(players[1]);
    if (!data) throw new Error("players");
    return data as T;
  }
  throw new Error(`unknown route ${path}`);
}

/** The Electron bridge (window.launcher, see launcher/preload.cjs); in development with ?mock, a simulated one. */
export async function getBridge(): Promise<Bridge | null> {
  if (typeof window === "undefined") return null;
  if (window.launcher) return window.launcher;
  if (mocked()) return (await import("./mock")).mockBridge();
  return null;
}
