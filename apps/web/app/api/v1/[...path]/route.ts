import { handleBffProxyRequest } from '@/lib/api/proxy';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type RouteContext = Readonly<{
  params: Promise<{ path?: string[] }>;
}>;

async function proxyHandler(request: Request, context: RouteContext): Promise<Response> {
  const { path } = await context.params;
  return handleBffProxyRequest(request, path);
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  return proxyHandler(request, context);
}

export async function HEAD(request: Request, context: RouteContext): Promise<Response> {
  return proxyHandler(request, context);
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  return proxyHandler(request, context);
}

export async function PUT(request: Request, context: RouteContext): Promise<Response> {
  return proxyHandler(request, context);
}

export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  return proxyHandler(request, context);
}

export async function DELETE(request: Request, context: RouteContext): Promise<Response> {
  return proxyHandler(request, context);
}
