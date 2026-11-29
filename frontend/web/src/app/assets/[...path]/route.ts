import { NextRequest, NextResponse } from 'next/server';
import { resolvePublicAssetKey } from '@/lib/assets/public-asset-policy';

/**
 * /assets/<key> — the only anonymous path to the storage bucket. Serves
 * allowlisted public prefixes only (deny by default, see public-asset-policy);
 * private objects reach admins through /admin-api/storage/*. Every response is
 * CSP-sandboxed + nosniff so an HTML/SVG object can never run script on our
 * origin. middleware.ts applies the same allowlist before routing.
 */
const FORWARDED_REQUEST_HEADERS = ['range', 'if-none-match', 'if-modified-since'];
const FORWARDED_RESPONSE_HEADERS = [
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'etag',
  'last-modified',
  'cache-control',
];
const PASSTHROUGH_STATUSES = new Set([200, 206, 304]);
// Bounds the wait for storage's response headers only; once they arrive the
// body streams for as long as the transfer needs.
const UPSTREAM_HEADERS_TIMEOUT_MS = 15_000;

function storageBaseUrl(): string {
  // MINIO_INTERNAL_URL: Docker-internal MinIO (http://minio:9000); MinIO is never public in prod.
  const base = process.env.MINIO_INTERNAL_URL ?? process.env.NEXT_PUBLIC_MINIO_URL ?? 'http://minio:9000';
  const bucket = process.env.NEXT_PUBLIC_MINIO_BUCKET ?? 'pixelart-assets';
  return `${base.replace(/\/+$/, '')}/${bucket}`;
}

function notFound(): NextResponse {
  return new NextResponse('Not Found', {
    status: 404,
    headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
  });
}

function gatewayError(status: 502 | 504): NextResponse {
  return new NextResponse(status === 504 ? 'Gateway Timeout' : 'Bad Gateway', { status, headers: { 'Cache-Control': 'no-store' } });
}

function objectUrl(key: string): string {
  return `${storageBaseUrl()}/${key.split('/').map((segment) => encodeURIComponent(segment)).join('/')}`;
}

/**
 * DB keys are NFC while objects uploaded from macOS carry NFD names (the API
 * hands out NFD URLs), so a miss in one form is retried once in the other.
 * Null when both forms are the same string (e.g. ASCII keys).
 */
function alternateNormalization(key: string): string | null {
  const nfd = key.normalize('NFD');
  const alternate = nfd !== key ? nfd : key.normalize('NFC');
  return alternate !== key ? alternate : null;
}

/**
 * Releases an upstream body we are not going to forward. Never awaited: under
 * Next's patched fetch the body can be one branch of a tee, and its cancel()
 * waits for the other branch, which nobody reads, so awaiting it hung every
 * GET for a missing object.
 */
function discardBody(response: Response): void {
  response.body?.cancel().catch(() => {});
}

async function fetchObject(key: string, init: RequestInit): Promise<Response | 'timeout' | 'unreachable'> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, UPSTREAM_HEADERS_TIMEOUT_MS);
  try {
    return await fetch(objectUrl(key), { ...init, cache: 'no-store', signal: controller.signal });
  } catch {
    return timedOut ? 'timeout' : 'unreachable';
  } finally {
    clearTimeout(timer);
  }
}

async function serveAsset(request: NextRequest): Promise<Response> {
  const key = resolvePublicAssetKey(request.nextUrl.pathname);
  if (!key) return notFound();

  const headers: Record<string, string> = {};
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers[name] = value;
  }
  const init: RequestInit = { method: request.method === 'HEAD' ? 'HEAD' : 'GET', headers };

  let upstream = await fetchObject(key, init);
  const alternateKey = alternateNormalization(key);
  if (typeof upstream !== 'string' && upstream.status === 404 && alternateKey) {
    discardBody(upstream);
    upstream = await fetchObject(alternateKey, init);
  }
  if (upstream === 'timeout') return gatewayError(504);
  if (upstream === 'unreachable') return gatewayError(502);
  if (!PASSTHROUGH_STATUSES.has(upstream.status)) {
    discardBody(upstream);
    return upstream.status === 403 || upstream.status === 404 || upstream.status === 416 ? notFound() : gatewayError(502);
  }

  const responseHeaders = new Headers({ 'Content-Security-Policy': 'sandbox', 'X-Content-Type-Options': 'nosniff' });
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  const body = request.method === 'HEAD' || upstream.status === 304 ? null : upstream.body;
  return new Response(body, { status: upstream.status, headers: responseHeaders });
}

type RouteContext = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, _context: RouteContext): Promise<Response> {
  return serveAsset(request);
}

export async function HEAD(request: NextRequest, _context: RouteContext): Promise<Response> {
  return serveAsset(request);
}
