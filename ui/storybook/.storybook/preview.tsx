import type { Preview } from "@storybook/react-vite";
import base from "./preview-base";

const preview: Preview = {
  ...base,
  parameters: {
    ...base.parameters,
    options: {
      ...base.parameters?.options,
      storySort: { order: ["Overview","Design proposals",["Foundations","Components","Layouts","Pages","AI Generated Test Pages","Patterns","Guidelines"],"Getting started and access",["Onboarding and first work",["Overview","*"],"Login, invitations, and access",["Overview","*"],"Companies and portability",["Overview","*"]],"Tasks and conversations",["Task creation and lifecycle",["Overview","*"],"Delegation, dependencies, and signoff",["Overview","*"],"Inbox, decisions, and search",["Overview","*"],"Agent conversations and project handoff",["Overview","*"],"Questions and approvals",["Overview","*"],"Steering and queued messages",["Overview","*"],"Documents, attachments, and work products",["Overview","*"]],"Agents and reusable capabilities",["Hiring, configuration, and organization",["Overview","*"],"Runs, harnesses, and model accounts",["Overview","*"],"Skills and Skill Studio",["Overview","*"],"Team packages and installation",["Overview","*"]],"Projects and execution",["Projects and repositories",["Overview","*"],"Goals and work alignment",["Overview","*"],"Workspaces, services, and files",["Overview","*"],"Execution environments",["Overview","*"],"Recovery",["Overview","*"]],"Apps, channels, and extensions",["Connection setup",["Overview","*"],"Assistant connections (MCP)",["Overview","*"],"App access and action permissions",["Overview","*"],"External chat and email",["Overview","*"],"Tool gateways and access profiles",["Overview","*"],"Secrets and proposals",["Overview","*"],"Plugins",["Overview","*"]],"Automation and structured work",["Routines, schedules, and triggers",["Overview","*"],"Cases",["Overview","*"],"Status cards",["Overview","*"]],"Oversight and operation",["Costs and budgets",["Overview","*"],"Dashboards and audit trails",["Overview","*"],"Navigation, profile, and announcements",["Overview","*"],"Instance operations",["Overview","*"],"CLI, API and local worktrees",["Overview","*"]],"Contributor surfaces",["Developer previews and diagnostic labs",["Overview","*"]],"Foundations"] },
    },
  },
};
export default preview;
