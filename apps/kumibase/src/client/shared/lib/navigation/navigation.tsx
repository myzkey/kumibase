import { useEffect, useState, type ReactNode } from "react";

import { useTranslation } from "../../i18n/index.ts";
export function navigate(path: string): void {
  if (location.pathname !== path) {
    history.pushState(null, "", path);
    dispatchEvent(new PopStateEvent("popstate"));
  }
}
export function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const update = () => setPath(location.pathname);
    addEventListener("popstate", update);
    return () => removeEventListener("popstate", update);
  }, []);
  return path;
}
export function Link({
  href,
  children,
  onNavigate,
  ...props
}: {
  href: string;
  children: ReactNode;
  className?: string;
  onNavigate?: () => void;
  "aria-current"?: "page" | undefined;
}) {
  useTranslation();
  return (
    <a
      href={href}
      {...props}
      onClick={(e) => {
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
          e.preventDefault();
          onNavigate?.();
          navigate(href);
        }
      }}
    >
      {children}
    </a>
  );
}
