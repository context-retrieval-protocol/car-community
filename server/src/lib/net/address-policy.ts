import { BlockList, isIP } from "node:net";

/**
 * Addresses the registry never connects to on a publisher's behalf: its own host and network, private and shared
 * ranges, link-local (which holds cloud metadata services such as 169.254.169.254), multicast and reserved space.
 * A publisher's endpoint must be reachable on the public internet.
 */
const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(network, prefix, "ipv4");
}
// IPv4-mapped addresses (::ffff:a.b.c.d) are checked against the IPv4 rules by the block list itself. Their range is
// not listed: it would match every IPv4 address.
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  blocked.addSubnet(network, prefix, "ipv6");
}

/** True when the address is on the public internet. An IPv4 address written as IPv6 is judged as IPv4. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return false;
  return !blocked.check(address, family === 4 ? "ipv4" : "ipv6");
}

/**
 * The private ranges an administrator may let endpoint checks reach (N6, decision 23): an organization's own networks.
 * Loopback, link-local (cloud metadata), multicast and documentation space stay out of reach whatever the settings.
 */
const ALLOWABLE: [string, number, "ipv4" | "ipv6"][] = [
  ["10.0.0.0", 8, "ipv4"],
  ["172.16.0.0", 12, "ipv4"],
  ["192.168.0.0", 16, "ipv4"],
  ["100.64.0.0", 10, "ipv4"],
  ["fc00::", 7, "ipv6"],
];

export interface Network {
  address: string;
  prefix: number;
  family: "ipv4" | "ipv6";
}

/** A CIDR network, a.b.c.d/n or an IPv6 one; undefined when it is not one. */
export function parseNetwork(cidr: string): Network | undefined {
  const match = /^([^/\s]+)\/(\d{1,3})$/.exec(cidr.trim());
  if (!match) return undefined;
  const address = match[1] as string;
  const prefix = Number(match[2]);
  const version = isIP(address);
  if (version === 0 || prefix > (version === 4 ? 32 : 128)) return undefined;
  return { address, prefix, family: version === 4 ? "ipv4" : "ipv6" };
}

/** True when the whole network lies inside one of the ranges an administrator may allow. */
export function isAllowableNetwork(network: Network): boolean {
  return ALLOWABLE.some(([base, size, family]) => {
    if (family !== network.family || network.prefix < size) return false;
    const range = new BlockList();
    range.addSubnet(base, size, family);
    return range.check(network.address, family);
  });
}

/**
 * The address rule for endpoint checks: public addresses, and addresses in the private networks an administrator
 * allowed. Networks outside the allowable ranges are ignored, so a bad setting can never open loopback or metadata.
 */
export function addressRule(allowedNetworks: string[]): (address: string) => boolean {
  const allowed = new BlockList();
  for (const network of allowedNetworks.map(parseNetwork)) {
    if (network && isAllowableNetwork(network)) allowed.addSubnet(network.address, network.prefix, network.family);
  }
  return (address) => {
    if (isPublicAddress(address)) return true;
    const family = isIP(address);
    return family !== 0 && allowed.check(address, family === 4 ? "ipv4" : "ipv6");
  };
}
