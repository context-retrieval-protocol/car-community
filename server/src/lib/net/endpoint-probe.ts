import { lookup as dnsLookup } from "node:dns/promises";
import type { ClientRequest, IncomingMessage } from "node:http";
import type { RequestOptions } from "node:https";
import { request as httpsRequest } from "node:https";
import { addressRule, isPublicAddress } from "./address-policy.js";

/** What a probe of a publisher's endpoint found. */
export interface ProbeResult {
  answered: boolean;
  /** Why not, in words a publisher can act on; or the HTTP status when it answered. */
  detail: string;
}

/** Asks whether an MCP endpoint answers. Checks and tests depend on this alone. */
export interface EndpointProbe {
  probe(uri: string): Promise<ProbeResult>;
}

/** What the probe uses to reach the network. Tests swap these to reach a local server; nothing else should. */
export interface ProbeNetwork {
  lookup: (host: string) => Promise<{ address: string; family: number }[]>;
  request: (options: RequestOptions, onResponse: (res: IncomingMessage) => void) => ClientRequest;
  isAllowed: (address: string) => boolean;
  timeoutMs: number;
}

const DEFAULT_NETWORK: ProbeNetwork = {
  lookup: (host) => dnsLookup(host, { all: true, verbatim: true }),
  request: (options, onResponse) => httpsRequest(options, onResponse),
  isAllowed: isPublicAddress,
  timeoutMs: 5000,
};

/**
 * The safe fetcher for publishers' endpoints. It sends one request, and only to the public internet:
 * - HTTPS only;
 * - one DNS lookup, and every address it returns must be public, so a name that points inside the registry's network
 *   is refused; the connection then goes to the address checked, never to a second lookup;
 * - no redirects followed: any HTTP answer counts as answering;
 * - five seconds in all; the body is never read.
 */
export class SafeEndpointProbe implements EndpointProbe {
  private readonly net: ProbeNetwork;

  /**
   * allowedNetworks gives the private networks an administrator allowed (N6), read for each check so a change to the
   * settings applies at once. Without it, or when the network is given whole, only public addresses are reached.
   */
  constructor(
    network: Partial<ProbeNetwork> = {},
    private readonly allowedNetworks?: () => Promise<string[]>,
  ) {
    this.net = { ...DEFAULT_NETWORK, ...network };
  }

  async probe(uri: string): Promise<ProbeResult> {
    const { timeoutMs } = this.net;
    let url: URL;
    try {
      url = new URL(uri);
    } catch {
      return { answered: false, detail: "This is not a web address." };
    }
    if (url.protocol !== "https:") return { answered: false, detail: "Only HTTPS addresses are checked." };
    const host = url.hostname.replace(/^\[|\]$/g, "");
    let addresses: { address: string; family: number }[];
    try {
      addresses = await withTimeout(this.net.lookup(host), timeoutMs);
    } catch (error) {
      // A name that does not exist is the publisher's to fix; any other failure is the lookup's, and passes.
      const code = (error as NodeJS.ErrnoException).code ?? "";
      return {
        answered: false,
        detail: code === "ENOTFOUND" || code === "ENODATA" ? "The name does not resolve." : "The name could not be looked up just now. Check again shortly.",
      };
    }
    const isAllowed = this.allowedNetworks ? addressRule(await this.allowedNetworks()) : this.net.isAllowed;
    if (!addresses.length || addresses.some((a) => !isAllowed(a.address))) {
      return { answered: false, detail: "The address is not on the public internet." };
    }
    const target = addresses[0] as { address: string; family: number };
    return new Promise<ProbeResult>((resolve) => {
      const req = this.net.request(
        {
          host,
          servername: /^\d|:/.test(host) ? undefined : host,
          port: url.port || 443,
          path: `${url.pathname}${url.search}`,
          method: "GET",
          headers: { Accept: "application/json, text/event-stream", "User-Agent": "car-community-endpoint-check" },
          // The connection goes to the address already checked.
          lookup: (_name, options, callback) => {
            if ((options as { all?: boolean }).all) (callback as (e: null, a: { address: string; family: number }[]) => void)(null, [target]);
            else (callback as (e: null, a: string, f: number) => void)(null, target.address, target.family);
          },
          timeout: timeoutMs,
        },
        (res) => {
          resolve({ answered: true, detail: `Answered with HTTP ${res.statusCode}.` });
          res.destroy();
          req.destroy();
        },
      );
      const timer = setTimeout(() => req.destroy(new Error("timeout")), timeoutMs);
      req.on("timeout", () => req.destroy(new Error("timeout")));
      req.on("error", (error) =>
        resolve({ answered: false, detail: error.message === "timeout" ? "No answer within five seconds." : "No answer from this address." }),
      );
      req.on("close", () => clearTimeout(timer));
      req.end();
    });
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([promise, new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms).unref())]);
}
