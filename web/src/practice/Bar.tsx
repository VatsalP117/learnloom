import type { ReactNode } from "react";

const links = [
  { href: "/", label: "Today" },
  { href: "/skills", label: "Skills" },
  { href: "/reading", label: "Reading" },
  { href: "/settings", label: "Settings" },
] as const;

export type NavLabel = (typeof links)[number]["label"];

export function Bar({ children }: { children?: ReactNode }) {
  return (
    <header className="loom-bar">
      <a className="loom-logo" href="/">Learnloom</a>
      {children}
    </header>
  );
}

export function MainNav({ active }: { active?: NavLabel }) {
  return (
    <nav aria-label="Main">
      {links.map(({ href, label }) => (
        <a href={href} key={href} aria-current={active === label ? "page" : undefined}>{label}</a>
      ))}
    </nav>
  );
}
