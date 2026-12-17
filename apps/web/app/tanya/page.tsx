import type { Metadata } from 'next';
import { ExternalChatView } from '@/components/chat/external-chat-view';

export const metadata: Metadata = {
  title: 'Customer Service Catering Si Kembar',
  description:
    'Layanan Customer Service AI Catering Si Kembar untuk cek katalog menu, simulasi biaya pesanan, aturan DP, dan bantuan pesanan.',
};

export default function TanyaPage() {
  return <ExternalChatView />;
}
