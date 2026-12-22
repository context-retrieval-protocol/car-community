import { randomBytes } from "node:crypto";

/**
 * The DNS TXT record that proves control of a namespace (F18): a random value under _car-challenge.<namespace>.
 */
export const NamespaceChallenge = {
  for(namespace: string): { name: string; value: string } {
    return { name: `_car-challenge.${namespace}`, value: `car-verification=${randomBytes(16).toString("hex")}` };
  },
};
