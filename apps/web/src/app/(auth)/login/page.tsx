"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion } from "framer-motion";
import { Mail, Lock, Zap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuthStore } from "@/store/auth-store";

const schema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

type FormValues = z.infer<typeof schema>;

export default function LoginPage() {
  const router = useRouter();
  const { login, isLoading } = useAuthStore();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const onSubmit = async (values: FormValues) => {
    try {
      await login(values.email, values.password);
      toast.success("Welcome back!");
      router.push("/dashboard");
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        "Invalid email or password.";
      toast.error(msg);
    }
  };

  return (
    <div className="flex min-h-screen">
      {/* ── Left branding panel ──────────────────────────────────── */}
      <div className="relative hidden flex-1 flex-col items-center justify-center overflow-hidden bg-[#080810] lg:flex">
        {/* Grid + glow */}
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

          {/* Feature list */}
          <div className="mt-4 flex flex-col gap-3 text-left">
            {[
              "🎵 AI beat detection & sync",
              "⚡ Auto velocity editing",
              "🎬 10+ viral templates",
              "📱 TikTok / Reels / Shorts export",
            ].map((f) => (
              <div key={f} className="flex items-center gap-2.5 text-sm text-white/50">
                <span className="text-base">{f.slice(0, 2)}</span>
                <span>{f.slice(3)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Right form panel ─────────────────────────────────────── */}
      <div className="relative flex flex-1 flex-col items-center justify-center bg-[#0a0a12] px-6 py-12">
        {/* Subtle glow */}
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

          <div className="mb-8">
            <h1 className="text-2xl font-black tracking-tight text-white">Welcome back</h1>
            <p className="mt-1.5 text-sm text-white/35">Sign in to your AutoJJ account</p>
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
            <Input
              label="Password"
              type="password"
              placeholder="••••••••"
              autoComplete="current-password"
              leftIcon={<Lock className="h-4 w-4" />}
              error={errors.password?.message}
              {...register("password")}
            />

            <div className="flex justify-end">
              <Link href="/forgot-password" className="text-xs text-purple-400 transition hover:text-purple-300">
                Forgot password?
              </Link>
            </div>

            <Button type="submit" size="lg" isLoading={isLoading} className="mt-1 w-full">
              Sign in
            </Button>
          </form>

          {/* Divider */}
          <div className="my-6 flex items-center gap-3">
            <div className="h-px flex-1 bg-white/8" />
            <span className="text-xs text-white/20">or</span>
            <div className="h-px flex-1 bg-white/8" />
          </div>

          <p className="text-center text-sm text-white/35">
            Don&apos;t have an account?{" "}
            <Link href="/register" className="font-semibold text-purple-400 transition hover:text-purple-300">
              Create one free →
            </Link>
          </p>
        </motion.div>
      </div>
    </div>
  );
}
