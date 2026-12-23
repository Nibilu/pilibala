import { z } from "zod";
export declare const pipelineStageKindSchema: z.ZodEnum<{
    cancelled: "cancelled";
    done: "done";
    review: "review";
    working: "working";
}>;
export declare const legacyPipelineStageKindSchema: z.ZodEnum<{
    cancelled: "cancelled";
    done: "done";
    open: "open";
    review: "review";
    working: "working";
}>;
export declare const pipelineStageApproverSchema: z.ZodObject<{
    kind: z.ZodDefault<z.ZodOptional<z.ZodEnum<{
        agent: "agent";
        any_human: "any_human";
        user: "user";
    }>>>;
    id: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const pipelineStageOnEnterSchema: z.ZodObject<{
    type: z.ZodLiteral<"run_routine">;
    routineId: z.ZodString;
    id: z.ZodOptional<z.ZodString>;
    projectId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    projectWorkspaceId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    executionWorkspaceId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    executionWorkspacePreference: z.ZodNullable<z.ZodOptional<z.ZodEnum<{
        agent_default: "agent_default";
        inherit: "inherit";
        isolated_workspace: "isolated_workspace";
        operator_branch: "operator_branch";
        reuse_existing: "reuse_existing";
        shared_workspace: "shared_workspace";
    }>>>;
    executionWorkspaceSettings: z.ZodNullable<z.ZodOptional<z.ZodObject<{
        mode: z.ZodOptional<z.ZodEnum<{
            agent_default: "agent_default";
            inherit: "inherit";
            isolated_workspace: "isolated_workspace";
            operator_branch: "operator_branch";
            reuse_existing: "reuse_existing";
            shared_workspace: "shared_workspace";
        }>>;
        sharedWorkspaceConcurrency: z.ZodOptional<z.ZodEnum<{
            allow: "allow";
            auto: "auto";
            serialize: "serialize";
        }>>;
        environmentId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        workspaceStrategy: z.ZodNullable<z.ZodOptional<z.ZodObject<{
            type: z.ZodOptional<z.ZodEnum<{
                adapter_managed: "adapter_managed";
                cloud_sandbox: "cloud_sandbox";
                git_worktree: "git_worktree";
                project_primary: "project_primary";
            }>>;
            baseRef: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            branchTemplate: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            existingBranch: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            worktreeParentDir: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            provisionCommand: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            runtimeProvisionCommand: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            teardownCommand: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        }, z.core.$strict>>>;
        workspaceRuntime: z.ZodNullable<z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>>;
        networkEgress: z.ZodNullable<z.ZodOptional<z.ZodObject<{
            allowFqdns: z.ZodOptional<z.ZodArray<z.ZodString>>;
            allowCidrs: z.ZodOptional<z.ZodArray<z.ZodString>>;
        }, z.core.$strict>>>;
    }, z.core.$strict>>>;
}, z.core.$loose>;
export declare const pipelineStageAutomationSchema: z.ZodObject<{
    routineId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    assigneeAgentId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    instructionsBody: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    projectId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    projectWorkspaceId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    executionWorkspaceId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    executionWorkspacePreference: z.ZodNullable<z.ZodOptional<z.ZodEnum<{
        agent_default: "agent_default";
        inherit: "inherit";
        isolated_workspace: "isolated_workspace";
        operator_branch: "operator_branch";
        reuse_existing: "reuse_existing";
        shared_workspace: "shared_workspace";
    }>>>;
    executionWorkspaceSettings: z.ZodNullable<z.ZodOptional<z.ZodObject<{
        mode: z.ZodOptional<z.ZodEnum<{
            agent_default: "agent_default";
            inherit: "inherit";
            isolated_workspace: "isolated_workspace";
            operator_branch: "operator_branch";
            reuse_existing: "reuse_existing";
            shared_workspace: "shared_workspace";
        }>>;
        sharedWorkspaceConcurrency: z.ZodOptional<z.ZodEnum<{
            allow: "allow";
            auto: "auto";
            serialize: "serialize";
        }>>;
        environmentId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        workspaceStrategy: z.ZodNullable<z.ZodOptional<z.ZodObject<{
            type: z.ZodOptional<z.ZodEnum<{
                adapter_managed: "adapter_managed";
                cloud_sandbox: "cloud_sandbox";
                git_worktree: "git_worktree";
                project_primary: "project_primary";
            }>>;
            baseRef: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            branchTemplate: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            existingBranch: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            worktreeParentDir: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            provisionCommand: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            runtimeProvisionCommand: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            teardownCommand: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        }, z.core.$strict>>>;
        workspaceRuntime: z.ZodNullable<z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>>;
        networkEgress: z.ZodNullable<z.ZodOptional<z.ZodObject<{
            allowFqdns: z.ZodOptional<z.ZodArray<z.ZodString>>;
            allowCidrs: z.ZodOptional<z.ZodArray<z.ZodString>>;
        }, z.core.$strict>>>;
    }, z.core.$strict>>>;
}, z.core.$loose>;
export declare const pipelineStageCarryOverPolicySchema: z.ZodObject<{
    version: z.ZodDefault<z.ZodLiteral<1>>;
    mode: z.ZodDefault<z.ZodEnum<{
        all_except: "all_except";
        only: "only";
    }>>;
    includeFields: z.ZodDefault<z.ZodArray<z.ZodString>>;
    excludeFields: z.ZodDefault<z.ZodArray<z.ZodString>>;
}, z.core.$strip>;
export declare const pipelineStageBreakdownSchema: z.ZodObject<{
    targetPipelineId: z.ZodString;
    targetStageKey: z.ZodString;
    pieceNoun: z.ZodDefault<z.ZodString>;
    carryOverPolicy: z.ZodOptional<z.ZodObject<{
        version: z.ZodDefault<z.ZodLiteral<1>>;
        mode: z.ZodDefault<z.ZodEnum<{
            all_except: "all_except";
            only: "only";
        }>>;
        includeFields: z.ZodDefault<z.ZodArray<z.ZodString>>;
        excludeFields: z.ZodDefault<z.ZodArray<z.ZodString>>;
    }, z.core.$strip>>;
    inheritFields: z.ZodDefault<z.ZodArray<z.ZodString>>;
    advanceTo: z.ZodOptional<z.ZodString>;
    waitForPieces: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
    whenFinishedMoveTo: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const pipelineStageVariableSchema: z.ZodObject<{
    key: z.ZodString;
    label: z.ZodString;
    type: z.ZodDefault<z.ZodEnum<{
        multiline: "multiline";
        select: "select";
        text: "text";
    }>>;
    options: z.ZodDefault<z.ZodOptional<z.ZodArray<z.ZodString>>>;
    required: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
    showInAddForm: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
}, z.core.$strip>;
export declare const pipelineStageConfigSchema: z.ZodObject<{
    variables: z.ZodDefault<z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        label: z.ZodString;
        type: z.ZodDefault<z.ZodEnum<{
            multiline: "multiline";
            select: "select";
            text: "text";
        }>>;
        options: z.ZodDefault<z.ZodOptional<z.ZodArray<z.ZodString>>>;
        required: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
        showInAddForm: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
    }, z.core.$strip>>>;
    disabled: z.ZodOptional<z.ZodBoolean>;
    disabledReason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    requireApproval: z.ZodOptional<z.ZodBoolean>;
    approver: z.ZodOptional<z.ZodObject<{
        kind: z.ZodDefault<z.ZodOptional<z.ZodEnum<{
            agent: "agent";
            any_human: "any_human";
            user: "user";
        }>>>;
        id: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    reviewerKind: z.ZodOptional<z.ZodEnum<{
        any: "any";
        human: "human";
    }>>;
    whatHappensHere: z.ZodOptional<z.ZodString>;
    onEnter: z.ZodOptional<z.ZodObject<{
        type: z.ZodLiteral<"run_routine">;
        routineId: z.ZodString;
        id: z.ZodOptional<z.ZodString>;
        projectId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        projectWorkspaceId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        executionWorkspaceId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        executionWorkspacePreference: z.ZodNullable<z.ZodOptional<z.ZodEnum<{
            agent_default: "agent_default";
            inherit: "inherit";
            isolated_workspace: "isolated_workspace";
            operator_branch: "operator_branch";
            reuse_existing: "reuse_existing";
            shared_workspace: "shared_workspace";
        }>>>;
        executionWorkspaceSettings: z.ZodNullable<z.ZodOptional<z.ZodObject<{
            mode: z.ZodOptional<z.ZodEnum<{
                agent_default: "agent_default";
                inherit: "inherit";
                isolated_workspace: "isolated_workspace";
                operator_branch: "operator_branch";
                reuse_existing: "reuse_existing";
                shared_workspace: "shared_workspace";
            }>>;
            sharedWorkspaceConcurrency: z.ZodOptional<z.ZodEnum<{
                allow: "allow";
                auto: "auto";
                serialize: "serialize";
            }>>;
            environmentId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            workspaceStrategy: z.ZodNullable<z.ZodOptional<z.ZodObject<{
                type: z.ZodOptional<z.ZodEnum<{
                    adapter_managed: "adapter_managed";
                    cloud_sandbox: "cloud_sandbox";
                    git_worktree: "git_worktree";
                    project_primary: "project_primary";
                }>>;
                baseRef: z.ZodNullable<z.ZodOptional<z.ZodString>>;
                branchTemplate: z.ZodNullable<z.ZodOptional<z.ZodString>>;
                existingBranch: z.ZodNullable<z.ZodOptional<z.ZodString>>;
                worktreeParentDir: z.ZodNullable<z.ZodOptional<z.ZodString>>;
                provisionCommand: z.ZodNullable<z.ZodOptional<z.ZodString>>;
                runtimeProvisionCommand: z.ZodNullable<z.ZodOptional<z.ZodString>>;
                teardownCommand: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            }, z.core.$strict>>>;
            workspaceRuntime: z.ZodNullable<z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>>;
            networkEgress: z.ZodNullable<z.ZodOptional<z.ZodObject<{
                allowFqdns: z.ZodOptional<z.ZodArray<z.ZodString>>;
                allowCidrs: z.ZodOptional<z.ZodArray<z.ZodString>>;
            }, z.core.$strict>>>;
        }, z.core.$strict>>>;
    }, z.core.$loose>>;
    automation: z.ZodOptional<z.ZodObject<{
        routineId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        assigneeAgentId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        instructionsBody: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        projectId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        projectWorkspaceId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        executionWorkspaceId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        executionWorkspacePreference: z.ZodNullable<z.ZodOptional<z.ZodEnum<{
            agent_default: "agent_default";
            inherit: "inherit";
            isolated_workspace: "isolated_workspace";
            operator_branch: "operator_branch";
            reuse_existing: "reuse_existing";
            shared_workspace: "shared_workspace";
        }>>>;
        executionWorkspaceSettings: z.ZodNullable<z.ZodOptional<z.ZodObject<{
            mode: z.ZodOptional<z.ZodEnum<{
                agent_default: "agent_default";
                inherit: "inherit";
                isolated_workspace: "isolated_workspace";
                operator_branch: "operator_branch";
                reuse_existing: "reuse_existing";
                shared_workspace: "shared_workspace";
            }>>;
            sharedWorkspaceConcurrency: z.ZodOptional<z.ZodEnum<{
                allow: "allow";
                auto: "auto";
                serialize: "serialize";
            }>>;
            environmentId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            workspaceStrategy: z.ZodNullable<z.ZodOptional<z.ZodObject<{
                type: z.ZodOptional<z.ZodEnum<{
                    adapter_managed: "adapter_managed";
                    cloud_sandbox: "cloud_sandbox";
                    git_worktree: "git_worktree";
                    project_primary: "project_primary";
                }>>;
                baseRef: z.ZodNullable<z.ZodOptional<z.ZodString>>;
                branchTemplate: z.ZodNullable<z.ZodOptional<z.ZodString>>;
                existingBranch: z.ZodNullable<z.ZodOptional<z.ZodString>>;
                worktreeParentDir: z.ZodNullable<z.ZodOptional<z.ZodString>>;
                provisionCommand: z.ZodNullable<z.ZodOptional<z.ZodString>>;
                runtimeProvisionCommand: z.ZodNullable<z.ZodOptional<z.ZodString>>;
                teardownCommand: z.ZodNullable<z.ZodOptional<z.ZodString>>;
            }, z.core.$strict>>>;
            workspaceRuntime: z.ZodNullable<z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>>;
            networkEgress: z.ZodNullable<z.ZodOptional<z.ZodObject<{
                allowFqdns: z.ZodOptional<z.ZodArray<z.ZodString>>;
                allowCidrs: z.ZodOptional<z.ZodArray<z.ZodString>>;
            }, z.core.$strict>>>;
        }, z.core.$strict>>>;
    }, z.core.$loose>>;
    breakdown: z.ZodOptional<z.ZodObject<{
        targetPipelineId: z.ZodString;
        targetStageKey: z.ZodString;
        pieceNoun: z.ZodDefault<z.ZodString>;
        carryOverPolicy: z.ZodOptional<z.ZodObject<{
            version: z.ZodDefault<z.ZodLiteral<1>>;
            mode: z.ZodDefault<z.ZodEnum<{
                all_except: "all_except";
                only: "only";
            }>>;
            includeFields: z.ZodDefault<z.ZodArray<z.ZodString>>;
            excludeFields: z.ZodDefault<z.ZodArray<z.ZodString>>;
        }, z.core.$strip>>;
        inheritFields: z.ZodDefault<z.ZodArray<z.ZodString>>;
        advanceTo: z.ZodOptional<z.ZodString>;
        waitForPieces: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
        whenFinishedMoveTo: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    approveToStageKey: z.ZodOptional<z.ZodString>;
    rejectToStageKey: z.ZodOptional<z.ZodString>;
    requestChangesToStageKey: z.ZodOptional<z.ZodString>;
    requireRejectReason: z.ZodOptional<z.ZodBoolean>;
    requireRequestChangesReason: z.ZodOptional<z.ZodBoolean>;
    requireChildrenTerminal: z.ZodOptional<z.ZodBoolean>;
    requireNoUnresolvedDrift: z.ZodOptional<z.ZodBoolean>;
}, z.core.$loose>;
export declare const pipelineAutomationRetryScopeSchema: z.ZodEnum<{
    current_stage: "current_stage";
    previous_stage: "previous_stage";
}>;
export declare const pipelineAutomationRetryCleanupOptionsSchema: z.ZodObject<{
    retireDirectChildren: z.ZodDefault<z.ZodBoolean>;
    retireDescendants: z.ZodDefault<z.ZodBoolean>;
    cancelLinkedAutomationIssues: z.ZodDefault<z.ZodBoolean>;
}, z.core.$strip>;
export declare const pipelineAutomationRetryRequestSchema: z.ZodObject<{
    scope: z.ZodEnum<{
        current_stage: "current_stage";
        previous_stage: "previous_stage";
    }>;
    targetStageId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    expectedVersion: z.ZodNumber;
    cleanup: z.ZodDefault<z.ZodObject<{
        retireDirectChildren: z.ZodDefault<z.ZodBoolean>;
        retireDescendants: z.ZodDefault<z.ZodBoolean>;
        cancelLinkedAutomationIssues: z.ZodDefault<z.ZodBoolean>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type PipelineStageKind = z.infer<typeof pipelineStageKindSchema>;
export type PipelineStageApprover = z.infer<typeof pipelineStageApproverSchema>;
export type PipelineStageOnEnter = z.infer<typeof pipelineStageOnEnterSchema>;
export type PipelineStageAutomationConfig = z.infer<typeof pipelineStageAutomationSchema>;
export type PipelineStageCarryOverPolicy = z.infer<typeof pipelineStageCarryOverPolicySchema>;
export type PipelineStageBreakdown = z.infer<typeof pipelineStageBreakdownSchema>;
export type PipelineStageVariable = z.infer<typeof pipelineStageVariableSchema>;
export type PipelineStageConfig = z.infer<typeof pipelineStageConfigSchema>;
export type PipelineAutomationRetryScope = z.infer<typeof pipelineAutomationRetryScopeSchema>;
export type PipelineAutomationRetryCleanupOptions = z.infer<typeof pipelineAutomationRetryCleanupOptionsSchema>;
export type PipelineAutomationRetryRequest = z.infer<typeof pipelineAutomationRetryRequestSchema>;
//# sourceMappingURL=pipeline.d.ts.map