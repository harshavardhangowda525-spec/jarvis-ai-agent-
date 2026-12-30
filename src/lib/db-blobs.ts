/**
 * Big files on Cloudflare D1: evMedia and crmBackup keep working exactly as before (`data` in, `data` out),
 * while anything too big for one D1 value is stored in pieces (blob-parts.mjs).
 */
import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { INLINE_MAX, joinBlob, readMarker, splitBlob } from "./blob-parts.mjs";

type Row = { data?: unknown } | null;
type Create = { args: { data: { id?: string; data: Uint8Array } }; query: (a: never) => Promise<unknown> };

export const blobs = Prisma.defineExtension((client) => {
  const db = client as unknown as PrismaClient;
  const fill = async <T,>(row: T): Promise<T> => {
    const r = row as Row, mark = readMarker(r?.data);
    if (r && mark) {
      const parts: { n: number; data: string }[] = [];
      // one piece per request: together they can be larger than D1 sends at once
      for (let n = 0; n < mark.parts; n++) { const p = await db.blobPart.findUnique({ where: { id: `${mark.ownerId}:${n}` }, select: { n: true, data: true } }); if (p) parts.push(p); }
      r.data = joinBlob(mark, parts);
    }
    return row;
  };
  const read = async ({ args, query }: { args: unknown; query: (a: never) => Promise<unknown> }) => {
    const r = await query(args as never);
    if (Array.isArray(r)) for (const x of r) await fill(x); else await fill(r);
    return r;
  };
  const create = async ({ args, query }: Create) => {
    const bytes = args.data.data;
    if (!(bytes instanceof Uint8Array) || bytes.length <= INLINE_MAX) return query(args as never);
    const id = args.data.id ?? randomUUID(), { marker, parts } = splitBlob(id, bytes);
    try {
      for (const p of parts) await db.blobPart.create({ data: p, select: { id: true } });
      return await fill(await query({ ...args, data: { ...args.data, id, data: marker } } as never));
    } catch (e) { await db.blobPart.deleteMany({ where: { ownerId: id } }).catch(() => {}); throw e; }
  };
  // a removed file takes its pieces with it (an account's files are removed by the database itself, so check both owners)
  const remove = async ({ args, query }: { args: unknown; query: (a: never) => Promise<unknown> }) => {
    const r = await query(args as never);
    const old = new Date(Date.now() - 3600_000); // never touch a file that is being saved right now
    await db.$executeRaw`DELETE FROM "BlobPart" WHERE "createdAt" < ${old} AND "ownerId" NOT IN (SELECT "id" FROM "EvMedia") AND "ownerId" NOT IN (SELECT "id" FROM "CrmBackup")`.catch(() => {});
    return r;
  };
  const model = { create, findUnique: read, findUniqueOrThrow: read, findFirst: read, findFirstOrThrow: read, findMany: read, delete: remove, deleteMany: remove };
  return client.$extends({ name: "d1-blobs", query: { evMedia: model as never, crmBackup: model as never } }) as unknown as typeof client;
});
