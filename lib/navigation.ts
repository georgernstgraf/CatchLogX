// Sidebar navigation, shared by the desktop sidebar and the mobile menu (#230).
// Pure helper: safe to import from client components.

import {
  CircleHelp,
  FileInputIcon,
  FilePlus2Icon,
  type LucideIcon,
  SearchCode,
  ShieldEllipsis,
} from "lucide-react";

export type NavLink = {
  title: string;
  path: string;
  icon: LucideIcon;
  adminOnly: boolean;
};

const NAV_LINKS: NavLink[] = [
  { title: "SQL Query", path: "/", icon: SearchCode, adminOnly: false },
  { title: "New Import", path: "/upload", icon: FilePlus2Icon, adminOnly: false },
  { title: "My Imports", path: "/my-uploads", icon: FileInputIcon, adminOnly: false },
  { title: "About CatchLogX", path: "/about", icon: CircleHelp, adminOnly: false },
  { title: "Admin", path: "/admin", icon: ShieldEllipsis, adminOnly: true },
];

/** The links a user with this role sees; Admin only for admins. */
export function visibleNavLinks(role?: string | null): NavLink[] {
  return NAV_LINKS.filter((link) => !link.adminOnly || role === "ADMIN");
}
