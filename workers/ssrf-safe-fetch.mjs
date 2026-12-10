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
  ["192.31.196.0",24],["192.52.193.0",24],["192.88.99.0",24],["192.168.0.0",16],
  ["192.175.48.0",24],["198.18.0.0",15],["198.51.100.0",24],
  ["203.0.113.0",24],["224.0.0.0",4],["240.0.0.0",4]
];

function ipv6Number(address) {
  let value = address.toLowerCase();
  if (value.includes(".")) {
    const split = value.lastIndexOf(":");
    const ipv4 = value.slice(split + 1).split(".").map(Number);
    if (ipv4.length !== 4 || ipv4.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    const high = ((ipv4[0] << 8) | ipv4[1]).toString(16);
    const low = ((ipv4[2] << 8) | ipv4[3]).toString(16);
    value = value.slice(0, split + 1) + high + ":" + low;
  }
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const zeros = halves.length === 2 ? 8 - left.length - right.length : 0;
  const parts = halves.length === 2 ? [...left, ...Array(zeros).fill("0"), ...right] : left;
  if (parts.length !== 8 || parts.some(part => !/^[0-9a-f]{1,4}$/.test(part))) return null;
  return parts.reduce((value, part) => (value << 16n) | BigInt("0x" + part), 0n);
}

function inIpv6Cidr(value, network, prefix) {
  const shift = 128n - BigInt(prefix);
  return (value >> shift) === (network >> shift);
}

const BLOCKED_V6 = [
  ["::",128],["::1",128],["::ffff:0:0",96],["64:ff9b::",96],
  ["64:ff9b:1::",48],["100::",64],["2001::",23],["2001:db8::",32],
  ["2002::",16],["3fff::",20],["5f00::",16],["fc00::",7],
  ["fe80::",10],["ff00::",8]
].map(([network,prefix]) => [ipv6Number(network),prefix]);

export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !BLOCKED_V4.some(([network,prefix]) => inCidr(address,network,prefix));
  if (family !== 6) return false;
  const value = ipv6Number(address);
  if (value === null) return false;
  const globalStart = ipv6Number("2000::");
  const globalEnd = ipv6Number("4000::");
  if (value < globalStart || value >= globalEnd) return false;
  return !BLOCKED_V6.some(([network,prefix]) => inIpv6Cidr(value,network,prefix));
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

export function buildPinnedRequestOptions(target, { headers = {}, timeoutMs = 8000, ca } = {}) {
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
    port: Number(target.url.port || 443),
    path: target.url.pathname + target.url.search,
    method: "GET",
    headers,
    servername: hostname,
    rejectUnauthorized: true,
    timeout: timeoutMs,
    lookup: pinnedLookup,
    ...(ca ? { ca } : {})
  };
}

export function requestPinned(target, { headers = {}, timeoutMs = 8000, maxResponseBytes = 1024 * 1024, ca } = {}) {
  const options = buildPinnedRequestOptions(target, { headers, timeoutMs, ca });
  return new Promise((resolve, reject) => {
    const request = https.request(options, response => {
      const chunks = [];
      let total = 0;
      response.on("error", reject);
      response.on("aborted", () => reject(new Error("Monitor response aborted")));
      response.on("data", chunk => {
        total += chunk.length;
        if (total > maxResponseBytes) {
          request.destroy();
          reject(new Error("Monitor response exceeded size limit"));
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
    request.on("timeout", () => {
      request.destroy();
      reject(new Error("Monitor request timed out"));
    });
    request.on("error", reject);
    request.end();
  });
}
