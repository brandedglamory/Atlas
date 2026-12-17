import { isIP } from "node:net";

const DUMMY_LOGIN_PASSWORD = "ATLAS invalid-login timing sentinel";

export function createLoginPasswordVerifier({ hashPassword, verifyPassword }) {
  if (typeof hashPassword !== "function" || typeof verifyPassword !== "function") {
    throw new TypeError("hashPassword and verifyPassword functions are required");
  }
  let dummyHashPromise;
  return async function verifyLoginPassword(password, storedHash) {
    const hasStoredHash = typeof storedHash === "string" && storedHash.length > 0;
    const hash = hasStoredHash
      ? storedHash
      : await (dummyHashPromise ??= Promise.resolve().then(() => hashPassword(DUMMY_LOGIN_PASSWORD)));
    const matches = await verifyPassword(password, hash);
    return hasStoredHash && Boolean(matches);
  };
}

export function resolveClientIp(req, {
  remoteAddress,
  trustedProxyDepth = 0,
  trustCloudflare = false
} = {}) {
  if (trustCloudflare) {
    const cloudflareIp = req.headers.get("cf-connecting-ip")?.trim();
    if (cloudflareIp && isIP(cloudflareIp)) return cloudflareIp;
  }

  const depth = Number(trustedProxyDepth);
  if (Number.isSafeInteger(depth) && depth > 0) {
    const forwarded = req.headers.get("x-forwarded-for") || "";
    const chain = forwarded.split(",").map(value => value.trim()).filter(value => isIP(value));
    if (chain.length >= depth) return chain[chain.length - depth];
  }

  return typeof remoteAddress === "string" && isIP(remoteAddress) ? remoteAddress : "unknown";
}

export function loginRateLimitDecision({ accountAttempts = 0, ipAttempts = 0 } = {}) {
  const normalizedAccountAttempts = Number.isFinite(Number(accountAttempts)) ? Math.max(0, Number(accountAttempts)) : 0;
  const normalizedIpAttempts = Number.isFinite(Number(ipAttempts)) ? Math.max(0, Number(ipAttempts)) : 0;
  return {
    blocked: normalizedIpAttempts > 30,
    delayMs: normalizedAccountAttempts > 5
      ? Math.min(5000, (normalizedAccountAttempts - 5) * 250)
      : 0
  };
}
