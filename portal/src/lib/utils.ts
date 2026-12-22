import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The text styles from index.css are sizes, not colours: without this, merging drops them beside a text colour.
const twMerge = extendTailwindMerge({ extend: { classGroups: { "font-size": ["text-small", "text-code"] } } });

/** Joins class names, letting later Tailwind classes override earlier ones. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
