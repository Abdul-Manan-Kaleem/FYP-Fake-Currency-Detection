'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const links = [
  { href: '/', label: 'Scan' },
  { href: '/history', label: 'History' },
  { href: '/rates', label: 'PKR Rates' },
];

/** Top bar: app title and the three sections. */
export function NavBar() {
  const path = usePathname();
  return (
    <header className="sticky top-0 z-20 border-b border-white/10 bg-onyx-deep/80 backdrop-blur">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
        <Link href="/" className="font-semibold tracking-[0.2em] text-xs sm:text-sm text-text-primary truncate">
          <span className="sm:hidden">FCD</span>
          <span className="hidden sm:inline">FAKE CURRENCY DETECTOR</span>
        </Link>
        <nav className="flex gap-1 shrink-0">
          {links.map((l) => {
            const active = l.href === '/' ? path === '/' : path.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                className={`px-2.5 sm:px-3 py-1.5 rounded-full whitespace-nowrap text-xs sm:text-sm font-medium transition ${
                  active ? 'bg-cyan/15 text-cyan' : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
