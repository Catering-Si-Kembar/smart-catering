import { cookies } from 'next/headers';
import { AUTH_SESSION_COOKIE_NAME } from './session';
import { verifySessionTokenWithApi, type ServerSessionResult } from './verify';

export type { ServerSessionResult, VerifySessionTokenOptions } from './verify';
export { verifySessionTokenWithApi } from './verify';

export async function getServerSession(): Promise<ServerSessionResult> {
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_SESSION_COOKIE_NAME)?.value;
  return verifySessionTokenWithApi(token);
}
