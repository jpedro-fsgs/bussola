"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass } from "lucide-react";
import SearchBox from "./SearchBox";
import ThemeToggle from "./ThemeToggle";

const LINKS = [
  { href: "/", label: "Início" },
  { href: "/screener", label: "Screener" },
  { href: "/comparar", label: "Comparar" },
  { href: "/carteira", label: "Carteira" },
  { href: "/watchlist", label: "Watchlist" },
  { href: "/como-calculamos", label: "Metodologia" },
  { href: "/status", label: "Status" },
];

export default function Header() {
  const pathname = usePathname() || "/";
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname=== href || pathname.startsWith(`${href}/`));
  return (
    <header className="site-header">
      <div className="container header-inner">
        <Link href="/" className="brand">
          <span className="brand-mark" aria-hidden>
            <Compass size={21} strokeWidth={2.2} />
          </span>
          <span>
            <span className="brand-name">Bússola</span>
            <span className="brand-sub">análise com dados públicos</span>
          </span>
        </Link>
        <nav className="nav" aria-label="Navegação principal">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={`nav-link ${isActive(l.href) ? "active" : ""}`} aria-current={isActive(l.href) ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="header-actions">
          <SearchBox />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
