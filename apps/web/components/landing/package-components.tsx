'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  NASI_BOKS_GROUPS,
  SERVICE_CATEGORIES,
  SNACK_BOKS_GROUPS,
  buildWhatsAppUrl,
  type PackageGroup,
  type PackageItem,
  type ServiceIconKey,
  type ServiceSlug,
} from '@/lib/catalog-data';
import { ScrollReveal } from '@/components/landing/scroll-reveal';

export function ServiceCategoryIcon({ icon }: { readonly icon: ServiceIconKey }) {
  switch (icon) {
    case 'wedding':
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 19h18" />
          <path d="M5 19a7 7 0 0 1 14 0" />
          <path d="M12 12V9" />
          <path d="M10 9h4" />
        </svg>
      );
    case 'box':
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
          <path d="m3.3 7 8.7 5 8.7-5" />
          <path d="M12 22V12" />
        </svg>
      );
    case 'aqiqah':
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      );
    case 'tasyakuran':
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10Z" />
        </svg>
      );
    case 'tumpeng':
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3 5 18h14L12 3Z" />
          <path d="M3 21h18" />
        </svg>
      );
  }
}

export function CategoryNavBar({ activeSlug }: { readonly activeSlug: 'all' | ServiceSlug }) {
  return (
    <nav className="cat-nav-bar" aria-label="Pilih kategori paket">
      <div className="container cat-nav-inner">
        <Link
          href="/paket"
          className={`cat-pill-link${activeSlug === 'all' ? ' is-active' : ''}`}
          aria-current={activeSlug === 'all' ? 'page' : undefined}
        >
          Semua Kategori
        </Link>
        {SERVICE_CATEGORIES.map((category) => (
          <Link
            key={category.slug}
            href={category.href}
            className={`cat-pill-link${activeSlug === category.slug ? ' is-active' : ''}`}
            aria-current={activeSlug === category.slug ? 'page' : undefined}
          >
            {category.shortTitle}
          </Link>
        ))}
      </div>
    </nav>
  );
}

export function PackageCard({
  item,
  categoryLabel,
  delayMs = 0,
}: {
  readonly item: PackageItem;
  readonly categoryLabel: string;
  readonly delayMs?: number;
}) {
  const message = `Halo Catering Si Kembar Jogja, saya ingin memesan ${categoryLabel} - ${item.name} (${item.price}). Mohon info ketersediaannya.`;
  return (
    <ScrollReveal className="csk-pkg-slot" delayMs={delayMs}>
      <article className="pkg-card surface-raised">
        <div className="pkg-head">
          <h3 className="pkg-name">{item.name}</h3>
          <span className="pkg-price tabular">{item.price}</span>
        </div>
        <ul className="pkg-list">
          {item.menu.map((entry) => (
            <li key={entry}>{entry}</li>
          ))}
        </ul>
        <div className="pkg-actions">
          <a
            href={buildWhatsAppUrl(message)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary btn-sm"
          >
            Pesan via WA
          </a>
          <Link href="/tanya" className="btn btn-secondary btn-sm">
            Tanya Asisten
          </Link>
        </div>
      </article>
    </ScrollReveal>
  );
}

type BoxFilter = 'semua' | 'nasiboks' | 'snackboks';

function renderGroupBlocks(groups: readonly PackageGroup[], label: string) {
  return groups.map((group) => (
    <div key={group.label}>
      <div className="catalog-group-head">
        <h2 className="catalog-group-title">{group.label}</h2>
        <span className="catalog-group-note">{group.note}</span>
      </div>
      <div className="pkg-grid">
        {group.items.map((item, idx) => (
          <PackageCard
            key={`${group.label}-${item.name}`}
            item={item}
            categoryLabel={label}
            delayMs={(idx % 3) * 55}
          />
        ))}
      </div>
    </div>
  ));
}

export function NasiSnackCatalog() {
  const [filter, setFilter] = React.useState<BoxFilter>('semua');

  return (
    <>
      <div className="subfilter-row" role="tablist" aria-label="Saring jenis boks">
        <button
          type="button"
          className="gal-tab"
          role="tab"
          aria-selected={filter === 'semua'}
          onClick={() => setFilter('semua')}
        >
          Semua Pilihan
        </button>
        <button
          type="button"
          className="gal-tab"
          role="tab"
          aria-selected={filter === 'nasiboks'}
          onClick={() => setFilter('nasiboks')}
        >
          Nasi Boks (Rp10rb - Rp23rb)
        </button>
        <button
          type="button"
          className="gal-tab"
          role="tab"
          aria-selected={filter === 'snackboks'}
          onClick={() => setFilter('snackboks')}
        >
          Snack Boks (Rp9rb - Rp15rb)
        </button>
      </div>

      <div className="catalog-stack">
        {filter === 'semua' || filter === 'nasiboks'
          ? renderGroupBlocks(NASI_BOKS_GROUPS, 'Nasi Boks')
          : null}
        {filter === 'semua' || filter === 'snackboks'
          ? renderGroupBlocks(SNACK_BOKS_GROUPS, 'Snack Boks')
          : null}
      </div>
    </>
  );
}
