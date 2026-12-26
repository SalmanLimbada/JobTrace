"use client";

import { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function AuthModal({ isOpen, onClose }: AuthModalProps) {
  const { signIn, signUp, resetPassword } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup" | "reset">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setMode("signin");
      setEmail("");
      setPassword("");
      setShowPassword(false);
      setErrorMsg("");
      setSuccessMsg("");
      setIsSubmitting(false);
      return;
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  function switchMode(next: "signin" | "signup" | "reset") {
    setMode(next);
    setErrorMsg("");
    setSuccessMsg("");
    setShowPassword(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    if (mode === "reset") {
      if (!email.trim()) {
        setErrorMsg("Please enter your email address.");
        return;
      }
      setIsSubmitting(true);
      try {
        const { error } = await resetPassword(email.trim());
        if (error) {
          setErrorMsg(error.message);
        } else {
          setSuccessMsg("Password reset email sent! Check your inbox.");
        }
      } catch {
        setErrorMsg("An unexpected error occurred. Please try again.");
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!email || !password) {
      setErrorMsg("Please fill in all fields.");
      return;
    }

    if (password.length < 6) {
      setErrorMsg("Password must be at least 6 characters.");
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === "signup") {
        const { error } = await signUp(email, password);
        if (error) {
          setErrorMsg(error.message);
        } else {
          setSuccessMsg("Account created! Check your email to confirm or sign in.");
          setEmail("");
          setPassword("");
        }
      } else {
        const { error } = await signIn(email, password);
        if (error) {
          setErrorMsg(error.message);
        } else {
          onClose();
        }
      }
    } catch {
      setErrorMsg("An unexpected error occurred. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="w-full max-w-sm rounded-xl border border-[#30363d] bg-[#161b22] p-6 shadow-xl"
      >
        <div className="flex items-center justify-between pb-4 border-b border-[#30363d] mb-5">
          <h2 id="auth-modal-title" className="text-sm font-semibold text-[#f0f6fc]">
            {mode === "signup"
              ? "Create your account"
              : mode === "reset"
              ? "Reset your password"
              : "Sign in to JobTrace"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-[#8b949e] hover:text-[#f0f6fc] p-1 rounded-md text-xs transition-colors cursor-pointer"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {errorMsg && (
          <div className="mb-4 rounded-md bg-[#f85149]/10 border border-[#f85149]/30 px-3 py-2 text-xs text-[#f85149]">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="mb-4 rounded-md bg-[#2ea043]/10 border border-[#2ea043]/30 px-3 py-2 text-xs text-[#3fb950]">
            {successMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#c9d1d9] mb-1.5">
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@domain.com"
              required
              className="w-full rounded-md border border-[#30363d] bg-[#0d1117] px-3 py-2 text-xs text-[#c9d1d9] placeholder-[#484f58] focus:border-[#58a6ff] focus:outline-none transition-colors"
            />
          </div>

          {mode !== "reset" && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="auth-password" className="block text-xs font-medium text-[#c9d1d9]">
                  Password
                </label>
                {mode === "signin" && (
                  <button
                    type="button"
                    onClick={() => switchMode("reset")}
                    className="text-[11px] text-[#58a6ff] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full rounded-md border border-[#30363d] bg-[#0d1117] px-3 py-2 pr-14 text-xs text-[#c9d1d9] placeholder-[#484f58] focus:border-[#58a6ff] focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-[#8b949e] hover:text-[#f0f6fc] cursor-pointer"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="mt-2 w-full rounded-md bg-[#238636] hover:bg-[#2ea043] text-white py-2 text-xs font-medium border border-[#2ea043]/50 transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isSubmitting
              ? "Connecting..."
              : mode === "signup"
              ? "Create Account"
              : mode === "reset"
              ? "Send Reset Link"
              : "Sign In"}
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-[#30363d] text-center text-xs text-[#8b949e]">
          {mode === "signup" ? (
            <>
              Already have an account?{" "}
              <button
                type="button"
                onClick={() => switchMode("signin")}
                className="text-[#58a6ff] hover:underline font-medium cursor-pointer"
              >
                Sign In
              </button>
            </>
          ) : mode === "reset" ? (
            <>
              Remembered it?{" "}
              <button
                type="button"
                onClick={() => switchMode("signin")}
                className="text-[#58a6ff] hover:underline font-medium cursor-pointer"
              >
                Back to Sign In
              </button>
            </>
          ) : (
            <>
              New user?{" "}
              <button
                type="button"
                onClick={() => switchMode("signup")}
                className="text-[#58a6ff] hover:underline font-medium cursor-pointer"
              >
                Create an account
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
