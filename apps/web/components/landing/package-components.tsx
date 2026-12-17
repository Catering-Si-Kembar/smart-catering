'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ChefHat,
  Crown,
  HeartHandshake,
  MessageCircle,
  MoonStar,
  PackageCheck,
} from 'lucide-react';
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
      return <Crown size={19} strokeWidth={1.85} aria-hidden="true" />;
    case 'box':
      return <PackageCheck size={19} strokeWidth={1.85} aria-hidden="true" />;
    case 'aqiqah':
      return <MoonStar size={19} strokeWidth={1.85} aria-hidden="true" />;
    case 'tasyakuran':
      return <HeartHandshake size={19} strokeWidth={1.85} aria-hidden="true" />;
    case 'tumpeng':
      return <ChefHat size={19} strokeWidth={1.85} aria-hidden="true" />;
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
            <MessageCircle size={14} strokeWidth={2} aria-hidden="true" />
            <span>Pesan via WA</span>
          </a>
          <Link href="/tanya" className="btn btn-secondary btn-sm">
            Customer Service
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
