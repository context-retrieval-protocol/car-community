import { randomBytes } from "node:crypto";

/**
 * The DNS TXT record that proves control of a namespace (F18), as the portal shows it: a random value at
 * _car.<namespace>.
 */
export const NamespaceChallenge = {
  for(namespace: string): { name: string; value: string } {
    return { name: `_car.${namespace}`, value: `car-verify=${randomBytes(12).toString("base64url")}` };
  },
};
