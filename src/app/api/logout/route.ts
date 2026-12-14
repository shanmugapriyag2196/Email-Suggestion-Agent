import { sessionCookie } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<Response> {
  return new Response(null, {
    status: 303,
    headers: { Location: new URL('/login', req.url).toString(), 'Set-Cookie': sessionCookie('', 0) },
  });
}
