"use client";

import { motion } from "framer-motion";
import { Check, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Template } from "@/types";
import { useEditorStore } from "@/store/editor-store";

const TEMPLATE_COLORS: Record<string, string> = {
  sigma: "from-gray-600 to-gray-900",
  phonk: "from-red-700 to-pink-900",
  anime: "from-violet-500 to-blue-600",
  cinematic: "from-amber-700 to-stone-900",
  velocity: "from-purple-600 to-indigo-800",
  tiktok_hype: "from-pink-500 to-orange-500",
  gaming: "from-green-600 to-teal-800",
  neon_flash: "from-cyan-400 to-purple-600",
  sad_edit: "from-blue-700 to-slate-900",
  dark_edit: "from-zinc-800 to-black",
};

const TEMPLATE_EMOJI: Record<string, string> = {
  sigma: "🗿",
  phonk: "🔴",
  anime: "⚡",
  cinematic: "🎬",
  velocity: "💨",
  tiktok_hype: "🔥",
  gaming: "🎮",
  neon_flash: "🌈",
  sad_edit: "🌧️",
  dark_edit: "🌑",
};

interface TemplatePanelProps {
  templates: Template[];
  className?: string;
}

export function TemplatePanel({ templates, className }: TemplatePanelProps) {
  const { activeTemplate, setActiveTemplate, beatAnalysis, applyTemplateToClips } = useEditorStore();

  const handleSelect = (template: Template) => {
    setActiveTemplate(template);
    if (beatAnalysis) {
      applyTemplateToClips(template, beatAnalysis.beats);
    }
  };

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex items-center gap-2 px-1">
        <Zap className="h-3.5 w-3.5 text-purple-400" />
        <span className="text-xs font-semibold uppercase tracking-wider text-white/40">
          Templates
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {templates.map((template) => {
          const isActive = activeTemplate?.id === template.id;
          const gradient = TEMPLATE_COLORS[template.style] ?? "from-purple-600 to-pink-600";
          const emoji = TEMPLATE_EMOJI[template.style] ?? "✨";

          return (
            <motion.button
              key={template.id}
              onClick={() => handleSelect(template)}
              className={cn(
                "relative flex flex-col overflow-hidden rounded-xl border p-3 text-left transition-all",
                isActive
                  ? "border-purple-500 shadow-lg shadow-purple-500/20"
                  : "border-white/10 hover:border-white/20",
              )}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
            >
              {/* Gradient bg */}
              <div
                className={cn(
                  "absolute inset-0 bg-gradient-to-br opacity-20",
                  gradient,
                  isActive && "opacity-30",
                )}
              />

              {/* Selected tick */}
              {isActive && (
                <div className="absolute top-2 right-2 flex h-5 w-5 items-center justify-center rounded-full bg-purple-500">
                  <Check className="h-3 w-3 text-white" />
                </div>
              )}

              <div className="relative">
                <span className="text-xl">{emoji}</span>
                <p className="mt-1 text-xs font-bold text-white">{template.name}</p>
                <p className="text-[10px] text-white/40 line-clamp-2">{template.description}</p>
              </div>

              {/* Tags */}
              <div className="relative mt-2 flex flex-wrap gap-1">
                {template.tags.slice(0, 2).map((tag) => (
                  <span key={tag} className="rounded bg-white/5 px-1 text-[9px] text-white/30">
                    {tag}
                  </span>
                ))}
              </div>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}
