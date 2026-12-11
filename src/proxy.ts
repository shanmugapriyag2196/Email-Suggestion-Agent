import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { accessDecision } from '@/lib/access';

export const proxy = auth((req) => {
  const decision = accessDecision(Boolean(req.auth), req.nextUrl.pathname);
  if (decision === 'unauthorized') return NextResponse.json({ error: 'unauthenticated' }, { status: 401 });
  if (decision === 'redirect') {
    const url = new URL('/api/auth/signin', req.nextUrl.origin);
    url.searchParams.set('callbackUrl', req.nextUrl.href);
    return NextResponse.redirect(url);
  }
});

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
