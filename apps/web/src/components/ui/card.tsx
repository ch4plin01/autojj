import { cn } from "@/lib/utils";

interface CardProps {
  className?: string;
  children: React.ReactNode;
  hover?: boolean;
  onClick?: () => void;
}

export function Card({ className, children, hover, onClick }: CardProps) {
  return (
    <div
      className={cn(
        "glass rounded-2xl",
        hover && "cursor-pointer transition-all duration-200 hover:border-white/15 hover:bg-white/[0.05]",
        className,
      )}
      onClick={onClick}
    >
      {children}
    </div>
  );
}

export function CardHeader({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("border-b border-white/5 px-5 py-4", className)}>{children}</div>;
}

export function CardBody({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("px-5 py-4", className)}>{children}</div>;
}

interface BadgeProps {
  className?: string;
  children: React.ReactNode;
  variant?: "default" | "success" | "warning" | "error" | "purple" | "blue";
}

const BADGE_VARIANTS = {
  default: "border-white/10 bg-white/5 text-white/60",
  success: "border-green-500/30 bg-green-500/10 text-green-400",
  warning: "border-yellow-500/30 bg-yellow-500/10 text-yellow-400",
  error: "border-red-500/30 bg-red-500/10 text-red-400",
  purple: "border-purple-500/30 bg-purple-500/10 text-purple-400",
  blue: "border-cyan-500/30 bg-cyan-500/10 text-cyan-400",
};

export function Badge({ className, children, variant = "default" }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
        BADGE_VARIANTS[variant],
        className,
      )}
    >
      {children}
    </span>
  );
}

interface ProgressProps {
  value: number; // 0-100
  className?: string;
  color?: "purple" | "green" | "pink";
}

const PROGRESS_COLORS = {
  purple: "from-purple-500 to-pink-500",
  green: "from-green-500 to-emerald-400",
  pink: "from-pink-500 to-rose-400",
};

export function Progress({ value, className, color = "purple" }: ProgressProps) {
  return (
    <div className={cn("h-1.5 overflow-hidden rounded-full bg-white/10", className)}>
      <div
        className={cn("h-full rounded-full bg-gradient-to-r transition-all duration-500", PROGRESS_COLORS[color])}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}
