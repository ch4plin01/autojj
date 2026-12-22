"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion } from "framer-motion";
import { Mail, Zap, ArrowLeft, CheckCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const schema = z.object({
  email: z.string().email("Invalid email address"),
});

type FormValues = z.infer<typeof schema>;

export default function ForgotPasswordPage() {
  const [submitted, setSubmitted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const onSubmit = async (values: FormValues) => {
    setIsLoading(true);
    try {
      await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: values.email }),
      });
      // Always show success to avoid user enumeration
      setSubmitted(true);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen">
      {/* ── Left branding panel ──────────────────────────────────── */}
      <div className="relative hidden flex-1 flex-col items-center justify-center overflow-hidden bg-[#080810] lg:flex">
        <div className="bg-grid pointer-events-none absolute inset-0 opacity-60 [mask-image:radial-gradient(ellipse_70%_70%_at_50%_50%,black_40%,transparent_100%)]" />
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[600px] w-[600px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-purple-600/15 blur-[120px]" />

        <div className="relative z-10 flex flex-col items-center gap-8 p-12 text-center">
          <div className="animate-pulse-glow flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-to-br from-purple-500 to-pink-500 shadow-2xl shadow-purple-500/40">
            <Zap className="h-10 w-10 fill-white text-white" />
          </div>
          <div>
            <h2 className="text-3xl font-black tracking-tight text-white">AutoJJ</h2>
            <p className="mt-2 text-white/40">AI Viral Video Generator</p>
          </div>
          <p className="max-w-xs text-sm leading-relaxed text-white/30">
            Enter your email and we&apos;ll send you a link to reset your password.
          </p>
        </div>
      </div>

      {/* ── Right form panel ─────────────────────────────────────── */}
      <div className="relative flex flex-1 flex-col items-center justify-center bg-[#0a0a12] px-6 py-12">
        <div className="pointer-events-none absolute right-0 top-1/4 h-64 w-64 rounded-full bg-purple-600/8 blur-3xl" />

        <motion.div
          className="relative w-full max-w-sm"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        >
          {/* Mobile logo */}
          <div className="mb-8 flex flex-col items-center gap-3 lg:hidden">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-500 to-pink-500 shadow-lg shadow-purple-500/30">
              <Zap className="h-6 w-6 fill-white text-white" />
            </div>
          </div>

          {submitted ? (
            /* ── Success state ─────────────────────────────────── */
            <div className="flex flex-col items-center gap-6 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-green-500/10">
                <CheckCircle className="h-8 w-8 text-green-400" />
              </div>
              <div>
                <h1 className="text-2xl font-black tracking-tight text-white">Check your inbox</h1>
                <p className="mt-2 text-sm leading-relaxed text-white/40">
                  If <span className="font-medium text-white/60">{getValues("email")}</span> is
                  registered, you&apos;ll receive a password reset link shortly.
                </p>
              </div>
              <p className="text-xs text-white/25">Didn&apos;t get it? Check your spam folder.</p>
              <Link
                href="/login"
                className="flex items-center gap-2 text-sm font-medium text-purple-400 transition hover:text-purple-300"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to sign in
              </Link>
            </div>
          ) : (
            /* ── Form state ────────────────────────────────────── */
            <>
              <div className="mb-8">
                <h1 className="text-2xl font-black tracking-tight text-white">Forgot password?</h1>
                <p className="mt-1.5 text-sm text-white/35">
                  Enter your email and we&apos;ll send a reset link.
                </p>
              </div>

              <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
                <Input
                  label="Email"
                  type="email"
                  placeholder="you@example.com"
                  autoComplete="email"
                  leftIcon={<Mail className="h-4 w-4" />}
                  error={errors.email?.message}
                  {...register("email")}
                />

                <Button type="submit" size="lg" isLoading={isLoading} className="mt-1 w-full">
                  Send reset link
                </Button>
              </form>

              <div className="mt-6 text-center">
                <Link
                  href="/login"
                  className="flex items-center justify-center gap-2 text-sm text-white/35 transition hover:text-white/60"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to sign in
                </Link>
              </div>
            </>
          )}
        </motion.div>
      </div>
    </div>
  );
}
