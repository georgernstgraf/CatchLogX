"use client";

import Image from "next/image";
import Link from "next/link";
import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import bokuLogo from "@/assets/img/Logo.png";
import DarkModeToggle from "@/components/DarkModeToggle";

type ToastType = "success" | "error" | "info";

interface Toast {
  id: number;
  message: string;
  type: ToastType;
}

// id 0 never collides with addToast, whose ids start at 1.
const MISSING_TOKEN_TOAST: Toast = {
  id: 0,
  message: "Invalid password reset link.",
  type: "error",
};

function ToastContainer({ toasts }: { toasts: Toast[] }) {
  const base =
    "flex items-center gap-3 px-5 py-4 rounded-lg shadow-lg text-white text-base font-medium transition-all duration-300 pointer-events-auto";
  const colors: Record<ToastType, string> = {
    success: "bg-[#357174]",
    error: "bg-red-500",
    info: "bg-[#4da1a6]",
  };
  const icons: Record<ToastType, string> = {
    success: "✓",
    error: "✕",
    info: "ℹ",
  };

  return (
    <div className="fixed top-6 right-6 z-50 flex flex-col gap-3 pointer-events-none">
      {toasts.map((t) => (
        <div key={t.id} className={`${base} ${colors[t.type]}`}>
          <span className="text-lg font-bold">{icons[t.type]}</span>
          {t.message}
        </div>
      ))}
    </div>
  );
}

type PageState = "loading" | "invalid" | "form" | "submitting" | "done";

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col justify-center items-center min-h-screen bg-[#f5f4f2] dark:bg-gray-900 relative">
      <div className="absolute top-4 right-4">
        <DarkModeToggle variant="page" />
      </div>
      <div className="bg-[#FCFBF9] dark:bg-gray-800 rounded-xl shadow-lg flex flex-col items-center p-10 w-[420px]">
        <div className="flex flex-row justify-center items-center gap-9 w-full mb-6">
          <div className="flex items-center h-full">
            <Image
              src={bokuLogo}
              alt="Boku Logo"
              width={150}
              height={150}
              className="object-contain"
            />
          </div>
          <span className="text-black dark:text-gray-100 text-[25px] font-medium leading-tight">
            Universität für
            <br />
            Bodenkultur Wien
          </span>
        </div>
        <div className="text-black dark:text-gray-100 text-5xl font-bold mb-8 text-center w-full">
          Reset
          <br />
          Password
        </div>
        {children}
      </div>
    </div>
  );
}

function ResetPasswordPageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  // A link without token is invalid from the first render on: derive that
  // state here instead of setting it in the effect (#173).
  const urlToken = searchParams.get("token");
  const [pageState, setPageState] = useState<PageState>(
    urlToken ? "loading" : "invalid",
  );
  const [username, setUsername] = useState("");
  const [validToken, setValidToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [invalidReason, setInvalidReason] = useState(
    urlToken ? "" : "No token found in the URL.",
  );
  const [toasts, setToasts] = useState<Toast[]>(() =>
    urlToken ? [] : [MISSING_TOKEN_TOAST],
  );
  const [toastCounter, setToastCounter] = useState(0);

  const addToast = (message: string, type: ToastType, duration = 4000) => {
    const id = toastCounter + 1;
    setToastCounter((c) => c + 1);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, duration);
  };

  useEffect(() => {
    const token = urlToken;

    if (!token) {
      // The missing-token toast is initial state; only its timeout lives here.
      const timer = setTimeout(() => {
        setToasts((prev) =>
          prev.filter((t) => t.id !== MISSING_TOKEN_TOAST.id),
        );
      }, 4000);
      return () => clearTimeout(timer);
    }

    (async () => {
      try {
        const res = await fetch(
          `/api/reset-password?token=${encodeURIComponent(token)}`,
        );
        const data = await res.json();

        if (res.ok && data.valid) {
          setUsername(data.username);
          setValidToken(data.token);
          setPageState("form");
          addToast("Token verified. Please enter your new password.", "info");
        } else {
          const msg: string = data.message ?? "";
          if (msg.toLowerCase().includes("expired")) {
            setInvalidReason(
              "This reset link has expired. Please request a new one.",
            );
            addToast("Reset link has expired.", "error");
          } else {
            setInvalidReason(
              "This reset link is invalid or has already been used.",
            );
            addToast("Invalid password reset link.", "error");
          }
          setPageState("invalid");
        }
      } catch {
        setInvalidReason("Network error. Please try again later.");
        addToast("Network error while verifying the link.", "error");
        setPageState("invalid");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (newPassword !== newPasswordConfirm) {
      addToast("The entered passwords do not match.", "error");
      return;
    }

    if (newPassword.length < 6) {
      addToast("Password must be at least 6 characters long.", "error");
      return;
    }

    setPageState("submitting");

    try {
      const res = await fetch("/api/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword,
          newPasswordConfirm,
          username,
          isValid: true,
          token: validToken,
        }),
      });

      const data = await res.json();

      if (res.ok) {
        addToast("Password successfully reset!", "success", 5000);
        setPageState("done");
        setTimeout(() => router.push("/login"), 3000);
      } else {
        const msg: string = data.message ?? "An unknown error occurred.";
        addToast(msg, "error");
        setPageState("form");
      }
    } catch {
      addToast("Network error. Please try again later.", "error");
      setPageState("form");
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────

  if (pageState === "loading") {
    return (
      <>
        <ToastContainer toasts={toasts} />
        <Card>
          <div className="flex flex-col items-center gap-4 w-full py-4">
            <div className="w-10 h-10 border-4 border-[#357174] border-t-transparent rounded-full animate-spin" />
            <p className="text-gray-500 dark:text-gray-400 text-base">
              Verifying link…
            </p>
          </div>
        </Card>
      </>
    );
  }

  if (pageState === "invalid") {
    return (
      <>
        <ToastContainer toasts={toasts} />
        <Card>
          <div className="w-full bg-red-50 dark:bg-red-900/30 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 px-4 py-4 rounded-lg mb-6 text-base text-center">
            {invalidReason}
          </div>
          <Link
            href="/forgot-password"
            className="w-full bg-[#357174] text-white p-4 rounded-lg text-lg font-medium hover:bg-[#4da1a6] transition-colors duration-200 text-center block"
          >
            Request a new link
          </Link>
          <Link
            href="/login"
            className="text-black dark:text-gray-300 text-base font-normal w-full text-center mt-4 block"
          >
            Back to Login
          </Link>
        </Card>
      </>
    );
  }

  if (pageState === "done") {
    return (
      <>
        <ToastContainer toasts={toasts} />
        <Card>
          <div className="w-full bg-[#e8f5f5] dark:bg-teal-900/30 border border-[#357174] text-[#357174] dark:text-teal-300 px-4 py-4 rounded-lg mb-6 text-base text-center font-medium">
            Password successfully reset!
            <br />
            <span className="text-gray-500 dark:text-gray-400 text-sm font-normal">
              Redirecting to login…
            </span>
          </div>
          <Link
            href="/login"
            className="w-full bg-[#357174] text-white p-4 rounded-lg text-lg font-medium hover:bg-[#4da1a6] transition-colors duration-200 text-center block"
          >
            Log in now
          </Link>
        </Card>
      </>
    );
  }

  return (
    <>
      <ToastContainer toasts={toasts} />
      <Card>
        <form onSubmit={handleSubmit} className="w-full">
          <input
            type="password"
            placeholder="New password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            disabled={pageState === "submitting"}
            className="w-full bg-white dark:bg-gray-900 text-black dark:text-gray-200 border border-[#e5e5e5] dark:border-gray-600 p-4 rounded-lg mb-4 text-lg focus:outline-none focus:ring-2 focus:ring-[#357174] disabled:bg-gray-100 dark:disabled:bg-gray-700 disabled:cursor-not-allowed"
          />
          <input
            type="password"
            placeholder="Confirm password"
            value={newPasswordConfirm}
            onChange={(e) => setNewPasswordConfirm(e.target.value)}
            required
            disabled={pageState === "submitting"}
            className="w-full bg-white dark:bg-gray-900 text-black dark:text-gray-200 border border-[#e5e5e5] dark:border-gray-600 p-4 rounded-lg mb-6 text-lg focus:outline-none focus:ring-2 focus:ring-[#357174] disabled:bg-gray-100 dark:disabled:bg-gray-700 disabled:cursor-not-allowed"
          />
          <button
            type="submit"
            disabled={pageState === "submitting"}
            className="w-full bg-[#357174] text-white p-4 rounded-lg text-lg font-medium hover:bg-[#4da1a6] transition-colors duration-200 mb-4 disabled:bg-gray-400 disabled:cursor-not-allowed"
          >
            {pageState === "submitting" ? "Saving…" : "Save password"}
          </button>
        </form>
        <Link
          href="/login"
          className="text-black dark:text-gray-300 text-base font-normal w-full text-center block"
        >
          Back to Login
        </Link>
      </Card>
    </>
  );
}

function ResetPasswordFallback() {
  return (
    <Card>
      <div className="flex flex-col items-center gap-4 w-full py-4">
        <div className="w-10 h-10 border-4 border-[#357174] border-t-transparent rounded-full animate-spin" />
        <p className="text-gray-500 dark:text-gray-400 text-base">
          Loading reset form…
        </p>
      </div>
    </Card>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<ResetPasswordFallback />}>
      <ResetPasswordPageContent />
    </Suspense>
  );
}
