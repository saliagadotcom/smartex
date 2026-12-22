import {
  ActivityIcon,
  BanIcon,
  BellRingIcon,
  BotIcon,
  BrainIcon,
  BugIcon,
  ClipboardListIcon,
  FolderOpenIcon,
  FolderSyncIcon,
  GlobeIcon,
  LayoutDashboardIcon,
  MessageSquareIcon,
  NetworkIcon,
  PlugIcon,
  RadioIcon,
  ScrollTextIcon,
  SendIcon,
  Settings2Icon,
  ShieldAlertIcon,
  SparklesIcon,
  TargetIcon,
  TerminalIcon,
  WrenchIcon,
} from "lucide-react";
import type { Destination } from "./types.ts";

/**
 * The pinned ARTEX ab27718 navigation hierarchy and paths from
 * web/src/navigation/sidebar/sidebar-items.ts. This is the route table shared
 * by direct path resolution, sidebar links and destination search.
 *
 * No destination has product content in M1: selecting one keeps the shell and
 * shows a labeled empty fixture. Labels and group names are English keys that
 * the application translates before handing the list to the shell.
 */
const destinations: Destination[] = [
  {
    id: "dashboard",
    group: "Overview",
    label: "Dashboard",
    href: "/dashboard",
    icon: <LayoutDashboardIcon />,
  },
  {
    id: "chat",
    group: "Overview",
    label: "Chat",
    href: "/chat",
    icon: <MessageSquareIcon />,
  },
  {
    id: "tasks",
    group: "Engagements",
    label: "Tasks",
    href: "/function/tasks",
    icon: <TargetIcon />,
  },
  {
    id: "findings",
    group: "Engagements",
    label: "Findings",
    href: "/function/findings",
    icon: <BugIcon />,
  },
  {
    id: "assets",
    group: "Engagements",
    label: "Assets",
    href: "/function/assets",
    icon: <NetworkIcon />,
  },
  {
    id: "sync",
    group: "Engagements",
    label: "Asset Sync",
    href: "/function/sync",
    icon: <FolderSyncIcon />,
  },
  {
    id: "workspace",
    group: "Engagements",
    label: "Workspace",
    href: "/function/workspace",
    icon: <FolderOpenIcon />,
  },
  {
    id: "traffic",
    group: "Evidence",
    label: "Traffic",
    href: "/function/traffic",
    icon: <ActivityIcon />,
  },
  {
    id: "browser",
    group: "Evidence",
    label: "Browser",
    href: "/function/browser",
    icon: <GlobeIcon />,
  },
  {
    id: "commands",
    group: "Evidence",
    label: "Tool Execution",
    href: "/function/commands",
    icon: <TerminalIcon />,
  },
  {
    id: "llm-records",
    group: "Evidence",
    label: "LLM Recording",
    href: "/function/llm-records",
    icon: <RadioIcon />,
  },
  { id: "llm", group: "AI & Tools", label: "LLM", href: "/system/llm", icon: <BrainIcon /> },
  {
    id: "agents",
    group: "AI & Tools",
    label: "Agent",
    href: "/system/agents",
    icon: <BotIcon />,
  },
  {
    id: "skills",
    group: "AI & Tools",
    label: "Skill",
    href: "/system/skills",
    icon: <SparklesIcon />,
  },
  {
    id: "tools",
    group: "AI & Tools",
    label: "Tools",
    href: "/system/tools",
    icon: <WrenchIcon />,
  },
  { id: "mcp", group: "AI & Tools", label: "MCP", href: "/system/mcp", icon: <PlugIcon /> },
  {
    id: "intercept",
    group: "Guardrails",
    label: "Interception Rules",
    href: "/system/intercept",
    icon: <ShieldAlertIcon />,
  },
  {
    id: "asset-intercept",
    group: "Guardrails",
    label: "Asset Interception",
    href: "/system/intercept/assets",
    icon: <BanIcon />,
  },
  {
    id: "approvals",
    group: "Guardrails",
    label: "Approval Records",
    href: "/system/intercept/approvals",
    icon: <ClipboardListIcon />,
  },
  {
    id: "notify",
    group: "Administration",
    label: "Notifications",
    href: "/system/notify",
    icon: <BellRingIcon />,
  },
  {
    id: "chat-bridge",
    group: "Administration",
    label: "Chat bot",
    href: "/system/chat-bridge",
    icon: <SendIcon />,
  },
  {
    id: "logs",
    group: "Administration",
    label: "Logs",
    href: "/system/logs",
    icon: <ScrollTextIcon />,
  },
  {
    id: "settings",
    group: "Administration",
    label: "System Settings",
    href: "/system/settings",
    icon: <Settings2Icon />,
  },
];

export { destinations };
