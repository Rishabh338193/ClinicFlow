// Pure checks keep environment errors free of credentials.
export function validProduction(config) {
  try {
    const pg = new URL(config.DATABASE_URL);
    const mongo = new URL(config.MONGODB_URI);
    const redis = new URL(config.REDIS_URL);
    return Boolean(
      config.CLIENT_URL.startsWith("https://") &&
      ["postgresql:", "postgres:"].includes(pg.protocol) &&
      pg.searchParams.get("sslmode") === "verify-full" &&
      !pg.searchParams.has("ssl") &&
      ["mongodb:", "mongodb+srv:"].includes(mongo.protocol) &&
      mongo.username &&
      mongo.password &&
      (mongo.protocol === "mongodb+srv:" ||
        mongo.searchParams.get("tls") === "true") &&
      ![...mongo.searchParams].some(
        ([k, v]) =>
          (/^(ssl|tls)$/i.test(k) && v !== "true") ||
          (/^tls(insecure|allowinvalid)/i.test(k) && v !== "false"),
      ) &&
      redis.protocol === "rediss:" &&
      redis.password &&
      !config.JWT_ACCESS_SECRET.toLowerCase().includes("replace_") &&
      !config.JWT_REFRESH_SECRET.toLowerCase().includes("replace_"),
    );
  } catch {
    return false;
  }
}
