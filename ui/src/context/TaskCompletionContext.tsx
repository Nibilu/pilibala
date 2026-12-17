import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Issue } from "@pilibalaai/shared";
import { useQueryClient } from "@tanstack/react-query";
import { bindAccount } from "@/lib/account-scope";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusIcon } from "@/components/StatusIcon";
import { taskStatusIconProps } from "@/lib/task-status-presentation";

export type TaskCompletionChoice = "force" | "dismiss";
export type OpenSubtask = Pick<Issue, "id" | "identifier" | "title" | "status" | "displayStatus" | "externalConversationState" | "blockerAttention">;
type ConfirmCompletion = (subtasks: OpenSubtask[]) => Promise<TaskCompletionChoice>;
const TaskCompletionContext = createContext<ConfirmCompletion | null>(null);

/**
 * Asks before completing a parent task while subtasks are still open. The
 * confirm resolves `force` to resend the update with `force: true`, mirroring
 * the server's `issue_open_children` soft gate.
 */
export function TaskCompletionProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [subtasks, setSubtasks] = useState<OpenSubtask[] | null>(null);
  const resolveRef = useRef<((choice: TaskCompletionChoice) => void) | null>(null);
  const accountRef = useRef<ReturnType<typeof bindAccount> | null>(null);
  const finish = useCallback((choice: TaskCompletionChoice) => {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    accountRef.current = null;
    setSubtasks(null);
    resolve?.(choice);
  }, []);
  const confirm = useCallback<ConfirmCompletion>((tasks) => {
    resolveRef.current?.("dismiss");
    accountRef.current = bindAccount(client);
    setSubtasks(tasks);
    return new Promise(resolve => { resolveRef.current = resolve; });
  }, [client]);
  useEffect(() => {
    bindAccount(client);
    const unsubscribe = client.getQueryCache().subscribe(() => {
      if (accountRef.current && !accountRef.current.isCurrentScope()) finish("dismiss");
    });
    return () => { unsubscribe(); resolveRef.current?.("dismiss"); };
  }, [client, finish]);
  const subtaskList = useMemo(() => subtasks?.map(task => (
    <li key={task.id} className="flex min-w-0 items-center gap-2">
      <StatusIcon
        {...taskStatusIconProps(task)}
        blockerAttention={null}
      />
      <span className="min-w-0 break-words">
        {task.identifier ? <span className="font-mono">{task.identifier} </span> : null}
        {task.title}
      </span>
    </li>
  )), [subtasks]);

  return (
    <TaskCompletionContext.Provider value={confirm}>
      {children}
      <Dialog open={subtasks !== null} onOpenChange={open => { if (!open) finish("dismiss"); }}>
        <DialogContent aria-describedby={undefined} className="max-h-(--sz-calc-18) overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Complete this task with {subtasks?.length ?? 0} open {(subtasks?.length ?? 0) === 1 ? "subtask" : "subtasks"}?</DialogTitle>
          </DialogHeader>
          <ul aria-label="Open subtasks" className="flex flex-col gap-2 text-sm">
            {subtaskList}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => finish("dismiss")}>Not yet</Button>
            <Button onClick={() => finish("force")}>Complete anyway</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TaskCompletionContext.Provider>
  );
}

export function useConfirmTaskCompletion() {
  return useContext(TaskCompletionContext);
}
