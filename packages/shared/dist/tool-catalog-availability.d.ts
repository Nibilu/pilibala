import type { ToolCatalogEntryStatus } from "./constants.js";
type CatalogEntryState = {
    status: ToolCatalogEntryStatus;
    quarantineReason?: string | null;
};
export declare function isCatalogEntryRemovedByProvider(entry: CatalogEntryState): boolean;
export declare function isCatalogEntryOffered(entry: CatalogEntryState): boolean;
export declare function isCatalogEntryBlocked(entry: CatalogEntryState): boolean;
export {};
//# sourceMappingURL=tool-catalog-availability.d.ts.map