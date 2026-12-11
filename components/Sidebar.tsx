"use client";

import { Menu, User, X } from "lucide-react";
import Link from "next/link";
import React, { useEffect, useState } from "react";
import LogoutButton from "./LogoutButton";
import { useAuth } from "./AuthProvider";
import Image from "next/image";
import Logo from "@/assets/img/Logo.png";
import { type NavLink, visibleNavLinks } from "@/lib/navigation";

type SessionUser = ReturnType<typeof useAuth>["user"];

/**
 * Logo, links and user section. Rendered by the desktop sidebar and by the
 * mobile menu drawer (#230).
 */
function SidebarBody({
  links,
  user,
  variant,
  onNavigate,
}: {
  links: NavLink[];
  user: SessionUser;
  variant: "desktop" | "mobile";
  onNavigate?: () => void;
}) {
  return (
    <div className="w-full h-full flex flex-col">
      <div className="mt-2 flex flex-col items-center px-2 text-center">
        <Image
          alt="Boku Logo"
          src={Logo}
          width={56}
          height={56}
          className="shrink-0 object-contain"
          priority
        />
        <h1 className="mt-2 text-xs font-semibold leading-tight text-[#e5e5e5]">
          University of Natural Resources and Life Sciences, Vienna
        </h1>
      </div>
      <hr className="mt-3 w-[95%] text-[#e5e5e5] mx-auto" />
      <nav className="flex-1">
        <div className="space-y-4 mt-4">
          {links.map((link) => (
            <div
              key={link.title}
              className="ml-3 flex flex-row items-center transition-colors duration-200 text-[#e5e5e5] hover:text-[#357174]"
            >
              <link.icon className="mr-2" size={18} />
              <Link href={link.path} onClick={onNavigate}>
                {link.title}
              </Link>
            </div>
          ))}
        </div>
      </nav>

      <div className="p-3 pb-6 border-t border-gray-300 dark:border-gray-700">
        {user && variant === "desktop" && (
          <div className="relative group">
            <button className="w-full flex items-center text-sm text-[#e5e5e5] hover:text-[#357174] transition-colors duration-200 p-2 rounded">
              <User className="mr-2" size={16} />
              <span className="truncate">{user.name || user.username}</span>
            </button>

            <div className="absolute bottom-full left-0 w-full mb-2 opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded shadow-lg">
              <div className="px-3 py-2">
                <LogoutButton />
              </div>
            </div>
          </div>
        )}
        {/* Touch screens have no hover: show the sign-out button directly. */}
        {user && variant === "mobile" && (
          <div className="space-y-3">
            <div className="flex items-center text-sm text-[#e5e5e5] px-2">
              <User className="mr-2 shrink-0" size={16} />
              <span className="truncate">{user.name || user.username}</span>
            </div>
            <LogoutButton />
          </div>
        )}
      </div>
    </div>
  );
}

const Sidebar = () => {
  const { user } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const links = visibleNavLinks(user?.role);
  const closeMenu = () => setMenuOpen(false);

  // Escape closes the mobile menu.
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  return (
    <>
      {/* Below md: a slim top bar instead of a 12rem column (#230). */}
      <header className="md:hidden sticky top-0 z-30 flex h-14 items-center justify-between px-3 bg-[#1d293d] dark:bg-[#111827] shadow-lg">
        <div className="flex items-center gap-2">
          <Image
            alt="Boku Logo"
            src={Logo}
            width={32}
            height={32}
            className="shrink-0 object-contain"
          />
          <span className="text-sm font-semibold text-[#e5e5e5]">
            CatchLogX
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
          aria-expanded={menuOpen}
          aria-controls="mobile-menu"
          className="p-2 rounded text-[#e5e5e5] hover:text-[#357174]"
        >
          <Menu size={24} />
        </button>
      </header>

      {menuOpen && (
        <div
          id="mobile-menu"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation"
          className="md:hidden fixed inset-0 z-40"
        >
          <div className="absolute inset-0 bg-black/50" onClick={closeMenu} />
          <div className="absolute inset-y-0 left-0 w-64 max-w-[80%] bg-[#1d293d] dark:bg-[#111827] shadow-lg">
            <button
              type="button"
              onClick={closeMenu}
              aria-label="Close menu"
              className="absolute top-2 right-2 p-2 rounded text-[#e5e5e5] hover:text-[#357174]"
            >
              <X size={20} />
            </button>
            <SidebarBody
              links={links}
              user={user}
              variant="mobile"
              onNavigate={closeMenu}
            />
          </div>
        </div>
      )}

      <div className="hidden md:block w-48 shrink-0 h-screen sticky top-0 border-r-[0.8px] border-r-gray-300 dark:border-r-gray-700 bg-[#1d293d] dark:bg-[#111827] shadow-lg">
        <SidebarBody links={links} user={user} variant="desktop" />
      </div>
    </>
  );
};

export default Sidebar;
