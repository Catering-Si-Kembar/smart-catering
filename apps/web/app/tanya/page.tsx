import type { Metadata } from 'next';
import { ExternalChatView } from '@/components/chat/external-chat-view';

export const metadata: Metadata = {
  title: 'Tanya Catering Si Kembar',
  description:
    'Layanan asisten pelanggan Catering Si Kembar untuk cek katalog menu, simulasi biaya pesanan, aturan DP, dan bantuan pesanan.',
};

export default function TanyaPage() {
  return <ExternalChatView />;
}
