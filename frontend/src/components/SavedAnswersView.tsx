"use client";

import React, { useState } from "react";
import { Bookmark, Check, Copy, Trash2 } from "lucide-react";
import { deleteSavedAnswer } from "@/lib/api";
import type { SavedAnswer } from "@/lib/types";
import MarkdownRenderer from "./MarkdownRenderer";

interface SavedAnswersViewProps {
  items: SavedAnswer[];
  onRefresh: () => void;
}

export default function SavedAnswersView({ items, onRefresh }: SavedAnswersViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function handleCopy(item: SavedAnswer) {
    await navigator.clipboard.writeText(item.content);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 1500);
  }

  async function handleDelete(id: string) {
    await deleteSavedAnswer(id);
    onRefresh();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">Saved Answers</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Bookmarked explanations and exam answers from your study sessions.
        </p>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
          <Bookmark className="mx-auto mb-2 h-7 w-7 text-slate-400" />
          No saved answers yet. Click the <strong>Save</strong> button below any AI answer in chat to bookmark it here.
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="mb-3 flex items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div>
                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                    {item.subject}
                  </span>
                  <h3 className="mt-1 text-sm font-bold text-slate-900 dark:text-white">{item.title}</h3>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => handleCopy(item)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                  >
                    {copiedId === item.id ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedId === item.id ? "Copied" : "Copy"}
                  </button>
                  <button
                    onClick={() => handleDelete(item.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-slate-800"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <MarkdownRenderer content={item.content} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
