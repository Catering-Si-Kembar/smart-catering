import type { ReactNode } from 'react';
import { OrderModalProvider } from '@/components/landing/order-modal-context';
import { PublicShell } from '@/components/landing/public-shell';
import './landing.css';

export default function PublicLayout({ children }: { readonly children: ReactNode }) {
  return (
    <div className="csk-public">
      <OrderModalProvider>
        <PublicShell>{children}</PublicShell>
      </OrderModalProvider>
    </div>
  );
}
