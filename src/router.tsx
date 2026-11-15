import { useEffect, useState, type AnchorHTMLAttributes, type ReactNode } from "react";

// Routeur minimal à base de « # » (l'interface est chargée depuis un fichier local : pas d'adresses de serveur).
// Remplace next/link et next/navigation du site d'origine : mêmes noms, même usage.

export type Route = { path: string; query: URLSearchParams };

export function currentRoute(): Route {
  const raw = window.location.hash.replace(/^#/, "") || "/";
  const [path, search = ""] = raw.split("?");
  return { path: path || "/", query: new URLSearchParams(search) };
}

export function navigate(to: string, options: { replace?: boolean } = {}) {
  const target = `#${to.startsWith("/") ? to : `/${to}`}`;
  if (options.replace) window.history.replaceState(null, "", target);
  else window.history.pushState(null, "", target);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(currentRoute);
  useEffect(() => {
    const update = () => setRoute(currentRoute());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return route;
}

export const usePathname = () => useRoute().path;

export function Link({ href, children, ...rest }: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { href: string; children?: ReactNode }) {
  return (
    <a
      {...rest}
      href={`#${href.startsWith("/") ? href : `/${href}`}`}
      onClick={(event) => {
        rest.onClick?.(event);
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey) return;
        event.preventDefault();
        navigate(href);
      }}
    >
      {children}
    </a>
  );
}
