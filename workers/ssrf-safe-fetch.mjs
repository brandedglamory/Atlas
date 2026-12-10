import https from "node:https";
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

function ipv4Number(address) {
  return address.split(".").reduce((value, octet) => (value * 256) + Number(octet), 0) >>> 0;
}
function inCidr(address, network, prefix) {
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipv4Number(address) & mask) === (ipv4Number(network) & mask);
}

const BLOCKED_V4 = [
  ["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],
  ["169.254.0.0",16],["172.16.0.0",12],["192.0.0.0",24],["192.0.2.0",24],
  ["192.88.99.0",24],["192.168.0.0",16],["198.18.0.0",15],["198.51.100.0",24],
  ["203.0.113.0",24],["224.0.0.0",4],["240.0.0.0",4]
];

export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !BLOCKED_V4.some(([network,prefix]) => inCidr(address,network,prefix));
  if (family !== 6) return false;
  const value = address.toLowerCase();
  if (value === "::" || value === "::1" || value.startsWith("::ffff:") ||
      value.startsWith("fc") || value.startsWith("fd") || value.startsWith("fe80") ||
      value.startsWith("ff") || value.startsWith("2001:db8:") ||
      value.startsWith("2001:0:") || value.startsWith("2002:")) return false;
  // Only global-unicast 2000::/3 addresses are eligible.
  return value.startsWith("2") || value.startsWith("3");
}

export async function validateMonitorTarget(raw, { resolve = dnsLookup } = {}) {
  let url;
  try { url = new URL(raw); }
  catch { throw new Error("Monitor URL is invalid"); }
  if (url.protocol !== "https:" || url.username || url.password ||
      (url.port && url.port !== "443") || isIP(url.hostname)) {
    throw new Error("Only public HTTPS hostnames on port 443 are permitted");
  }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostname || hostname === "localhost" || hostname.endsWith(".local") ||
      hostname.endsWith(".internal") || hostname.endsWith(".localhost")) {
    throw new Error("Local hosts are blocked");
  }
  url.hostname = hostname;
  const resolved = await resolve(hostname, { all: true, verbatim: true });
  const addresses = Array.isArray(resolved) ? resolved : [resolved];
  if (!addresses.length || addresses.some(item => !item || !isPublicAddress(item.address))) {
    throw new Error("Private, reserved, or restricted address blocked");
  }
  return { url, addresses };
}

export function buildPinnedRequestOptions(target, { headers = {}, timeoutMs = 8000 } = {}) {
  if (!target?.url || !Array.isArray(target.addresses) || !target.addresses.length) {
    throw new Error("A validated target with pinned DNS addresses is required");
  }
  const hostname = target.url.hostname.toLowerCase();
  const selected = target.addresses[0];
  const pinnedLookup = (requestedHost, options, callback) => {
    if (String(requestedHost).toLowerCase().replace(/\.$/, "") !== hostname) {
      callback(new Error("Unexpected hostname in pinned request"));
      return;
    }
    if (options?.all) callback(null, [{ address: selected.address, family: selected.family || isIP(selected.address) }]);
    else callback(null, selected.address, selected.family || isIP(selected.address));
  };
  return {
    protocol: "https:",
    hostname,
    port: 443,
    path: target.url.pathname + target.url.search,
    method: "GET",
    headers,
    servername: hostname,
    rejectUnauthorized: true,
    timeout: timeoutMs,
    lookup: pinnedLookup
  };
}

export function requestPinned(target, { headers = {}, timeoutMs = 8000, maxResponseBytes = 1024 * 1024 } = {}) {
  const options = buildPinnedRequestOptions(target, { headers, timeoutMs });
  return new Promise((resolve, reject) => {
    const request = https.request(options, response => {
      const chunks = [];
      let total = 0;
      response.on("data", chunk => {
        total += chunk.length;
        if (total > maxResponseBytes) {
          request.destroy(new Error("Monitor response exceeded size limit"));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => resolve({
        statusCode: response.statusCode || 0,
        headers: response.headers,
        body: Buffer.concat(chunks)
      }));
    });
    request.on("timeout", () => request.destroy(new Error("Monitor request timed out")));
    request.on("error", reject);
    request.end();
  });
}
