import { handleBffHealthRequest } from '@/lib/api/bff-health';

export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  return handleBffHealthRequest(request, { instancePath: '/api/v1/health' });
}

export async function HEAD(request: Request): Promise<Response> {
  return handleBffHealthRequest(request, { instancePath: '/api/v1/health' });
}
