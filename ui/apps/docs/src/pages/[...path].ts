import type { APIRoute, GetStaticPaths } from "astro";

import { docsLlms } from "@/lib/source";

export const prerender = true;

export const getStaticPaths = (async () => {
  const files = await docsLlms.files();
  const paths: { params: { path: string } }[] = [];

  for (const path of files) {
    paths.push({ params: { path: decodeURI(path.slice(1)) } });
  }

  return paths;
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ params }) => {
  const response = await docsLlms.serve(`/${params.path}`);

  return response ?? new Response("Not found", { status: 404 });
};
