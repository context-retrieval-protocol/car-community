/** A stand-in for the registry's REST API: answers by path, and records every request the portal made. */

export interface Answer {
  status?: number;
  body: unknown;
}

type Handler = (url: URL) => Answer | undefined;

export class FakeRegistry {
  readonly requests: URL[] = [];
  private readonly handlers: { pattern: RegExp; handler: Handler }[] = [];

  /** Answers GETs whose path matches; a later answer for the same path wins. */
  on(pattern: RegExp, answer: Answer | Handler): this {
    this.handlers.unshift({ pattern, handler: typeof answer === "function" ? answer : () => answer });
    return this;
  }

  requestsTo(pattern: RegExp): URL[] {
    return this.requests.filter((url) => pattern.test(url.pathname));
  }

  readonly fetch = async (input: RequestInfo | URL): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    this.requests.push(url);
    for (const { pattern, handler } of this.handlers) {
      if (!pattern.test(url.pathname)) continue;
      const answer = handler(url);
      if (!answer) continue;
      const status = answer.status ?? 200;
      const type = status >= 400 ? "application/problem+json" : "application/json";
      return new Response(JSON.stringify(answer.body), { status, headers: { "content-type": type } });
    }
    return new Response(JSON.stringify({ type: "about:blank", title: "Not found", status: 404 }), { status: 404, headers: { "content-type": "application/problem+json" } });
  };
}

export const page = <T>(items: T[], extra: { nextCursor?: string; completeness?: "complete" | "partial"; total?: number } = {}) => ({
  body: { items, completeness: extra.completeness ?? "complete", total: extra.total ?? items.length, ...(extra.nextCursor ? { nextCursor: extra.nextCursor } : {}) },
});
