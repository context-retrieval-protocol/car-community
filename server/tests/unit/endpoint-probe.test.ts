import { createServer, request as httpRequest, type Server } from "node:http";
import { createServer as createTcpServer, type AddressInfo, type Server as TcpServer } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addressRule, isAllowableNetwork, isPublicAddress, parseNetwork } from "../../src/lib/net/address-policy.js";
import { SafeEndpointProbe } from "../../src/lib/net/endpoint-probe.js";

describe("isPublicAddress", () => {
  it.each(["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"])("lets %s through", (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });

  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "100.64.0.1",
    "169.254.169.254",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::",
    "fd00:ec2::254",
    "fe80::1",
    "::ffff:10.0.0.1",
    "::ffff:169.254.169.254",
    "not an address",
  ])("refuses %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });
});

describe("Private networks an administrator allows (N6, decision 23)", () => {
  it("lets in public addresses and the allowed private networks, and nothing else", () => {
    const allowed = addressRule(["10.20.0.0/16", "fd00:1::/48"]);
    expect(allowed("8.8.8.8")).toBe(true);
    expect(allowed("10.20.3.4")).toBe(true);
    expect(allowed("fd00:1::5")).toBe(true);
    expect(allowed("10.21.0.1")).toBe(false);
    expect(allowed("192.168.1.1")).toBe(false);
  });

  it("never opens loopback, link-local or reserved space, whatever the settings say", () => {
    const allowed = addressRule(["127.0.0.0/8", "169.254.0.0/16", "0.0.0.0/0", "::/0", "fe80::/10", "not a network"]);
    for (const address of ["127.0.0.1", "169.254.169.254", "10.0.0.1", "::1", "fe80::1"]) expect(allowed(address)).toBe(false);
  });

  it("allows only networks wholly inside the private ranges", () => {
    const allowable = (cidr: string) => {
      const network = parseNetwork(cidr);
      return Boolean(network && isAllowableNetwork(network));
    };
    for (const cidr of ["10.0.0.0/8", "10.20.0.0/16", "172.16.4.0/24", "192.168.0.0/16", "100.64.0.0/10", "fc00::/7", "fd12:3456::/32"]) expect(allowable(cidr)).toBe(true);
    for (const cidr of ["10.0.0.0/7", "172.0.0.0/8", "127.0.0.0/8", "169.254.0.0/16", "8.8.8.0/24", "fe80::/10", "10.0.0.0", "10.0.0.0/33", "x/8"]) expect(allowable(cidr)).toBe(false);
  });
});

describe("SafeEndpointProbe", () => {
  let server: Server;
  let port: number;
  const hits: string[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      hits.push(req.url ?? "");
      if (req.url === "/redirect") {
        res.writeHead(302, { Location: "/elsewhere" }).end();
      } else if (req.url === "/silent") {
        // Never answers.
      } else {
        res.writeHead(405).end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  /** A probe that reaches the local test server as if it were a public host. */
  const local = (lookups: string[] = []) =>
    new SafeEndpointProbe({
      lookup: async (host) => {
        lookups.push(host);
        return [{ address: "127.0.0.1", family: 4 }];
      },
      request: (options, onResponse) => httpRequest({ ...options, port }, onResponse),
      isAllowed: () => true,
      timeoutMs: 300,
    });

  /** A probe whose name resolves to a private address, with the networks an administrator allowed. */
  const inside = (address: string, allowed: string[]) =>
    new SafeEndpointProbe(
      { lookup: async () => [{ address, family: 4 }], request: (options, onResponse) => httpRequest({ ...options, host: "127.0.0.1", port }, onResponse), timeoutMs: 300 },
      async () => allowed,
    );

  it("reaches a private address in a network an administrator allowed, and no other", async () => {
    expect(await inside("10.20.0.5", ["10.20.0.0/16"]).probe("https://gateway.internal.example/mcp")).toEqual({ answered: true, detail: "Answered with HTTP 405." });
    expect((await inside("10.21.0.5", ["10.20.0.0/16"]).probe("https://gateway.internal.example/mcp")).answered).toBe(false);
    expect((await inside("127.0.0.1", ["127.0.0.0/8"]).probe("https://gateway.internal.example/mcp")).answered).toBe(false);
  });

  it("counts any HTTP answer as answering, a 405 included", async () => {
    expect(await local().probe("https://context.acme.example/mcp")).toEqual({ answered: true, detail: "Answered with HTTP 405." });
  });

  it("never follows a redirect", async () => {
    hits.length = 0;
    expect((await local().probe("https://context.acme.example/redirect")).answered).toBe(true);
    expect(hits).toEqual(["/redirect"]);
  });

  it("gives up after its time limit", async () => {
    expect(await local().probe("https://context.acme.example/silent")).toEqual({ answered: false, detail: "No answer within five seconds." });
  });

  it("gives up after its time limit even while a slow server keeps sending", async () => {
    // Bytes keep arriving, so the connection never goes idle; only the overall limit ends the wait.
    // A valid start, then one header value that never ends.
    const drip: TcpServer = createTcpServer((socket) => {
      socket.write("HTTP/1.1 200 OK\r\nX-Slow: ");
      const timer = setInterval(() => socket.write("a"), 50);
      socket.on("close", () => clearInterval(timer));
      socket.on("error", () => clearInterval(timer));
    });
    await new Promise<void>((resolve) => drip.listen(0, "127.0.0.1", resolve));
    const dripPort = (drip.address() as AddressInfo).port;
    const probe = new SafeEndpointProbe({
      lookup: async () => [{ address: "127.0.0.1", family: 4 }],
      request: (options, onResponse) => httpRequest({ ...options, port: dripPort }, onResponse),
      isAllowed: () => true,
      timeoutMs: 300,
    });
    const started = Date.now();
    expect((await probe.probe("https://context.acme.example/mcp")).answered).toBe(false);
    expect(Date.now() - started).toBeLessThan(2000);
    drip.close();
  });

  it("looks the name up once", async () => {
    const lookups: string[] = [];
    await local(lookups).probe("https://context.acme.example/mcp");
    expect(lookups).toEqual(["context.acme.example"]);
  });

  it("refuses anything but HTTPS, and addresses that are not web addresses", async () => {
    expect(await local().probe("http://context.acme.example/mcp")).toEqual({ answered: false, detail: "Only HTTPS addresses are checked." });
    expect((await local().probe("not a url")).answered).toBe(false);
  });

  const resolvingTo = (...addresses: string[]) =>
    new SafeEndpointProbe({ lookup: async () => addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })), timeoutMs: 300 });

  it.each([["a private address", ["10.0.0.5"]], ["the cloud metadata address", ["169.254.169.254"]], ["the registry's own host", ["127.0.0.1"]], ["one private address among public ones", ["8.8.8.8", "10.0.0.5"]]])(
    "refuses a name that resolves to %s, without connecting",
    async (_name, addresses) => {
      expect(await resolvingTo(...addresses).probe("https://context.acme.example/mcp")).toEqual({ answered: false, detail: "The address is not on the public internet." });
    },
  );

  it("says so when the name does not resolve", async () => {
    const probe = new SafeEndpointProbe({ lookup: async () => Promise.reject(Object.assign(new Error("nx"), { code: "ENOTFOUND" })) });
    expect(await probe.probe("https://nothing.acme.example/mcp")).toEqual({ answered: false, detail: "The name does not resolve." });
  });

  it("tells a failed lookup apart from a name that does not exist", async () => {
    const probe = new SafeEndpointProbe({ lookup: async () => Promise.reject(Object.assign(new Error("busy"), { code: "EAI_AGAIN" })) });
    expect(await probe.probe("https://context.acme.example/mcp")).toEqual({ answered: false, detail: "The name could not be looked up just now. Check again shortly." });
  });
});
