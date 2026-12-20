import { randomUUID } from "node:crypto";
import prisma from "../src/config/db.js";
import { signAccessToken } from "../src/utils/token.js";

export async function fixtureSession({ sub, role }) {
  const familyId = randomUUID();
  await prisma.refreshToken.create({
    data: {
      familyId,
      userId: sub,
      tokenHash: randomUUID(),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  return signAccessToken({ sub, role, familyId });
}
export async function withSession(user) {
  return {
    ...user,
    access: await fixtureSession({ sub: user.id, role: user.role }),
  };
}
