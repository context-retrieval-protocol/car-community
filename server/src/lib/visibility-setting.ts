import type { Visibility } from "./contract-types.js";

/** How the database keeps visibility: a level and, for groups, their names. */
export interface StoredVisibility {
  visibilityLevel: "public" | "signed_in" | "groups";
  visibilityGroups: string[];
}

/** Visibility (F17) between the API's form ({ level: "signed-in" }) and the database's (signed_in). */
export const VisibilitySetting = {
  fromStored(row: StoredVisibility): Visibility {
    if (row.visibilityLevel === "groups") return { level: "groups", groups: row.visibilityGroups };
    return { level: row.visibilityLevel === "signed_in" ? "signed-in" : "public" };
  },

  toStored(visibility: Visibility): StoredVisibility {
    return {
      visibilityLevel: visibility.level === "signed-in" ? "signed_in" : visibility.level,
      visibilityGroups: visibility.level === "groups" ? [...new Set(visibility.groups ?? [])] : [],
    };
  },
};
