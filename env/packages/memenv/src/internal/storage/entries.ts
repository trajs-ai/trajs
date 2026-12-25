import type { FileSystemTypes } from "@trajs/env";
import { Effect, Option, Stream } from "effect";
import type { SqlClient } from "effect/sql/SqlClient";

import type { Cursor } from "#/internal/storage/blocks.ts";

type Entry = Cursor & { readonly path: string; readonly modified: number } & (
    | { readonly type: "file"; readonly body: string }
    | { readonly type: "directory"; readonly body: null }
  );

const pageSize = 128;

export const make = (sql: SqlClient) => {
  const tree = (path: string) => {
    const base = path === "/" ? "" : path;

    return sql`(path = ${path} OR (path >= ${base + "/"} AND path < ${base + "0"}))`;
  };

  const lookup = (path: string) =>
    sql<Entry>`SELECT * FROM entry WHERE path = ${path}`.pipe(Effect.map((rows) => rows.at(0)));

  const children = (path: string) =>
    sql<
      Pick<Entry, "path" | "type">
    >`SELECT path, type FROM entry WHERE parent = ${path} ORDER BY path`;

  const hasChildren = (path: string) =>
    sql`SELECT 1 FROM entry WHERE parent = ${path} LIMIT 1`.pipe(
      Effect.map((rows) => rows.length > 0),
    );

  const walk = (path: string, type?: FileSystemTypes.EntryType, depth?: number, size?: string) => {
    const limit =
      depth === undefined
        ? sql``
        : depth === 0
          ? sql`AND path = ${path}`
          : sql`AND length(path) - length(replace(path, '/', '')) <= ${depth + (path === "/" ? 0 : path.split("/").length - 1)}`;

    const amount = size ? Math.abs(Number.parseInt(size, 10)) : 0;

    const bytes = !size
      ? sql``
      : size[0] === "+"
        ? sql`AND size > ${amount}`
        : size[0] === "-"
          ? sql`AND size < ${amount}`
          : sql`AND size = ${amount}`;

    const filter = type ? sql`AND type = ${type}` : sql``;

    return Stream.paginate("", (cursor) =>
      sql<{
        path: string;
      }>`SELECT path FROM entry WHERE ${tree(path)} AND path > ${cursor} ${filter} ${limit} ${bytes}
        ORDER BY path LIMIT ${pageSize}`.pipe(
        Effect.map(
          (rows) =>
            [
              rows,
              rows.length === pageSize ? Option.some(rows[pageSize - 1].path) : Option.none(),
            ] as const,
        ),
      ),
    ).pipe(Stream.map((row) => row.path));
  };

  const directory = (path: string, parent: string, modified: number) =>
    sql`INSERT INTO entry (path, parent, type, modified)
        VALUES (${path}, ${parent}, 'directory', ${modified})`;

  const file = (
    path: string,
    parent: string,
    body: string,
    modified: number,
    { size, lines, partial }: Cursor,
  ) =>
    sql`INSERT INTO entry (path, parent, type, body, size, modified, lines, partial)
        VALUES (${path}, ${parent}, 'file', ${body}, ${size}, ${modified}, ${lines}, ${partial})`;

  const update = (path: string, modified: number, { size, lines, partial }: Cursor) =>
    sql`UPDATE entry SET size = ${size}, lines = ${lines}, partial = ${partial},
        modified = ${modified} WHERE path = ${path}`;

  const unlink = (path: string) => sql`DELETE FROM entry WHERE path = ${path}`;

  const remove = (path: string) => sql`DELETE FROM entry WHERE ${tree(path)}`;

  const rename = (source: string, target: string, parent: string) =>
    sql`UPDATE entry SET
          path = ${target} || substr(path, length(${source}) + 1),
          parent = CASE WHEN path = ${source} THEN ${parent}
            ELSE ${target} || substr(parent, length(${source}) + 1) END
        WHERE ${tree(source)}`;

  return {
    lookup,
    children,
    hasChildren,
    walk,
    directory,
    file,
    update,
    unlink,
    remove,
    rename,
  };
};
