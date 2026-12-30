"use client";

import React from "react";
import {
  BookOpen,
  CheckSquare,
  ChevronRight,
  ExternalLink,
  FileText,
  Globe,
  Lightbulb,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import type {
  Citation,
  ContextPanelData,
  DocumentPreviewResponse,
  StudyDocument,
} from "@/lib/types";

interface RightContextPanelProps {
  open: boolean;
  onClose: () => void;
  documents: StudyDocument[];
  selectedDocIds: string[];
  onToggleDoc: (id: string) => void;
  onClearSelectedDocs: () => void;
  latestCitations: Citation[];
  contextData: ContextPanelData;
  onAskFollowUp: (question: string) => void;
  onInspectCitation: (citation: Citation) => void;
  activePreview: DocumentPreviewResponse | null;
  activePreviewPage: number | null;
  onClosePreview: () => void;
  previewLoading: boolean;
}

export default function RightContextPanel({
  open,
  onClose,
  documents,
  selectedDocIds,
  onToggleDoc,
  onClearSelectedDocs,
  latestCitations,
  contextData,
  onAskFollowUp,
  onInspectCitation,
  activePreview,
  activePreviewPage,
  onClosePreview,
  previewLoading,
}: RightContextPanelProps) {
  if (!open) return null;

  const docCitations = latestCitations.filter((c) => c.source_type === "uploaded_document");
  const webCitations = latestCitations.filter((c) => c.source_type === "external_web");

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          <BookOpen className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
          Study Context
        </div>
        <button
          onClick={onClose}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs">
        {/* Embedded Page / Section Viewer when citation clicked */}
        {(previewLoading || activePreview) && (
          <section className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 dark:border-indigo-900 dark:bg-indigo-950/30">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="truncate font-semibold text-indigo-800 dark:text-indigo-300">
                {previewLoading
                  ? "Loading page..."
                  : `${activePreview?.document.filename}${activePreviewPage ? ` • Page ${activePreviewPage}` : ""}`}
              </span>
              <button
                onClick={onClosePreview}
                className="rounded p-0.5 text-indigo-500 hover:bg-indigo-100 dark:hover:bg-indigo-900"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {!previewLoading && activePreview && (
              <div className="max-h-56 space-y-2 overflow-y-auto pr-1 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                {activePreview.chunks.length === 0 ? (
                  <p className="text-slate-400">No text extracted for this page.</p>
                ) : (
                  activePreview.chunks.map((ch) => (
                    <div
                      key={ch.chunk_index}
                      className="rounded-lg bg-white p-2.5 shadow-sm dark:bg-slate-900"
                    >
                      {ch.section_title && (
                        <div className="mb-1 font-semibold text-indigo-600 dark:text-indigo-400">
                          {ch.section_title} (p.{ch.page_number})
                        </div>
                      )}
                      <p className="whitespace-pre-wrap">{ch.content}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>
        )}

        {/* Active Study Materials Selector */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Active Study Materials ({selectedDocIds.length || "All"})
            </span>
            {selectedDocIds.length > 0 && (
              <button
                onClick={onClearSelectedDocs}
                className="text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Reset to All
              </button>
            )}
          </div>
          <div className="max-h-40 space-y-1 overflow-y-auto">
            {documents.length === 0 ? (
              <p className="text-slate-400">No materials uploaded yet.</p>
            ) : (
              documents.map((doc) => {
                const checked = selectedDocIds.includes(doc.id);
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => onToggleDoc(doc.id)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition ${
                      checked
                        ? "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                        : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800"
                    }`}
                  >
                    {checked ? (
                      <CheckSquare className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    ) : (
                      <Square className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    )}
                    <span className="truncate font-medium">{doc.filename}</span>
                    <span className="ml-auto shrink-0 text-[10px] text-slate-400">{doc.page_count}p</span>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Retrieved Document Sections & Clickable Citations */}
        <section>
          <div className="mb-2 flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
            <FileText className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            Retrieved Sections & Sources
          </div>
          {docCitations.length === 0 ? (
            <p className="text-slate-400">Citations from your notes will appear here when you ask a question.</p>
          ) : (
            <div className="space-y-2">
              {docCitations.map((c, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onInspectCitation(c)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-left transition hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-indigo-700"
                >
                  <div className="flex items-center justify-between gap-2 font-semibold text-slate-800 dark:text-slate-100">
                    <span className="truncate">{c.document_name}</span>
                    <span className="shrink-0 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      p.{c.page_number}
                    </span>
                  </div>
                  {c.section_title && (
                    <div className="mt-0.5 truncate text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                      {c.section_title}
                    </div>
                  )}
                  {c.excerpt && (
                    <p className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                      {c.excerpt}
                    </p>
                  )}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Web Search Results */}
        {webCitations.length > 0 && (
          <section>
            <div className="mb-2 flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
              <Globe className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              Web Search Results
            </div>
            <div className="space-y-2">
              {webCitations.map((c, idx) => (
                <a
                  key={idx}
                  href={c.url}
                  target="_blank"
                  rel="noreferrer"
                  className="block rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-2.5 transition hover:bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/20"
                >
                  <div className="flex items-center justify-between gap-1 font-semibold text-emerald-800 dark:text-emerald-300">
                    <span className="truncate">{c.title || c.source_name}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </div>
                  {c.excerpt && (
                    <p className="mt-1 line-clamp-2 text-[11px] text-slate-600 dark:text-slate-400">
                      {c.excerpt}
                    </p>
                  )}
                </a>
              ))}
            </div>
          </section>
        )}

        {/* Related Concepts */}
        {contextData.related_concepts.length > 0 && (
          <section>
            <div className="mb-2 flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
              <Lightbulb className="h-3.5 w-3.5 text-amber-500" />
              Related Concepts
            </div>
            <div className="flex flex-wrap gap-1.5">
              {contextData.related_concepts.map((concept, idx) => (
                <button
                  key={idx}
                  onClick={() => onAskFollowUp(`Explain ${concept} briefly with an example.`)}
                  className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700 hover:border-indigo-300 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  {concept}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Suggested Follow-up Questions */}
        {contextData.follow_up_questions.length > 0 && (
          <section>
            <div className="mb-2 flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
              <Sparkles className="h-3.5 w-3.5 text-violet-500" />
              Suggested Follow-Ups
            </div>
            <div className="space-y-1.5">
              {contextData.follow_up_questions.map((q, idx) => (
                <button
                  key={idx}
                  onClick={() => onAskFollowUp(q)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-left text-[11px] text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-200"
                >
                  <span>{q}</span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}
