export function isCatalogEntryRemovedByProvider(entry) {
    return entry.status === "removed" || (entry.status === "disabled" && entry.quarantineReason === "mcp_tool_removed");
}
export function isCatalogEntryOffered(entry) {
    return entry.status === "active" || entry.status === "quarantined";
}
export function isCatalogEntryBlocked(entry) {
    return !isCatalogEntryOffered(entry) && !isCatalogEntryRemovedByProvider(entry);
}
//# sourceMappingURL=tool-catalog-availability.js.map