import dns from "node:dns";
import net from "node:net";
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.ts";

// Prefer IPv4 DNS results first so PostgreSQL connections succeed reliably on dual-stack hosts without IPv6 routing.
dns.setDefaultResultOrder("ipv4first");

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is missing");
}

const dnsCache = new Map();
const fallbackResolver = new dns.Resolver();
fallbackResolver.setServers(["1.1.1.1", "8.8.8.8"]);

/**
 * Resolves IPv4 via OS DNS first, falling back to public recursive DNS only if macOS mDNSResponder returns ENOTFOUND.
 */
function resilientIpv4Lookup(hostname, options, callback) {
  const cb = typeof options === "function" ? options : callback;
  const cached = dnsCache.get(hostname);
  if (cached && cached.expiresAt > Date.now()) {
    return cb(null, cached.address, 4);
  }

  dns.lookup(hostname, { family: 4 }, (err, address, family) => {
    if (!err && address) {
      dnsCache.set(hostname, { address, expiresAt: Date.now() + 60_000 });
      return cb(null, address, family || 4);
    }

    fallbackResolver.resolve4(hostname, (resolveErr, addresses) => {
      if (!resolveErr && addresses && addresses.length > 0) {
        const ipv4 = addresses[0];
        dnsCache.set(hostname, { address: ipv4, expiresAt: Date.now() + 60_000 });
        return cb(null, ipv4, 4);
      }
      return cb(err || resolveErr);
    });
  });
}

/**
 * Creates a net.Socket that uses resilientIpv4Lookup while keeping original hostnames for pg TLS verification.
 */
function createResilientPgStream() {
  const socket = new net.Socket();
  const originalConnect = socket.connect.bind(socket);

  socket.connect = (port, host, cb) => {
    if (typeof port === "object" && port !== null) {
      return originalConnect({ ...port, family: 4, lookup: resilientIpv4Lookup }, host);
    }
    return originalConnect({ port, host, family: 4, lookup: resilientIpv4Lookup }, cb);
  };

  return socket;
}

const adapter = new PrismaPg({
  connectionString,
  stream: createResilientPgStream,
  // Prisma may issue parallel relation reads on a single transaction connection.
  pipeline: true,
  max: 10,
  connectionTimeoutMillis: 10_000,
});

const prisma = new PrismaClient({
  adapter,
});

/**
 * Verifies live database connectivity without exposing connection details.
 * @returns {Promise<boolean>}
 */
export async function checkDatabaseHealth() {
  await prisma.$queryRaw`SELECT 1`;
  return true;
}

export default prisma;
