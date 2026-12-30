"use client";

import React, { useMemo, useState } from "react";
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  GraduationCap,
  LayoutDashboard,
  MessageSquare,
  MessageSquarePlus,
  Moon,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  TrendingUp,
  User,
  Wrench,
  X,
} from "lucide-react";
import type { ConversationSummary, HealthStatus, UserSettings } from "@/lib/types";

export type NavSection =
  | "chat"
  | "dashboard"
  | "materials"
  | "tools"
  | "saved"
  | "progress"
  | "settings";

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  conversations: ConversationSummary[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onDeleteConversation: (id: string) => void;
  userSettings: UserSettings;
  onToggleTheme: () => void;
  health: HealthStatus | null;
}

function dateBucket(iso: string): string {
  const dt = new Date(iso);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startItem = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  const diffDays = Math.round((startToday - startItem) / 86400000);
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays <= 7) return "Last 7 Days";
  return "Earlier";
}

export default function Sidebar({
  activeSection,
  onSelectSection,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  onDeleteConversation,
  userSettings,
  onToggleTheme,
  health,
}: SidebarProps) {
  const [groupMode, setGroupMode] = useState<"date" | "subject">("date");

  const groupedConversations = useMemo(() => {
    const groups = new Map<string, ConversationSummary[]>();
    for (const c of conversations) {
      const key = groupMode === "subject" ? c.subject || "General" : dateBucket(c.updated_at);
      const list = groups.get(key) || [];
      list.push(c);
      groups.set(key, list);
    }
    return Array.from(groups.entries());
  }, [conversations, groupMode]);

  const navItems: Array<{ id: NavSection; label: string; icon: React.ReactNode }> = [
    { id: "chat", label: "Tutor Chat", icon: <Sparkles className="h-4 w-4" /> },
    { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: "materials", label: "My Study Materials", icon: <FolderOpen className="h-4 w-4" /> },
    { id: "tools", label: "Study Tools", icon: <Wrench className="h-4 w-4" /> },
    { id: "saved", label: "Saved Answers", icon: <Bookmark className="h-4 w-4" /> },
    { id: "progress", label: "Learning Progress", icon: <TrendingUp className="h-4 w-4" /> },
    { id: "settings", label: "Settings & Memory", icon: <Settings className="h-4 w-4" /> },
  ];

  const content = (
    <div className="flex h-full flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {/* Logo & Collapse */}
      <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-3 dark:border-slate-800">
        {!collapsed && (
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <GraduationCap className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
                StudyAI
              </div>
              <div className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                Augmented LLM Tutor
              </div>
            </div>
          </div>
        )}
        <div className="flex items-center gap-1">
          <button
            onClick={onToggleTheme}
            title="Toggle light/dark mode"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            {userSettings.theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            onClick={onToggleCollapse}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="hidden rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:inline-flex dark:text-slate-400 dark:hover:bg-slate-800"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
          <button
            onClick={onCloseMobile}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden dark:text-slate-400"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* New Chat */}
      <div className="p-3">
        <button
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className={`flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 ${
            collapsed ? "px-2" : ""
          }`}
        >
          <MessageSquarePlus className="h-4 w-4 shrink-0" />
          {!collapsed && <span>New Chat</span>}
        </button>
      </div>

      {/* Primary Nav */}
      <nav className="space-y-0.5 px-2.5">
        {navItems.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobile();
              }}
              title={item.label}
              className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium transition ${
                active
                  ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <span className="shrink-0">{item.icon}</span>
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      {/* Chat History organized by Subject or Date */}
      {!collapsed && (
        <div className="mt-4 flex flex-1 flex-col overflow-hidden border-t border-slate-100 px-3 pt-3 dark:border-slate-800">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Chat History
            </span>
            <div className="flex rounded-md bg-slate-100 p-0.5 text-[10px] dark:bg-slate-800">
              <button
                onClick={() => setGroupMode("date")}
                className={`rounded px-1.5 py-0.5 font-medium ${
                  groupMode === "date"
                    ? "bg-white text-slate-800 shadow-sm dark:bg-slate-700 dark:text-white"
                    : "text-slate-500"
                }`}
              >
                Date
              </button>
              <button
                onClick={() => setGroupMode("subject")}
                className={`rounded px-1.5 py-0.5 font-medium ${
                  groupMode === "subject"
                    ? "bg-white text-slate-800 shadow-sm dark:bg-slate-700 dark:text-white"
                    : "text-slate-500"
                }`}
              >
                Subject
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto pr-1">
            {groupedConversations.length === 0 ? (
              <p className="text-[11px] text-slate-400">No study chats yet.</p>
            ) : (
              groupedConversations.map(([groupName, items]) => (
                <div key={groupName}>
                  <div className="mb-1 text-[10px] font-semibold text-slate-400">{groupName}</div>
                  <div className="space-y-0.5">
                    {items.map((conv) => {
                      const active = activeConversationId === conv.id && activeSection === "chat";
                      return (
                        <div
                          key={conv.id}
                          onClick={() => {
                            onSelectConversation(conv.id);
                            onCloseMobile();
                          }}
                          className={`group flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-xs transition ${
                            active
                              ? "bg-slate-100 font-medium text-slate-900 dark:bg-slate-800 dark:text-white"
                              : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <MessageSquare className="h-3 w-3 shrink-0 text-slate-400" />
                            <span className="truncate">{conv.title}</span>
                          </div>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteConversation(conv.id);
                            }}
                            className="rounded p-0.5 text-slate-400 opacity-0 hover:text-rose-500 group-hover:opacity-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* User Profile & API Status Footer */}
      <div className="mt-auto border-t border-slate-200 p-3 dark:border-slate-800">
        <button
          onClick={() => {
            onSelectSection("settings");
            onCloseMobile();
          }}
          className="flex w-full items-center gap-2.5 rounded-xl p-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300">
            <User className="h-4 w-4" />
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                {userSettings.student_name}
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    health?.gemini_configured ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                <span className="truncate">
                  {health?.gemini_configured ? health.gemini_model : "Key needed"}
                </span>
              </div>
            </div>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className={`hidden shrink-0 transition-all duration-200 lg:block ${collapsed ? "w-16" : "w-64"}`}>
        {content}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-72 max-w-[85vw]">{content}</div>
          <div className="flex-1 bg-slate-900/40 backdrop-blur-sm" onClick={onCloseMobile} />
        </div>
      )}
    </>
  );
}
