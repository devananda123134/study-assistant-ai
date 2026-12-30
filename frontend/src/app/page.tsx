"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bookmark,
  Brain,
  Calculator,
  Check,
  Code2,
  Copy,
  FileText,
  Globe,
  Menu,
  Mic,
  MicOff,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from "lucide-react";
import DashboardView from "@/components/DashboardView";
import MarkdownRenderer from "@/components/MarkdownRenderer";
import MermaidDiagram from "@/components/MermaidDiagram";
import RightContextPanel from "@/components/RightContextPanel";
import SavedAnswersView from "@/components/SavedAnswersView";
import SettingsView from "@/components/SettingsView";
import Sidebar, { type NavSection } from "@/components/Sidebar";
import StudyMaterialsView from "@/components/StudyMaterialsView";
import StudyToolkitView from "@/components/StudyToolkitView";
import {
  deleteConversation,
  fetchConversationMessages,
  fetchConversations,
  fetchDashboard,
  fetchDocuments,
  fetchHealth,
  fetchMemories,
  fetchSavedAnswers,
  fetchSettings,
  previewDocument,
  saveAnswer,
  saveMemory,
  streamChatMessage,
  updateSettings,
  uploadDocumentWithProgress,
} from "@/lib/api";
import type {
  ChatMessage,
  Citation,
  ContextPanelData,
  ConversationSummary,
  DashboardSummary,
  DocumentPreviewResponse,
  HealthStatus,
  MemoryItem,
  MemoryProposal,
  SavedAnswer,
  StudyDocument,
  UserSettings,
} from "@/lib/types";

const DEFAULT_SETTINGS: UserSettings = {
  id: "default",
  memory_enabled: true,
  web_search_default: true,
  theme: "light",
  preferred_style: "Adaptive Tutor",
  student_name: "College Student",
  student_course: "Undergraduate Studies",
  updated_at: "",
};

const ALL_OPTIONAL_TOOLS = [
  { id: "calculate_math", label: "Calculator (SymPy)" },
  { id: "run_python_code", label: "Python Interpreter" },
  { id: "create_study_diagram", label: "Diagrams & Mind Maps" },
  { id: "extract_image_ocr", label: "Image / PDF OCR" },
];

function getTruthfulBadges(msg: ChatMessage, memoryCount: number, memoryEnabled: boolean): string[] {
  const badges: string[] = [];
  const tools = new Set(msg.tool_traces.map((t) => t.tool));
  const hasDocCitation = msg.citations.some((c) => c.source_type === "uploaded_document");
  const hasWebCitation = msg.citations.some((c) => c.source_type === "external_web");

  if (hasDocCitation || tools.has("search_study_materials") || tools.has("get_document_overview")) {
    badges.push("From Your Notes");
  }
  if (hasWebCitation || tools.has("web_search")) {
    badges.push("Web Search");
  }
  if (tools.has("calculate_math")) badges.push("Calculator");
  if (tools.has("run_python_code")) badges.push("Python");
  if ((memoryEnabled && memoryCount > 0) || tools.has("propose_memory_save")) {
    badges.push("Memory");
  }
  return badges;
}

export default function StudyAssistantApp() {
  const [activeSection, setActiveSection] = useState<NavSection>("chat");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);

  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [documents, setDocuments] = useState<StudyDocument[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [savedAnswers, setSavedAnswers] = useState<SavedAnswer[]>([]);
  const [dashboardData, setDashboardData] = useState<DashboardSummary | null>(null);
  const [userSettings, setUserSettings] = useState<UserSettings>(DEFAULT_SETTINGS);

  // Chat state
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [subject, setSubject] = useState("General");
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [explanationMode, setExplanationMode] = useState<string>("");
  const [webSearchEnabled, setWebSearchEnabled] = useState(true);
  const [enabledToolIds, setEnabledToolIds] = useState<string[]>(ALL_OPTIONAL_TOOLS.map((t) => t.id));
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);

  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string>("");
  const [streamingText, setStreamingText] = useState<string>("");
  const abortControllerRef = useRef<AbortController | null>(null);

  // Context Panel & Citation Preview
  const [contextData, setContextData] = useState<ContextPanelData>({
    related_concepts: [],
    follow_up_questions: [],
  });
  const [activePreview, setActivePreview] = useState<DocumentPreviewResponse | null>(null);
  const [activePreviewPage, setActivePreviewPage] = useState<number | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Message actions state
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [savedMsgId, setSavedMsgId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [dismissedProposals, setDismissedProposals] = useState<Record<string, boolean>>({});

  // Attachment & Voice
  const [uploading, setUploading] = useState(false);
  const [uploadBanner, setUploadBanner] = useState("");
  const [listening, setListening] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [h, d, c, m, s, sa, dash] = await Promise.all([
        fetchHealth(),
        fetchDocuments(),
        fetchConversations(),
        fetchMemories(),
        fetchSettings(),
        fetchSavedAnswers(),
        fetchDashboard(),
      ]);
      setHealth(h);
      setDocuments(d.documents);
      setConversations(c.conversations);
      setMemories(m.memories);
      setUserSettings(s.settings);
      setWebSearchEnabled(s.settings.web_search_default);
      setSavedAnswers(sa.saved_answers);
      setDashboardData(dash);
    } catch {
      // Backend starting
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", userSettings.theme === "dark");
  }, [userSettings.theme]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText, sending]);

  async function handleSaveSettings(patch: Partial<UserSettings>) {
    const res = await updateSettings(patch);
    setUserSettings(res.settings);
    if (patch.web_search_default !== undefined) {
      setWebSearchEnabled(patch.web_search_default);
    }
  }

  async function selectConversation(cid: string) {
    setActiveConversationId(cid);
    setActiveSection("chat");
    const res = await fetchConversationMessages(cid);
    setMessages(res.messages);
  }

  function startNewChat() {
    setActiveConversationId(null);
    setMessages([]);
    setStreamingText("");
    setLiveStatus("");
    setActiveSection("chat");
  }

  async function handleDeleteConversation(cid: string) {
    await deleteConversation(cid);
    if (activeConversationId === cid) startNewChat();
    refreshAll();
  }

  function toggleSelectedDoc(docId: string) {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  }

  async function handleChatFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadBanner("");
    try {
      const res = await uploadDocumentWithProgress(file, subject);
      setSelectedDocIds((prev) => (prev.includes(res.document.id) ? prev : [res.document.id, ...prev]));
      setUploadBanner(`Attached ${res.document.filename} (${res.document.page_count} pages)`);
      await refreshAll();
    } catch (err) {
      setUploadBanner(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleInspectCitation(citation: Citation) {
    if (!citation.document_id) return;
    setRightPanelOpen(true);
    setPreviewLoading(true);
    setActivePreviewPage(citation.page_number || 1);
    try {
      const res = await previewDocument(citation.document_id, citation.page_number);
      setActivePreview(res);
    } finally {
      setPreviewLoading(false);
    }
  }

  function handleStopGeneration() {
    abortControllerRef.current?.abort();
    setSending(false);
    setLiveStatus("");
  }

  async function handleSend(overrideMode?: string, overrideText?: string) {
    const text = (overrideText ?? input).trim();
    if (!text || sending) return;

    const optimisticUser: ChatMessage = {
      id: `temp_${Date.now()}`,
      conversation_id: activeConversationId || "",
      role: "user",
      content: text,
      citations: [],
      tool_traces: [],
      diagrams: [],
      memory_proposals: [],
      created_at: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticUser]);
    if (!overrideText) setInput("");
    setSending(true);
    setStreamingText("");
    setLiveStatus("Retrieving conversation context...");

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const activeToolList = [
      "search_study_materials",
      "get_document_overview",
      "propose_memory_save",
      ...enabledToolIds,
    ];

    try {
      await streamChatMessage(
        {
          message: text,
          conversation_id: activeConversationId,
          subject,
          explanation_mode: overrideMode || explanationMode || null,
          document_ids: selectedDocIds,
          web_search_enabled: webSearchEnabled,
          enabled_tools: activeToolList,
          memory_enabled: userSettings.memory_enabled,
        },
        {
          onStatus: (label) => setLiveStatus(label),
          onDelta: (delta) => setStreamingText((prev) => prev + delta),
          onDone: (payload) => {
            setActiveConversationId(payload.conversation_id);
            setMessages((prev) => [
              ...prev.filter((m) => m.id !== optimisticUser.id),
              { ...optimisticUser, conversation_id: payload.conversation_id },
              payload.message,
            ]);
            if (payload.context_panel) setContextData(payload.context_panel);
            setStreamingText("");
            setLiveStatus("");
            refreshAll();
          },
        },
        controller.signal
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        const errorMsg: ChatMessage = {
          id: `err_${Date.now()}`,
          conversation_id: activeConversationId || "",
          role: "assistant",
          content: `**Connection Issue:** ${err instanceof Error ? err.message : "Could not reach backend API."}`,
          citations: [],
          tool_traces: [],
          diagrams: [],
          memory_proposals: [],
          created_at: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, errorMsg]);
      }
      setStreamingText("");
      setLiveStatus("");
    } finally {
      setSending(false);
      abortControllerRef.current = null;
    }
  }

  function handleVoiceInput() {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setUploadBanner("Voice input is not supported in this browser (try Chrome or Edge).");
      return;
    }
    const recognition = new SpeechRec();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    setListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript || "";
      setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  }

  function handleReadAloud(msg: ChatMessage) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (speakingMsgId === msg.id) {
      window.speechSynthesis.cancel();
      setSpeakingMsgId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const cleanText = msg.content.replace(/[#*`>_]/g, " ");
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.onend = () => setSpeakingMsgId(null);
    utterance.onerror = () => setSpeakingMsgId(null);
    setSpeakingMsgId(msg.id);
    window.speechSynthesis.speak(utterance);
  }

  async function handleSaveMessage(msg: ChatMessage) {
    const title = msg.content.split("\n")[0].replace(/[#*`]/g, "").trim().slice(0, 72) || "Saved Study Answer";
    await saveAnswer({
      message_id: msg.id,
      title,
      content: msg.content,
      subject,
      citations: msg.citations,
    });
    setSavedMsgId(msg.id);
    refreshAll();
    setTimeout(() => setSavedMsgId(null), 2000);
  }

  async function handleApproveMemory(proposal: MemoryProposal, proposalKey: string) {
    await saveMemory({
      category: proposal.category,
      key: proposal.key,
      value: proposal.value,
      subject: proposal.subject || subject,
      permission_granted: true,
    });
    setDismissedProposals((prev) => ({ ...prev, [proposalKey]: true }));
    refreshAll();
  }

  const latestAssistantWithCitations = [...messages]
    .reverse()
    .find((m) => m.role === "assistant" && m.citations.length > 0);

  const suggestionCards = [
    { title: "Explain a Concept", prompt: "Explain the core concept from my attached notes in simple terms with an example." },
    { title: "Summarize My Notes", prompt: "Summarize my uploaded study materials into crisp bullet points and key takeaways." },
    { title: "Generate Important Questions", prompt: "Generate important 2-mark, 5-mark, and 10-mark exam questions from my notes." },
    { title: "Create a Quiz", prompt: "Create 5 practice MCQs with explanations from my uploaded notes." },
    { title: "Prepare Exam Answers", prompt: "Write a well-structured 10-mark exam answer for the main topic in my notes." },
    { title: "Solve a Problem", prompt: "Solve x^2 - 7x + 12 = 0 step-by-step and verify with Python." },
  ];

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={selectConversation}
        onNewChat={startNewChat}
        onDeleteConversation={handleDeleteConversation}
        userSettings={userSettings}
        onToggleTheme={() =>
          handleSaveSettings({ theme: userSettings.theme === "dark" ? "light" : "dark" })
        }
        health={health}
      />

      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Top Bar */}
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject (e.g. Deep Learning)"
              className="w-40 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium focus:border-indigo-500 focus:bg-white focus:outline-none sm:w-52 dark:border-slate-700 dark:bg-slate-800"
            />
            {selectedDocIds.length > 0 && (
              <span className="hidden rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-700 sm:inline-flex dark:bg-indigo-950 dark:text-indigo-300">
                {selectedDocIds.length} note{selectedDocIds.length > 1 ? "s" : ""} selected
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {activeSection === "chat" && (
              <button
                onClick={() => setRightPanelOpen((o) => !o)}
                title="Toggle context panel"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {rightPanelOpen ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
                <span className="hidden sm:inline">Context</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Section + Optional Right Panel */}
        <div className="flex flex-1 overflow-hidden">
          <main className="flex-1 overflow-y-auto">
            {activeSection === "dashboard" || activeSection === "progress" ? (
              <DashboardView
                data={dashboardData}
                mode={activeSection === "progress" ? "progress" : "dashboard"}
                onOpenConversation={selectConversation}
                onStartRevisionChat={(topic, sub) => {
                  setSubject(sub);
                  setActiveSection("chat");
                  handleSend("exam_oriented", `Help me revise ${topic} with key points and quick questions.`);
                }}
                onGoToMaterials={() => setActiveSection("materials")}
              />
            ) : activeSection === "materials" ? (
              <StudyMaterialsView
                documents={documents}
                selectedDocIds={selectedDocIds}
                onToggleDoc={toggleSelectedDoc}
                onRefresh={refreshAll}
                onOpenInChat={(docId) => {
                  setSelectedDocIds([docId]);
                  setActiveSection("chat");
                }}
              />
            ) : activeSection === "tools" ? (
              <StudyToolkitView
                subject={subject}
                documents={documents}
                onQuizCompleted={refreshAll}
              />
            ) : activeSection === "saved" ? (
              <SavedAnswersView items={savedAnswers} onRefresh={refreshAll} />
            ) : activeSection === "settings" ? (
              <SettingsView
                settings={userSettings}
                memories={memories}
                onSaveSettings={handleSaveSettings}
                onRefreshMemories={refreshAll}
              />
            ) : (
              /* Main Conversational Chat Interface */
              <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-between px-4 py-6">
                <div className="space-y-5">
                  {messages.length === 0 && !sending && (
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.25 }}
                      className="mt-6 space-y-5"
                    >
                      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                        <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                          <Sparkles className="h-3.5 w-3.5" />
                          Augmented LLM Study Companion
                        </div>
                        <h2 className="mt-3 text-xl font-bold text-slate-900 dark:text-white">
                          Your personal AI study companion. Upload your notes, ask questions, and make learning easier.
                        </h2>
                        <div className="mt-5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                          {suggestionCards.map((card) => (
                            <button
                              key={card.title}
                              onClick={() => handleSend(undefined, card.prompt)}
                              className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left transition hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-indigo-700"
                            >
                              <div className="text-xs font-semibold text-slate-900 dark:text-white">
                                {card.title}
                              </div>
                              <div className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                                {card.prompt}
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    </motion.div>
                  )}

                  <AnimatePresence initial={false}>
                    {messages.map((msg, idx) => {
                      const isUser = msg.role === "user";
                      const badges = !isUser
                        ? getTruthfulBadges(msg, memories.length, userSettings.memory_enabled)
                        : [];
                      const prevUser = idx > 0 && messages[idx - 1].role === "user" ? messages[idx - 1] : null;
                      const docCitations = msg.citations.filter((c) => c.source_type === "uploaded_document");

                      return (
                        <motion.div
                          key={msg.id}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.18 }}
                          className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                        >
                          <div
                            className={`max-w-[92%] rounded-2xl px-4 py-3.5 ${
                              isUser
                                ? "bg-indigo-600 text-sm text-white shadow-sm"
                                : "w-full border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
                            }`}
                          >
                            {/* Truthful Augmented LLM Source & Tool Badges */}
                            {!isUser && badges.length > 0 && (
                              <div className="mb-2.5 flex flex-wrap gap-1.5">
                                {badges.map((b) => (
                                  <span
                                    key={b}
                                    className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                                  >
                                    {b === "From Your Notes" && <FileText className="h-2.5 w-2.5 text-indigo-500" />}
                                    {b === "Web Search" && <Globe className="h-2.5 w-2.5 text-emerald-500" />}
                                    {b === "Calculator" && <Calculator className="h-2.5 w-2.5 text-violet-500" />}
                                    {b === "Python" && <Code2 className="h-2.5 w-2.5 text-blue-500" />}
                                    {b === "Memory" && <Brain className="h-2.5 w-2.5 text-amber-500" />}
                                    {b}
                                  </span>
                                ))}
                              </div>
                            )}

                            {isUser ? (
                              <div className="whitespace-pre-wrap">{msg.content}</div>
                            ) : (
                              <MarkdownRenderer content={msg.content} />
                            )}

                            {/* Mermaid Diagrams */}
                            {!isUser &&
                              msg.diagrams.map((d, dIdx) => (
                                <MermaidDiagram
                                  key={dIdx}
                                  title={d.title}
                                  code={d.mermaid_code}
                                  caption={d.caption}
                                />
                              ))}

                            {/* Clickable Compact Source Reference Chips */}
                            {!isUser && docCitations.length > 0 && (
                              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                                <span className="text-[11px] font-medium text-slate-400">Sources:</span>
                                {docCitations.slice(0, 4).map((c, cIdx) => (
                                  <button
                                    key={cIdx}
                                    type="button"
                                    onClick={() => handleInspectCitation(c)}
                                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 hover:border-indigo-300 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                  >
                                    {c.document_name} (p.{c.page_number})
                                  </button>
                                ))}
                              </div>
                            )}

                            {/* Permission-gated Memory Proposals */}
                            {!isUser &&
                              msg.memory_proposals.map((prop, pIdx) => {
                                const pKey = `${msg.id}_${pIdx}`;
                                if (dismissedProposals[pKey]) return null;
                                return (
                                  <div
                                    key={pKey}
                                    className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs dark:border-amber-900 dark:bg-amber-950/40"
                                  >
                                    <span className="text-amber-900 dark:text-amber-200">
                                      Save memory: <strong>{prop.key}</strong> ({prop.value})?
                                    </span>
                                    <div className="flex gap-1.5">
                                      <button
                                        onClick={() => handleApproveMemory(prop, pKey)}
                                        className="rounded bg-emerald-600 px-2 py-1 text-white hover:bg-emerald-700"
                                      >
                                        Allow
                                      </button>
                                      <button
                                        onClick={() =>
                                          setDismissedProposals((prev) => ({ ...prev, [pKey]: true }))
                                        }
                                        className="rounded bg-slate-200 px-2 py-1 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                                      >
                                        Dismiss
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}

                            {/* Copy, Regenerate, Save, Read Aloud Buttons */}
                            {!isUser && (
                              <div className="mt-2.5 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await navigator.clipboard.writeText(msg.content);
                                    setCopiedMsgId(msg.id);
                                    setTimeout(() => setCopiedMsgId(null), 1500);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  {copiedMsgId === msg.id ? (
                                    <Check className="h-3 w-3 text-emerald-500" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                  {copiedMsgId === msg.id ? "Copied" : "Copy"}
                                </button>
                                {prevUser && (
                                  <button
                                    type="button"
                                    disabled={sending}
                                    onClick={() => handleSend(undefined, prevUser.content)}
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800"
                                  >
                                    <RefreshCw className="h-3 w-3" />
                                    Regenerate
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleSaveMessage(msg)}
                                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Bookmark className="h-3 w-3" />
                                  {savedMsgId === msg.id ? "Saved!" : "Save"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleReadAloud(msg)}
                                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  {speakingMsgId === msg.id ? (
                                    <VolumeX className="h-3 w-3 text-indigo-600" />
                                  ) : (
                                    <Volume2 className="h-3 w-3" />
                                  )}
                                  {speakingMsgId === msg.id ? "Stop Audio" : "Read Aloud"}
                                </button>
                              </div>
                            )}
                          </div>
                        </motion.div>
                      );
                    })}
                  </AnimatePresence>

                  {/* Real-time Streaming & Status Indicator Bubble */}
                  {sending && (
                    <div className="flex justify-start">
                      <div className="w-full max-w-[92%] rounded-2xl border border-indigo-200 bg-white p-4 shadow-sm dark:border-indigo-900 dark:bg-slate-900">
                        <div className="mb-2 flex items-center gap-2 text-xs font-medium text-indigo-600 dark:text-indigo-400">
                          <span className="h-2 w-2 animate-pulse rounded-full bg-indigo-600" />
                          {liveStatus || "Thinking..."}
                        </div>
                        {streamingText && <MarkdownRenderer content={streamingText} />}
                      </div>
                    </div>
                  )}

                  <div ref={chatEndRef} />
                </div>

                {/* Modern Floating Input Box */}
                <div className="sticky bottom-0 mt-5 bg-gradient-to-t from-slate-50 via-slate-50 pt-2 pb-2 dark:from-slate-950 dark:via-slate-950">
                  {uploadBanner && (
                    <div className="mb-1.5 flex items-center justify-between rounded-xl bg-indigo-50 px-3 py-1.5 text-xs text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                      <span>{uploadBanner}</span>
                      <button onClick={() => setUploadBanner("")}>
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSend();
                    }}
                    className="rounded-2xl border border-slate-300 bg-white p-3 shadow-lg shadow-slate-200/50 focus-within:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:shadow-none"
                  >
                    {/* Top Controls: Attachment, Selected Docs, Web Toggle, Tools Selector, Answer Style */}
                    <div className="mb-2 flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-2 dark:border-slate-800">
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <Paperclip className="h-3.5 w-3.5" />
                        {uploading ? "Uploading..." : "Attach"}
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".pdf,.docx,.pptx,.txt,.md,.png,.jpg,.jpeg,.webp"
                        onChange={handleChatFileUpload}
                        className="hidden"
                      />

                      <button
                        type="button"
                        onClick={() => setWebSearchEnabled((w) => !w)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                          webSearchEnabled
                            ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800"
                            : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                        }`}
                      >
                        <Globe className="h-3.5 w-3.5" />
                        Web {webSearchEnabled ? "On" : "Off"}
                      </button>

                      {/* Tools Selector Popover */}
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setToolsMenuOpen((o) => !o)}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                        >
                          <Wrench className="h-3.5 w-3.5" />
                          Tools ({enabledToolIds.length})
                        </button>
                        {toolsMenuOpen && (
                          <div className="absolute bottom-9 left-0 z-30 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                            {ALL_OPTIONAL_TOOLS.map((t) => {
                              const checked = enabledToolIds.includes(t.id);
                              return (
                                <label
                                  key={t.id}
                                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setEnabledToolIds((prev) =>
                                        checked ? prev.filter((x) => x !== t.id) : [...prev, t.id]
                                      )
                                    }
                                    className="accent-indigo-600"
                                  />
                                  {t.label}
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <select
                        value={explanationMode}
                        onChange={(e) => setExplanationMode(e.target.value)}
                        className="ml-auto rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <option value="">Answer Preference: Adaptive</option>
                        <option value="simpler">Simple Explanation</option>
                        <option value="detailed">Detailed Explanation</option>
                        <option value="exam_oriented">Exam-Oriented Answer</option>
                        <option value="step_by_step">Step-by-Step Explanation</option>
                        <option value="exam_3">3 Mark Answer</option>
                        <option value="exam_5">5 Mark Answer</option>
                        <option value="exam_10">10 Mark Answer</option>
                        <option value="exam_15">15 Mark Answer</option>
                      </select>
                    </div>

                    {/* Input Row */}
                    <div className="flex items-end gap-2">
                      <textarea
                        rows={2}
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            handleSend();
                          }
                        }}
                        placeholder="Ask anything about your study materials..."
                        className="max-h-36 flex-1 resize-none bg-transparent px-1 py-1 text-sm focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleVoiceInput}
                        title="Voice input"
                        className={`rounded-xl p-2.5 transition ${
                          listening
                            ? "bg-rose-100 text-rose-600"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                      </button>
                      {sending ? (
                        <button
                          type="button"
                          onClick={handleStopGeneration}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-700"
                        >
                          <Square className="h-3.5 w-3.5 fill-current" />
                          Stop
                        </button>
                      ) : (
                        <button
                          type="submit"
                          disabled={!input.trim()}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
                        >
                          <Send className="h-4 w-4" />
                          Send
                        </button>
                      )}
                    </div>
                  </form>
                </div>
              </div>
            )}
          </main>

          {/* Collapsible Right Context Panel (in Chat view) */}
          {activeSection === "chat" && (
            <RightContextPanel
              open={rightPanelOpen}
              onClose={() => setRightPanelOpen(false)}
              documents={documents}
              selectedDocIds={selectedDocIds}
              onToggleDoc={toggleSelectedDoc}
              onClearSelectedDocs={() => setSelectedDocIds([])}
              latestCitations={latestAssistantWithCitations?.citations || []}
              contextData={contextData}
              onAskFollowUp={(q) => handleSend(undefined, q)}
              onInspectCitation={handleInspectCitation}
              activePreview={activePreview}
              activePreviewPage={activePreviewPage}
              onClosePreview={() => setActivePreview(null)}
              previewLoading={previewLoading}
            />
          )}
        </div>
      </div>
    </div>
  );
}
