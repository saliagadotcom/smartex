import type { ReactNode } from "react";

/** A destination shared by the sidebar and destination search. */
type Destination = {
  id: string;
  /** Sidebar group label. Groups follow the order they first appear in. */
  group: string;
  label: string;
  href: string;
  icon?: ReactNode;
  /** Stays in the sidebar but is skipped by search and cannot be opened. */
  disabled?: boolean;
};

/** How the desktop sidebar looks once the user collapses it. */
type CollapseMode = "icon" | "offcanvas";

/** Desktop sidebar chrome. Matches the appearance setting of the same name. */
type SidebarVariant = "floating" | "inset" | "sidebar";

/** Page content width. Matches the appearance setting of the same name. */
type ContentLayout = "full-width" | "centered";

/** Header behavior. Matches the appearance setting of the same name. */
type NavbarStyle = "sticky" | "scroll";

type ShellProps = {
  /** Approved brand. The icon rail shows the mark alone. */
  brand: { name: string; mark?: ReactNode };
  /** The navigation context the current page belongs to. */
  context: { label: string; detail: string; icon?: ReactNode };
  account: { name: string; detail: string };
  destinations: Destination[];
  /** Current location, compared with each destination's href. */
  activeHref: string;
  /** Called when the user picks a destination. The shell does not route. */
  onNavigate: (destination: Destination) => void;
  /** M1.4 owns sign-out; the shell only reports the request. */
  onSignOut: () => void;
  /** M1.6 preference controls, shown beside the sidebar or over the drawer. */
  preferences: ReactNode;
  collapseMode?: CollapseMode;
  sidebarVariant?: SidebarVariant;
  contentLayout?: ContentLayout;
  navbarStyle?: NavbarStyle;
  children: ReactNode;
};

export type { CollapseMode, ContentLayout, Destination, NavbarStyle, ShellProps, SidebarVariant };
