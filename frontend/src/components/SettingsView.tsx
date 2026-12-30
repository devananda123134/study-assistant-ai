"use client";

import React, { useState } from "react";
import { Check, Moon, Sun, User } from "lucide-react";
import type { MemoryItem, UserSettings } from "@/lib/types";
import MemoryManager from "./MemoryManager";

interface SettingsViewProps {
  settings: UserSettings;
  memories: MemoryItem[];
  onSaveSettings: (patch: Partial<UserSettings>) => Promise<void>;
  onRefreshMemories: () => void;
}

export default function SettingsView({
  settings,
  memories,
  onSaveSettings,
  onRefreshMemories,
}: SettingsViewProps) {
  const [name, setName] = useState(settings.student_name);
  const [course, setCourse] = useState(settings.student_course);
  const [style, setStyle] = useState(settings.preferred_style);
  const [webDefault, setWebDefault] = useState(settings.web_search_default);
  const [saved, setSaved] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await onSaveSettings({
      student_name: name,
      student_course: course,
      preferred_style: style,
      web_search_default: webDefault,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">Settings & Memory</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Customize your student profile, theme, explanation style, and long-term learning memory.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <User className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            Student Profile & Preferences
          </div>
          <button
            type="button"
            onClick={() => onSaveSettings({ theme: settings.theme === "dark" ? "light" : "dark" })}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {settings.theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            {settings.theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Student Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Course / Major
            </label>
            <input
              type="text"
              value={course}
              onChange={(e) => setCourse(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Default Answer Style
            </label>
            <select
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="Adaptive Tutor">Adaptive Tutor</option>
              <option value="Simple Explanation">Simple Explanation</option>
              <option value="Detailed Explanation">Detailed Explanation</option>
              <option value="Step-by-Step Explanation">Step-by-Step Explanation</option>
              <option value="Exam-Oriented Answer">Exam-Oriented Answer</option>
            </select>
          </div>
          <div className="flex items-end pb-2">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={webDefault}
                onChange={(e) => setWebDefault(e.target.checked)}
                className="h-4 w-4 accent-indigo-600"
              />
              Enable Web Search fallback by default
            </label>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3">
          {saved && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
              <Check className="h-3.5 w-3.5" /> Saved
            </span>
          )}
          <button
            type="submit"
            className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Save Profile Settings
          </button>
        </div>
      </form>

      <MemoryManager
        memories={memories}
        memoryEnabled={settings.memory_enabled}
        onToggleMemoryEnabled={(enabled) => onSaveSettings({ memory_enabled: enabled })}
        onRefresh={onRefreshMemories}
      />
    </div>
  );
}
