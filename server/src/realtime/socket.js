import { Server } from "socket.io";
import cookieParser from "cookie-parser";
import { z } from "zod";
import env, { renderProxy } from "../config/env.js";
import { isIP } from "node:net";
import prisma from "../config/db.js";
import {
  verifyAccessToken,
  ACCESS_COOKIE_NAME,
  CSRF_COOKIE_NAME,
} from "../utils/token.js";
import { staffScope } from "../services/queue.service.js";
import { queueEvents } from "./events.js";
import { cacheEvents, redisReady } from "../config/redis.js";

const parse = cookieParser();
const subscribe = z.strictObject({ doctorId: z.uuid().optional() });
async function session(claims) {
  if (
    claims.type !== "access" ||
    !claims.familyId ||
    !claims.sub ||
    claims.exp * 1000 <= Date.now()
  )
    return false;
  return !!(await prisma.refreshToken.findFirst({
    where: {
      userId: claims.sub,
      familyId: claims.familyId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      user: { isActive: true, role: claims.role },
    },
    select: { id: true },
  }));
}
async function rooms(actor, doctorId) {
  if (actor.role === "PATIENT") {
    if (doctorId) throw Error("Forbidden");
    return ["patient:" + actor.id];
  }
  const doctors = await staffScope(actor, doctorId);
  return [
    ...new Set(
      doctors.map((d) =>
        actor.role === "DOCTOR" || doctorId
          ? "doctor:" + d.id
          : "clinic:" + d.clinicId,
      ),
    ),
  ];
}
export function attachSockets(server) {
  const limits = new Map();
  const io = new Server(server, {
    transports: ["websocket"],
    maxHttpBufferSize: 2048,
    perMessageDeflate: false,
    allowRequest(req, callback) {
      const nearest = renderProxy && req.headers["x-forwarded-for"]?.split(",").at(-1)?.trim();
      const ip = nearest && isIP(nearest) ? nearest : req.socket.remoteAddress;
      const minute = Math.floor(Date.now() / 60000);
      if (limits.get(ip)?.minute !== minute)
        limits.set(ip, { minute, count: 0 });
      const allowed =
        req.headers.origin === env.CLIENT_URL && ++limits.get(ip).count <= 60;
      callback(null, allowed);
    },
  });
  io.use(async (socket, next) => {
    try {
      const req = socket.request;
      parse(req, {}, () => {});
      const csrf = req.cookies[CSRF_COOKIE_NAME];
      if (!csrf || csrf !== socket.handshake.auth?.csrf) throw Error();
      const claims = verifyAccessToken(req.cookies[ACCESS_COOKIE_NAME]);
      if (!(await session(claims))) throw Error();
      socket.data.claims = claims;
      socket.data.actor = { id: claims.sub, role: claims.role };
      next();
    } catch {
      next(Error("SESSION_INVALID"));
    }
  });
  io.on("connection", (socket) => {
    const { claims, actor } = socket.data;
    let count = 0,
      joining = false;
    const interval = setInterval(async () => {
      count = 0;
      try {
        if (!(await session(claims))) return socket.disconnect(true);
        if (socket.data.scope && !joining) await join(socket.data.scope);
      } catch {
        socket.disconnect(true);
      }
    }, 60000);
    const expiry = setTimeout(
      () => {
        socket.emit("session:expired");
        socket.disconnect(true);
      },
      Math.max(0, claims.exp * 1000 - Date.now()),
    );
    socket.on("disconnect", () => {
      clearInterval(interval);
      clearTimeout(expiry);
    });
    socket.onAny((event) => {
      if (++count > 15 || event !== "queue:subscribe") socket.disconnect(true);
    });
    async function join(scope) {
      const names = await rooms(actor, scope.doctorId);
      const changed =
        socket.data.scope &&
        (socket.rooms.size !== names.length + 1 ||
          names.some((name) => !socket.rooms.has(name)));
      for (const old of socket.rooms)
        if (old !== socket.id && !names.includes(old)) socket.leave(old);
      if (socket.connected) await socket.join(names);
      if (changed) socket.emit("queue:updated", { sequence: ++sequence });
    }
    socket.on("queue:subscribe", async (input, ack) => {
      if (typeof ack !== "function" || joining || count > 15)
        return socket.disconnect(true);
      joining = true;
      try {
        const scope = subscribe.parse(input);
        if (!(await session(claims))) return socket.disconnect(true);
        await join(scope);
        socket.data.scope = scope;
        ack({ ok: true });
      } catch {
        ack({ ok: false });
      } finally {
        joining = false;
      }
    });
  });
  // Events are invalidations only. Names, appointment IDs, tokens and medical
  // data never travel over the socket. REST rechecks access on every snapshot.
  let sequence = 0;
  const commit = async ({ clinicId, doctorId, patientId }) => {
    try {
      const active = await prisma.appointment.findMany({
        where: {
          doctorId,
          clinicId,
          status: { in: ["CHECKED_IN", "IN_PROGRESS"] },
        },
        select: { patientId: true },
        distinct: ["patientId"],
      });
      const targets = [
        "doctor:" + doctorId,
        "clinic:" + clinicId,
        "patient:" + patientId,
        ...active.map((a) => "patient:" + a.patientId),
      ];
      io.to(targets).emit("queue:updated", { sequence: ++sequence });
    } catch {
      io.disconnectSockets(true);
    }
  };
  const revoke = (familyId) => {
    for (const socket of io.sockets.sockets.values())
      if (socket.data.claims.familyId === familyId) socket.disconnect(true);
  };
  let ready;
  const cache = () => {
    // Redis retry notifications should trigger only one fallback per outage.
    const next = redisReady();
    if (ready !== next) {
      ready = next;
      io.emit("queue:updated", { sequence: ++sequence });
    }
  };
  queueEvents.on("commit", commit);
  queueEvents.on("revoked", revoke);
  cacheEvents.on("change", cache);
  const cleanup = setInterval(() => {
    for (const [ip, v] of limits)
      if (v.minute < Math.floor(Date.now() / 60000)) limits.delete(ip);
  }, 60000);
  cleanup.unref();
  return {
    io,
    close() {
      clearInterval(cleanup);
      queueEvents.off("commit", commit);
      queueEvents.off("revoked", revoke);
      cacheEvents.off("change", cache);
      io.disconnectSockets(true);
      io.engine.close();
    },
  };
}
