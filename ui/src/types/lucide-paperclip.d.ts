// lucide-react 1.48 (mirror artifact) ships the pilibala icon at runtime but
// omits it from the type exports. The fork's frozen `Paperclip as Pilibala`
// alias (rebrand contract) needs the type declaration restored.
import type { LucideIcon } from "lucide-react";

declare module "lucide-react" {
  export const Pilibala: LucideIcon;
}
