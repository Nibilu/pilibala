import type { AiConnectionRouterSelection } from "@pilibalaai/shared";
export declare const aiConnectionPools: import("drizzle-orm/pg-core").PgTableWithColumns<{
    name: "ai_connection_pools";
    schema: undefined;
    columns: {
        id: import("drizzle-orm/pg-core").PgColumn<{
            name: "id";
            tableName: "ai_connection_pools";
            dataType: "string";
            columnType: "PgUUID";
            data: string;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: true;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        companyId: import("drizzle-orm/pg-core").PgColumn<{
            name: "company_id";
            tableName: "ai_connection_pools";
            dataType: "string";
            columnType: "PgUUID";
            data: string;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        pluginKey: import("drizzle-orm/pg-core").PgColumn<{
            name: "plugin_key";
            tableName: "ai_connection_pools";
            dataType: "string";
            columnType: "PgText";
            data: string;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: [string, ...string[]];
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        config: import("drizzle-orm/pg-core").PgColumn<{
            name: "config";
            tableName: "ai_connection_pools";
            dataType: "json";
            columnType: "PgJsonb";
            data: {
                name: string;
                enabled: boolean;
                mode: "round_robin" | "usage_aware";
                thresholdPercent: number;
                members: {
                    id: string;
                    binding: {
                        provider: "anthropic" | "github" | "google" | "openai" | "openrouter" | "xai";
                        method: "api_key" | "subscription";
                        mode: "shared";
                        connectionId: string;
                        grantId: string;
                    } | {
                        provider: "anthropic" | "github" | "google" | "openai" | "openrouter" | "xai";
                        method: "api_key" | "subscription";
                        mode: "delegated";
                        connectionId: string;
                        grantId: string;
                    };
                    profile: {
                        provider: "acpx" | "codex" | "opencode";
                        acpxAgent?: "claude" | "grok" | undefined;
                        model: string;
                        effort?: string | undefined;
                    };
                }[];
            };
            driverParam: unknown;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {
            $type: {
                name: string;
                enabled: boolean;
                mode: "round_robin" | "usage_aware";
                thresholdPercent: number;
                members: {
                    id: string;
                    binding: {
                        provider: "anthropic" | "github" | "google" | "openai" | "openrouter" | "xai";
                        method: "api_key" | "subscription";
                        mode: "shared";
                        connectionId: string;
                        grantId: string;
                    } | {
                        provider: "anthropic" | "github" | "google" | "openai" | "openrouter" | "xai";
                        method: "api_key" | "subscription";
                        mode: "delegated";
                        connectionId: string;
                        grantId: string;
                    };
                    profile: {
                        provider: "acpx" | "codex" | "opencode";
                        acpxAgent?: "claude" | "grok" | undefined;
                        model: string;
                        effort?: string | undefined;
                    };
                }[];
            };
        }>;
        revision: import("drizzle-orm/pg-core").PgColumn<{
            name: "revision";
            tableName: "ai_connection_pools";
            dataType: "number";
            columnType: "PgInteger";
            data: number;
            driverParam: string | number;
            notNull: true;
            hasDefault: true;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        createdAt: import("drizzle-orm/pg-core").PgColumn<{
            name: "created_at";
            tableName: "ai_connection_pools";
            dataType: "date";
            columnType: "PgTimestamp";
            data: Date;
            driverParam: string;
            notNull: true;
            hasDefault: true;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        updatedAt: import("drizzle-orm/pg-core").PgColumn<{
            name: "updated_at";
            tableName: "ai_connection_pools";
            dataType: "date";
            columnType: "PgTimestamp";
            data: Date;
            driverParam: string;
            notNull: true;
            hasDefault: true;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
    };
    dialect: 'pg';
}>;
export declare const aiConnectionRouterCursors: import("drizzle-orm/pg-core").PgTableWithColumns<{
    name: "ai_connection_router_cursors";
    schema: undefined;
    columns: {
        poolId: import("drizzle-orm/pg-core").PgColumn<{
            name: "pool_id";
            tableName: "ai_connection_router_cursors";
            dataType: "string";
            columnType: "PgUUID";
            data: string;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: true;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        companyId: import("drizzle-orm/pg-core").PgColumn<{
            name: "company_id";
            tableName: "ai_connection_router_cursors";
            dataType: "string";
            columnType: "PgUUID";
            data: string;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        lastMemberId: import("drizzle-orm/pg-core").PgColumn<{
            name: "last_member_id";
            tableName: "ai_connection_router_cursors";
            dataType: "string";
            columnType: "PgText";
            data: string;
            driverParam: string;
            notNull: false;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: [string, ...string[]];
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        version: import("drizzle-orm/pg-core").PgColumn<{
            name: "version";
            tableName: "ai_connection_router_cursors";
            dataType: "number";
            columnType: "PgInteger";
            data: number;
            driverParam: string | number;
            notNull: true;
            hasDefault: true;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
    };
    dialect: 'pg';
}>;
export declare const aiConnectionTaskPins: import("drizzle-orm/pg-core").PgTableWithColumns<{
    name: "ai_connection_task_pins";
    schema: undefined;
    columns: {
        id: import("drizzle-orm/pg-core").PgColumn<{
            name: "id";
            tableName: "ai_connection_task_pins";
            dataType: "string";
            columnType: "PgUUID";
            data: string;
            driverParam: string;
            notNull: true;
            hasDefault: true;
            isPrimaryKey: true;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        companyId: import("drizzle-orm/pg-core").PgColumn<{
            name: "company_id";
            tableName: "ai_connection_task_pins";
            dataType: "string";
            columnType: "PgUUID";
            data: string;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        poolId: import("drizzle-orm/pg-core").PgColumn<{
            name: "pool_id";
            tableName: "ai_connection_task_pins";
            dataType: "string";
            columnType: "PgUUID";
            data: string;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        agentId: import("drizzle-orm/pg-core").PgColumn<{
            name: "agent_id";
            tableName: "ai_connection_task_pins";
            dataType: "string";
            columnType: "PgUUID";
            data: string;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        taskKey: import("drizzle-orm/pg-core").PgColumn<{
            name: "task_key";
            tableName: "ai_connection_task_pins";
            dataType: "string";
            columnType: "PgText";
            data: string;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: [string, ...string[]];
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        selection: import("drizzle-orm/pg-core").PgColumn<{
            name: "selection";
            tableName: "ai_connection_task_pins";
            dataType: "json";
            columnType: "PgJsonb";
            data: AiConnectionRouterSelection;
            driverParam: unknown;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {
            $type: AiConnectionRouterSelection;
        }>;
        member: import("drizzle-orm/pg-core").PgColumn<{
            name: "member";
            tableName: "ai_connection_task_pins";
            dataType: "json";
            columnType: "PgJsonb";
            data: {
                id: string;
                binding: {
                    provider: "anthropic" | "github" | "google" | "openai" | "openrouter" | "xai";
                    method: "api_key" | "subscription";
                    mode: "shared";
                    connectionId: string;
                    grantId: string;
                } | {
                    provider: "anthropic" | "github" | "google" | "openai" | "openrouter" | "xai";
                    method: "api_key" | "subscription";
                    mode: "delegated";
                    connectionId: string;
                    grantId: string;
                };
                profile: {
                    provider: "acpx" | "codex" | "opencode";
                    acpxAgent?: "claude" | "grok" | undefined;
                    model: string;
                    effort?: string | undefined;
                };
            };
            driverParam: unknown;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {
            $type: {
                id: string;
                binding: {
                    provider: "anthropic" | "github" | "google" | "openai" | "openrouter" | "xai";
                    method: "api_key" | "subscription";
                    mode: "shared";
                    connectionId: string;
                    grantId: string;
                } | {
                    provider: "anthropic" | "github" | "google" | "openai" | "openrouter" | "xai";
                    method: "api_key" | "subscription";
                    mode: "delegated";
                    connectionId: string;
                    grantId: string;
                };
                profile: {
                    provider: "acpx" | "codex" | "opencode";
                    acpxAgent?: "claude" | "grok" | undefined;
                    model: string;
                    effort?: string | undefined;
                };
            };
        }>;
        createdAt: import("drizzle-orm/pg-core").PgColumn<{
            name: "created_at";
            tableName: "ai_connection_task_pins";
            dataType: "date";
            columnType: "PgTimestamp";
            data: Date;
            driverParam: string;
            notNull: true;
            hasDefault: true;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
    };
    dialect: 'pg';
}>;
//# sourceMappingURL=ai_connection_routing.d.ts.map