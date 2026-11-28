import { useState } from "react";
import { AlertTriangle, Minus, X } from "lucide-react";
import { cx } from "@/components/ui/common/cx";
import { asset } from "@/lib/asset";
import { Backdrop } from "./backdrop";
import { mocked } from "./lib";

/** Sign-in screen: the launcher signs the player in with Steam (OpenID, in the default browser); the server is chosen afterwards. */
export function LoginView({ onSignedIn }: { onSignedIn: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const signIn = async () => {
    setError("");
    setBusy(true);
    try {
      const result: { ok: boolean; error?: string } = await (window.launcher?.signIn() ?? Promise.resolve({ ok: mocked() }));
      if (result.ok) onSignedIn();
      else if (result.error) setError(result.error);
    } catch (reason) {
      setError(String((reason as Error).message ?? reason).replace(/^Error invoking remote method '[^']+': (Error: )?/, ""));
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => void window.launcher?.cancelLogin();

  const control = (action: "minimize" | "close") => window.launcher?.windowControl(action);
  const btn = "grid size-8 place-items-center rounded-md text-foreground-subtle transition hover:bg-white/10 hover:text-foreground-intense";
  return (
    <div className="hm-launcher bg-background text-foreground fixed inset-0 overflow-hidden select-none">
      <Backdrop />
      <div className="hm-drag absolute inset-x-0 top-0 z-20 h-10" />
      {window.launcher && (
        <div className="hm-nodrag absolute top-1.5 right-2 z-30 flex">
          <button type="button" className={btn} aria-label="Minimize" onClick={() => control("minimize")}><Minus className="size-4" aria-hidden /></button>
          <button type="button" className={cx(btn, "hover:!bg-error/80 hover:!text-white")} aria-label="Close" onClick={() => control("close")}><X className="size-4" aria-hidden /></button>
        </div>
      )}
      <div className="relative z-10 grid h-full place-items-center p-6">
        <div className="border-border-strong bg-background-muted/85 w-[min(26rem,92vw)] rounded-3xl border p-8 shadow-2xl backdrop-blur-xl">
          <p className="hm-title text-center text-3xl">HeavyMP</p>
          <h1 className="hm-title mt-6 text-center text-3xl">Sign in</h1>
          <p className="text-foreground-muted text-center text-xs">Built with HeavyMP - https://heavymp.com</p>
          <p className="text-foreground-muted mt-1 text-center text-sm">Sign in with Steam, then choose the server you want to play on.</p>

          {error && (
            <p role="alert" className="border-error/40 bg-error/10 mt-5 flex items-start gap-2.5 rounded-xl border p-3.5 text-sm">
              <AlertTriangle className="text-error mt-0.5 size-5 shrink-0" aria-hidden />
              <span>{error}</span>
            </p>
          )}

          {busy ? (
            <div aria-live="polite" className="mt-6 grid justify-items-center gap-4 text-center">
              <span className="border-border-strong border-t-primary size-9 animate-spin rounded-full border-[3px]" />
              <p className="text-foreground-muted text-sm">Signing in… finish in your browser.</p>
              <button type="button" onClick={cancel} className="hm-btn hm-btn-quiet !min-h-10 !rounded-xl !px-5 !text-sm">Cancel</button>
            </div>
          ) : (
            <div className="mt-6 grid gap-3">
              <button type="button" onClick={signIn} className="inline-flex min-h-12 items-center justify-center gap-3 rounded-xl bg-[#1b2838] px-5 font-semibold text-white ring-1 ring-white/15 transition hover:bg-[#25384f]">
                Continue with Steam
              </button>
            </div>
          )}
          <p className="text-foreground-subtle mt-6 text-center text-xs">Steam opens in your default browser. HeavyMP never sees your Steam password.</p>
        </div>
      </div>
    </div>
  );
}
