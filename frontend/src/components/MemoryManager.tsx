"use client";

import React, { useState } from "react";
import { Brain, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { clearAllMemories, deleteMemory, saveMemory } from "@/lib/api";
import type { MemoryItem } from "@/lib/types";

interface MemoryManagerProps {
  memories: MemoryItem[];
  memoryEnabled: boolean;
  onToggleMemoryEnabled: (enabled: boolean) => void;
  onRefresh: () => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  preference: "Explanation Style",
  studied_topic: "Studied Topic",
  difficult_topic: "Difficult Topic",
  progress: "Learning Progress",
  goal: "Study Goal",
};

export default function MemoryManager({
  memories,
  memoryEnabled,
  onToggleMemoryEnabled,
  onRefresh,
}: MemoryManagerProps) {
  const [category, setCategory] = useState("preference");
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [subject, setSubject] = useState("General");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!key.trim() || !value.trim()) return;
    setSaving(true);
    setError("");
    try {
      await saveMemory({
        category,
        key: key.trim(),
        value: value.trim(),
        subject: subject.trim(),
        permission_granted: true,
      });
      setKey("");
      setValue("");
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save memory");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    await deleteMemory(id);
    onRefresh();
  }

  async function handleClearAll() {
    await clearAllMemories();
    onRefresh();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-indigo-50 p-2.5 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400">
            <Brain className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Long-Term Learning Memory</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Enable or disable memory personalization, and manage stored subjects, preferences, and difficult topics.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={memoryEnabled}
              onChange={(e) => onToggleMemoryEnabled(e.target.checked)}
              className="h-4 w-4 accent-indigo-600"
            />
            Memory {memoryEnabled ? "Enabled" : "Paused"}
          </label>
          {memories.length > 0 && (
            <button
              onClick={handleClearAll}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear All
            </button>
          )}
        </div>
      </div>

      <form
        onSubmit={handleAdd}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          Add Learning Preference or Subject Topic
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Subject (e.g. Deep Learning)"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <input
            type="text"
            placeholder="Topic / Key"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            required
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <input
            type="text"
            placeholder="Preferred style or note"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            required
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
        {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}
        <div className="mt-3 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            {saving ? "Saving..." : "Save Memory"}
          </button>
        </div>
      </form>

      <div className="space-y-2.5">
        {memories.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900">
            No long-term memories stored yet.
          </div>
        ) : (
          memories.map((mem) => (
            <div
              key={mem.id}
              className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                    {CATEGORY_LABELS[mem.category] || mem.category}
                  </span>
                  {mem.subject && (
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {mem.subject}
                    </span>
                  )}
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">{mem.key}</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">{mem.value}</p>
              </div>
              <button
                onClick={() => handleDelete(mem.id)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-slate-800"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
