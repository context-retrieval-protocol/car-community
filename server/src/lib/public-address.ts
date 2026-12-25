/**
 * An address on this registry, kept under the path of its public address: with PUBLIC_URL https://host/teams/a,
 * "auth/callback" is https://host/teams/a/auth/callback. A leading slash on the path is ignored, so a registry
 * served under a path never builds an address outside it.
 */
export function addressUnder(publicUrl: string | URL, path: string): URL {
  const base = new URL(publicUrl);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  base.search = "";
  base.hash = "";
  return new URL(path.replace(/^\/+/, ""), base);
}
