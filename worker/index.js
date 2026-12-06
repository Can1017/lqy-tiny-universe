/**
 * Cloudflare Worker: 作品集服务端隐私鉴权与私密资源流式分发（方案 B）
 *
 * - 公开静态资源由 Workers Static Assets (env.ASSETS) 提供，不含任何个人敏感信息。
 * - POST /api/unlock           校验面试官口令（常量时间 SHA-256 比对），签发 HttpOnly 会话 Cookie
 * - POST /api/logout           清除会话 Cookie，立即切回脱敏公开视图
 * - GET  /api/private/profile  校验 Cookie 后从 KV 返回完整个人资料 JSON（未授权 401）
 * - GET  /api/private/asset/:id 校验 Cookie 后流式返回私密图片/视频/简历 PDF（未授权 403）
 *
 * 所需 Secrets（通过 Cloudflare Dashboard 或 wrangler secret 设置，绝不写入源码）：
 * - ACCESS_KEYS     允许的访问口令（支持逗号分隔多个口令，便于按公司发放与作废）
 * - SESSION_SECRET  HMAC-SHA256 签名密钥（至少 32 字节随机字符串）
 */

const COOKIE_NAME = "portfolio_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 小时
const ALLOWED_ASSET_ID = /^[a-zA-Z0-9_-]{1,64}$/;

const encoder = new TextEncoder();

function base64UrlEncode(bytes) {
  let binary = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function timingSafeStringEqual(a, b) {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  return crypto.subtle.timingSafeEqual(hashA, hashB);
}

async function verifyPassphrase(provided, accessKeysRaw) {
  if (!provided || !accessKeysRaw) return false;
  const candidates = accessKeysRaw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (!candidates.length) return false;
  let matched = false;
  for (const candidate of candidates) {
    if (await timingSafeStringEqual(provided, candidate)) {
      matched = true;
    }
  }
  return matched;
}

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function signSessionToken(secret) {
  const payload = {
    v: 1,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
    jti: crypto.randomUUID(),
  };
  const payloadB64 = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64));
  return `${payloadB64}.${base64UrlEncode(signature)}`;
}

async function verifySessionToken(token, secret) {
  if (!token || !secret) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  try {
    const key = await importHmacKey(secret);
    const sigBytes = base64UrlDecode(sigB64);
    const valid = await crypto.subtle.verify("HMAC", key, sigBytes, encoder.encode(payloadB64));
    if (!valid) return false;
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64)));
    return typeof payload.exp === "number" && payload.exp > Math.floor(Date.now() / 1000);
  } catch (_) {
    return false;
  }
}

function getCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return "";
}

function buildCookieHeader(value, maxAge, isHttps) {
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (isHttps) attrs.push("Secure");
  return attrs.join("; ");
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
      ...extraHeaders,
    },
  });
}

async function handleUnlock(request, env, isHttps) {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }
  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }
  const provided = typeof body?.key === "string" ? body.key.trim() : "";
  if (!provided) {
    return jsonResponse({ error: "Missing key" }, 400);
  }
  if (!env.ACCESS_KEYS || !env.SESSION_SECRET) {
    console.error(JSON.stringify({ message: "missing worker secrets" }));
    return jsonResponse({ error: "Auth not configured" }, 500);
  }
  const ok = await verifyPassphrase(provided, env.ACCESS_KEYS);
  if (!ok) {
    console.log(JSON.stringify({ message: "unlock rejected" }));
    return jsonResponse({ error: "Unauthorized" }, 401);
  }
  const token = await signSessionToken(env.SESSION_SECRET);
  console.log(JSON.stringify({ message: "unlock succeeded" }));
  return jsonResponse(
    { ok: true },
    200,
    { "Set-Cookie": buildCookieHeader(token, SESSION_TTL_SECONDS, isHttps) }
  );
}

async function handleLogout(request, isHttps) {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }
  return jsonResponse(
    { ok: true },
    200,
    { "Set-Cookie": buildCookieHeader("", 0, isHttps) }
  );
}

async function handlePrivateProfile(request, env) {
  if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }
  const token = getCookie(request, COOKIE_NAME);
  if (!(await verifySessionToken(token, env.SESSION_SECRET))) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }
  const raw = await env.PRIVATE_KV.get("profile");
  if (!raw) {
    return jsonResponse({ error: "Profile not found" }, 404);
  }
  return new Response(raw, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

async function handlePrivateAsset(request, env, assetId) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }
  if (!ALLOWED_ASSET_ID.test(assetId)) {
    return jsonResponse({ error: "Invalid asset id" }, 400);
  }
  const token = getCookie(request, COOKIE_NAME);
  if (!(await verifySessionToken(token, env.SESSION_SECRET))) {
    return jsonResponse({ error: "Forbidden" }, 403);
  }

  const { value, metadata } = await env.PRIVATE_KV.getWithMetadata(`asset:${assetId}`, {
    type: "stream",
  });
  if (!value) {
    return jsonResponse({ error: "Asset not found" }, 404);
  }
  const contentType = metadata?.mime || "application/octet-stream";
  const headers = new Headers({
    "Content-Type": contentType,
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
  });
  if (metadata?.filename) {
    headers.set("Content-Disposition", `inline; filename="${metadata.filename}"`);
  }
  return new Response(request.method === "HEAD" ? null : value, { status: 200, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isHttps = url.protocol === "https:";
    try {
      if (url.pathname === "/api/unlock") {
        return await handleUnlock(request, env, isHttps);
      }
      if (url.pathname === "/api/logout") {
        return await handleLogout(request, isHttps);
      }
      if (url.pathname === "/api/private/profile") {
        return await handlePrivateProfile(request, env);
      }
      if (url.pathname.startsWith("/api/private/asset/")) {
        const assetId = url.pathname.slice("/api/private/asset/".length);
        return await handlePrivateAsset(request, env, assetId);
      }
      if (url.pathname.startsWith("/api/")) {
        return jsonResponse({ error: "Not found" }, 404);
      }

      // 静态公开站点资源
      const assetResponse = await env.ASSETS.fetch(request);
      const headers = new Headers(assetResponse.headers);
      headers.set("X-Robots-Tag", "noindex, nofollow");
      if (url.pathname.startsWith("/assets/")) {
        headers.set("Cache-Control", "public, max-age=2592000, immutable");
      }
      return new Response(assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      });
    } catch (error) {
      console.error(JSON.stringify({
        message: "unhandled worker error",
        path: url.pathname,
        error: error instanceof Error ? error.message : String(error),
      }));
      return jsonResponse({ error: "Internal server error" }, 500);
    }
  },
};
