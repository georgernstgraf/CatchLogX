"use client";
import { createContext, useContext, useEffect, useState } from "react";

interface User {
  id: string;
  username: string;
  name: string | null;
  role: "VIEWER" | "ADMIN";
  isActive: boolean;
  isFirstLogin: boolean;
}

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (
    username: string,
    password: string,
  ) => Promise<{
    success: boolean;
    error?: string;
    requiresPasswordChange?: boolean;
  }>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** The signed-in user according to the server session, or null. */
async function fetchSessionUser(): Promise<User | null> {
  try {
    const response = await fetch("/api/auth/session");
    const data = await response.json();
    return data.authenticated && data.user ? data.user : null;
  } catch (error) {
    console.error("Auth check failed:", error);
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const checkAuth = async () => {
    const sessionUser = await fetchSessionUser();
    setUser(sessionUser);
    setIsLoading(false);
  };

  const login = async (username: string, password: string) => {
    try {
      const response = await fetch("/api/auth/sign-in", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ username, password }),
      });

      const data = await response.json();

      if (response.ok && data.success) {
        setUser(data.user);
        return {
          success: true,
          requiresPasswordChange: data.requiresPasswordChange === true,
        };
      } else {
        return { success: false, error: data.error || "Login failed" };
      }
    } catch (error) {
      console.error("Login error:", error);
      return { success: false, error: "An unexpected error occurred" };
    }
  };

  const logout = async () => {
    try {
      // Delete server-side session
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
    } catch (error) {
      console.error("Server logout failed:", error);
    }

    // Clear local user state
    setUser(null);

    // Small timeout so state updates flush before navigation
    setTimeout(() => {
      window.location.href = "/login";
    }, 200);
  };

  // Initial session check: state is only set in the promise callback, never
  // synchronously in the effect body (react-hooks/set-state-in-effect, #173).
  useEffect(() => {
    let cancelled = false;
    fetchSessionUser().then((sessionUser) => {
      if (cancelled) return;
      setUser(sessionUser);
      setIsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const value = {
    user,
    isLoading,
    isAuthenticated: !!user,
    login,
    logout,
    checkAuth,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
