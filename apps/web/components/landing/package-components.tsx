'use client';

import Image from 'next/image';
import Link from 'next/link';
import {
  ChefHat,
  Cookie,
  Crown,
  Gift,
  HeartHandshake,
  MessageCircle,
  MoonStar,
  PackageCheck,
  UtensilsCrossed,
} from 'lucide-react';
import {
  MENU_PHOTOS_ARE_ILLUSTRATIONS,
  SERVICE_CATEGORIES,
  buildPackageInquiryWhatsAppMessage,
  buildWhatsAppUrl,
  type PackageGroup,
  type PackageItem,
  type ServiceIconKey,
  type ServiceSlug,
} from '@/lib/catalog-data';
import { ScrollReveal } from '@/components/landing/scroll-reveal';

export function ServiceCategoryIcon({ icon }: { readonly icon: ServiceIconKey }) {
  switch (icon) {
    case 'prasmanan':
      return <UtensilsCrossed size={19} strokeWidth={1.85} aria-hidden="true" />;
    case 'wedding':
      return <Crown size={19} strokeWidth={1.85} aria-hidden="true" />;
    case 'box':
      return <PackageCheck size={19} strokeWidth={1.85} aria-hidden="true" />;
    case 'snack':
      return <Cookie size={19} strokeWidth={1.85} aria-hidden="true" />;
    case 'aqiqah':
      return <MoonStar size={19} strokeWidth={1.85} aria-hidden="true" />;
    case 'tasyakuran':
      return <HeartHandshake size={19} strokeWidth={1.85} aria-hidden="true" />;
    case 'ater':
      return <Gift size={19} strokeWidth={1.85} aria-hidden="true" />;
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

export function getPackageImageAlt(item: PackageItem, categoryLabel: string): string {
  if (item.imageAlt) return item.imageAlt;
  const prefix = MENU_PHOTOS_ARE_ILLUSTRATIONS ? 'Foto ilustrasi' : 'Foto';
  return `${prefix} ${item.name} (${categoryLabel}): ${item.menu.slice(0, 3).join(', ')}`;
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
  const message = buildPackageInquiryWhatsAppMessage(categoryLabel, item.name, item.price);
  return (
    <ScrollReveal className="csk-pkg-slot" delayMs={delayMs}>
      <article className="pkg-card surface-raised">
        <div className="pkg-media">
          <Image
            src={item.image}
            alt={getPackageImageAlt(item, categoryLabel)}
            fill
            sizes="(max-width: 560px) 50vw, (max-width: 960px) 50vw, (max-width: 1240px) 33vw, 400px"
            style={{ objectFit: 'cover' }}
          />
          {MENU_PHOTOS_ARE_ILLUSTRATIONS ? (
            <span className="pkg-media-badge">Foto ilustrasi</span>
          ) : null}
        </div>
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

export function PackageGroupList({
  groups,
  categoryLabel,
}: {
  readonly groups: readonly PackageGroup[];
  readonly categoryLabel: string;
}) {
  return (
    <>
      {groups.map((group) => (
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
                categoryLabel={categoryLabel}
                delayMs={(idx % 3) * 55}
              />
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
