import { NextRequest, NextResponse } from "next/server";

const BACKEND_URL = process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:3001";

async function proxy(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const search = req.nextUrl.search || "";
  const targetUrl = `${BACKEND_URL}/api/v1/${path.join("/")}${search}`;

  const headers = new Headers();
  for (const name of [
    "content-type",
    "authorization",
    "x-access-token",
    "idempotency-key",
    "cookie",
    "x-provider-signature",
    "if-none-match",
    "x-forwarded-for",
    "x-real-ip",
  ]) {
    const val = req.headers.get(name);
    if (val) headers.set(name, val);
  }
  headers.set("x-forwarded-proto", req.headers.get("x-forwarded-proto") || "https");

  try {
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.text();
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });

    if (upstream.status === 304) {
      return new NextResponse(null, { status: 304 });
    }

    const respBody = await upstream.text();
    const resHeaders = new Headers({
      "content-type": upstream.headers.get("content-type") || "application/json",
      "cache-control": upstream.headers.get("cache-control") || "no-store",
    });
    for (const h of ["etag", "retry-after", "x-ratelimit-limit", "x-ratelimit-remaining", "set-cookie"]) {
      const v = upstream.headers.get(h);
      if (v) resHeaders.set(h, v);
    }
    return new NextResponse(respBody, { status: upstream.status, headers: resHeaders });
  } catch {
    return NextResponse.json(
      { error: { code: "UPSTREAM_UNAVAILABLE", message: "API server temporarily unavailable" } },
      { status: 502 },
    );
  }
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
