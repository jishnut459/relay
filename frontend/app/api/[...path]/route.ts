import { NextRequest } from "next/server";
export const dynamic = "force-dynamic";
async function proxy(req: NextRequest) {
  const upstream = process.env.API_INTERNAL_URL || "http://127.0.0.1:8080";
  const url = new URL(req.nextUrl.pathname + req.nextUrl.search, upstream);
  const headers = new Headers();
  for (const name of [
    "content-type",
    "cookie",
    "origin",
    "x-csrf",
    "last-event-id",
    // Players ask for parts of a file, to seek in it.
    "range",
    "if-range",
  ]) {
    const v = req.headers.get(name);
    if (v) headers.set(name, v);
  }
  try {
    const response = await fetch(url, {
      method: req.method,
      headers,
      body: ["GET", "HEAD"].includes(req.method)
        ? undefined
        : await req.arrayBuffer(),
      cache: "no-store",
      signal: req.signal,
      redirect: "manual",
    });
    const out = new Headers();
    for (const name of [
      "content-type",
      "set-cookie",
      "cache-control",
      "retry-after",
      "content-disposition",
      "content-range",
      "accept-ranges",
      "x-content-type-options",
      "x-accel-buffering",
    ]) {
      const v = response.headers.get(name);
      if (v) out.set(name, v);
    }
    return new Response(response.body, {
      status: response.status,
      headers: out,
    });
  } catch {
    return Response.json(
      { detail: "API unavailable. Check the local stack." },
      { status: 503 },
    );
  }
}
export {
  proxy as GET,
  proxy as POST,
  proxy as PUT,
  proxy as PATCH,
  proxy as DELETE,
};
