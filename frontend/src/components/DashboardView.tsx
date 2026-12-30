"use client";

import React from "react";
import {
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  Flame,
  MessageSquare,
  Sparkles,
} from "lucide-react";
import type { DashboardSummary } from "@/lib/types";

interface DashboardViewProps {
  data: DashboardSummary | null;
  mode: "dashboard" | "progress";
  onOpenConversation: (id: string) => void;
  onStartRevisionChat: (topic: string, subject: string) => void;
  onGoToMaterials: () => void;
}

export default function DashboardView({
  data,
  mode,
  onOpenConversation,
  onStartRevisionChat,
  onGoToMaterials,
}: DashboardViewProps) {
  if (!data) {
    return (
      <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        Loading your personalized learning analytics...
      </div>
    );
  }

  const stats = [
    {
      label: "Uploaded Materials",
      value: data.total_documents,
      sub: `${data.total_pages} pages indexed`,
      icon: <FileText className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />,
    },
    {
      label: "Subjects Studied",
      value: data.subjects_studied.length,
      sub: data.subjects_studied.slice(0, 3).join(", ") || "None yet",
      icon: <BookOpen className="h-5 w-5 text-violet-600 dark:text-violet-400" />,
    },
    {
      label: "Completed Quizzes",
      value: data.completed_quizzes,
      sub: "MCQ practice sessions",
      icon: <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />,
    },
    {
      label: "Avg Quiz Score",
      value: `${data.average_quiz_score}%`,
      sub: `${data.saved_answers_count} saved answers`,
      icon: <Award className="h-5 w-5 text-blue-600 dark:text-blue-400" />,
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          {mode === "progress" ? "Learning Progress & Analytics" : "Student Study Dashboard"}
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Track your uploaded materials, quiz scores, frequently studied topics, and recommended revision items.
        </p>
      </div>

      {/* Stat Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <div
            key={s.label}
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{s.label}</span>
              <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-800">{s.icon}</div>
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{s.value}</div>
            <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{s.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Quiz Performance Bar Visualization */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Quiz Performance</h3>
            <span className="text-xs text-slate-500">Recent {data.quiz_history.length} attempts</span>
          </div>
          {data.quiz_history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400 dark:border-slate-700">
              Complete an MCQ Quiz in <strong>Study Tools</strong> to track your performance chart here.
            </div>
          ) : (
            <div className="space-y-3">
              {data.quiz_history.slice(0, 6).map((q) => (
                <div key={q.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {q.topic} <span className="text-slate-400">({q.subject})</span>
                    </span>
                    <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                      {q.score}/{q.total} ({q.percentage}%)
                    </span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all ${
                        q.percentage >= 75
                          ? "bg-emerald-500"
                          : q.percentage >= 50
                          ? "bg-indigo-500"
                          : "bg-amber-500"
                      }`}
                      style={{ width: `${q.percentage}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recommended Revision Topics */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Flame className="h-4 w-4 text-amber-500" />
            Recommended Revision
          </div>
          {data.recommended_revision.length === 0 ? (
            <p className="text-xs text-slate-400">Upload notes or take quizzes to get tailored revision suggestions.</p>
          ) : (
            <div className="space-y-2.5">
              {data.recommended_revision.map((item, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50"
                >
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">{item.topic}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{item.reason}</div>
                  <button
                    onClick={() => onStartRevisionChat(item.topic, item.subject)}
                    className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    <Sparkles className="h-3 w-3" /> Revise with AI Tutor
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Continue Studying & Frequently Studied Topics */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Clock className="h-4 w-4 text-indigo-500" />
              Continue Studying
            </h3>
            <button
              onClick={onGoToMaterials}
              className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              View Materials
            </button>
          </div>
          {data.recent_conversations.length === 0 ? (
            <p className="text-xs text-slate-400">Start a study chat to see recent sessions here.</p>
          ) : (
            <div className="space-y-2">
              {data.recent_conversations.map((c) => (
                <button
                  key={c.id}
                  onClick={() => onOpenConversation(c.id)}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-200 p-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50/30 dark:border-slate-800 dark:hover:border-indigo-800"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <MessageSquare className="h-4 w-4 shrink-0 text-indigo-500" />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {c.title}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {c.subject} • {c.message_count} messages
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
            Frequently Studied Topics
          </h3>
          {data.frequently_studied_topics.length === 0 ? (
            <p className="text-xs text-slate-400">Upload notes or save studied topics in Memory to populate this list.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {data.frequently_studied_topics.map((t, idx) => (
                <button
                  key={idx}
                  onClick={() => onStartRevisionChat(t.topic, t.subject)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs transition hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-800/60"
                >
                  <div className="font-semibold text-slate-800 dark:text-slate-100">{t.topic}</div>
                  <div className="text-[10px] text-slate-500">{t.subject}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
