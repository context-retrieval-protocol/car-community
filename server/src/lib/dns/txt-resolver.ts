import { Resolver } from "node:dns/promises";

/** The TXT records at a name, each joined from its strings; an empty list when the name has none. */
export interface TxtResolver {
  txt(name: string): Promise<string[]>;
}

/** Answers that mean "no such record", as opposed to a lookup that failed. */
const NO_RECORD = new Set(["ENODATA", "ENOTFOUND"]);

/**
 * TXT lookups through the system's DNS resolver, each bounded: one query of at most five seconds, one retry. A name
 * without the record answers an empty list; any other failure throws, so a check can say the lookup failed.
 */
export class DnsTxtResolver implements TxtResolver {
  private readonly resolver = new Resolver({ timeout: 5000, tries: 2 });

  async txt(name: string): Promise<string[]> {
    try {
      return (await this.resolver.resolveTxt(name)).map((chunks) => chunks.join(""));
    } catch (error) {
      if (NO_RECORD.has((error as NodeJS.ErrnoException).code ?? "")) return [];
      throw error;
    }
  }
}
