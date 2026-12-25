/**
 * Where the registry serving this page is mounted: "" at the root of its host, or a path such as /teams/a. The
 * registry says so with a <base href> in the page it serves; without one, as under the development server, the
 * portal is at the root.
 */
export function basePath(doc: Document = document): string {
  if (!doc.querySelector("base[href]")) return "";
  return new URL(doc.baseURI).pathname.replace(/\/+$/, "");
}

/** The registry's own address, where its API and sign-in answer: the page's origin and the base path. */
export function registryBaseUrl(doc: Document = document): string {
  return `${window.location.origin}${basePath(doc)}`;
}
