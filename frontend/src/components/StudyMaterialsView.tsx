"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  CheckSquare,
  Edit3,
  Eye,
  FileText,
  Folder,
  Search,
  Square,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  deleteDocument,
  previewDocument,
  renameDocument,
  uploadDocumentWithProgress,
} from "@/lib/api";
import type { DocumentPreviewResponse, StudyDocument } from "@/lib/types";

interface StudyMaterialsViewProps {
  documents: StudyDocument[];
  selectedDocIds: string[];
  onToggleDoc: (id: string) => void;
  onRefresh: () => void;
  onOpenInChat: (docId: string) => void;
}

function formatBytes(bytes: number): string {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function StudyMaterialsView({
  documents,
  selectedDocIds,
  onToggleDoc,
  onRefresh,
  onOpenInChat,
}: StudyMaterialsViewProps) {
  const [search, setSearch] = useState("");
  const [folderSubject, setFolderSubject] = useState("All");
  const [uploadSubject, setUploadSubject] = useState("General");
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editSubject, setEditSubject] = useState("");

  const [previewData, setPreviewData] = useState<DocumentPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const fileRef = useRef<HTMLInputElement | null>(null);

  const subjects = useMemo(() => {
    const s = Array.from(new Set(documents.map((d) => d.subject || "General"))).sort();
    return ["All", ...s];
  }, [documents]);

  const filteredDocs = useMemo(() => {
    return documents.filter((d) => {
      const matchesSubject = folderSubject === "All" || d.subject === folderSubject;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q || d.filename.toLowerCase().includes(q) || d.subject.toLowerCase().includes(q);
      return matchesSubject && matchesSearch;
    });
  }, [documents, folderSubject, search]);

  async function handleUploadFile(file: File) {
    setUploading(true);
    setUploadProgress(0);
    setErrorMsg("");
    setStatusMsg(`Uploading & indexing ${file.name}...`);
    try {
      await uploadDocumentWithProgress(file, uploadSubject, (pct) => setUploadProgress(pct));
      setStatusMsg(`Processed ${file.name} successfully.`);
      onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Upload failed");
      setStatusMsg("");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function handleSaveRename(docId: string) {
    await renameDocument(docId, { filename: editName, subject: editSubject });
    setEditingId(null);
    onRefresh();
  }

  async function handlePreview(docId: string) {
    setPreviewLoading(true);
    try {
      const data = await previewDocument(docId);
      setPreviewData(data);
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleDelete(docId: string) {
    await deleteDocument(docId);
    onRefresh();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">My Study Materials</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Upload PDF, DOCX, PPTX, TXT, or images. Select documents to scope the AI Tutor to specific notes.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={uploadSubject}
            onChange={(e) => setUploadSubject(e.target.value)}
            placeholder="Folder / Subject"
            className="w-40 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
          >
            <UploadCloud className="h-4 w-4" />
            Upload Material
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.docx,.pptx,.txt,.md,.png,.jpg,.jpeg,.webp"
            onChange={(e) => e.target.files?.[0] && handleUploadFile(e.target.files[0])}
            className="hidden"
          />
        </div>
      </div>

      {/* Drag and Drop Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          const f = e.dataTransfer.files?.[0];
          if (f) handleUploadFile(f);
        }}
        onClick={() => !uploading && fileRef.current?.click()}
        className={`cursor-pointer rounded-2xl border-2 border-dashed p-6 text-center transition ${
          dragActive
            ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/30"
            : "border-slate-300 bg-white hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-900"
        }`}
      >
        <UploadCloud className="mx-auto mb-2 h-8 w-8 text-indigo-500" />
        <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
          Drag & drop study materials here, or click to browse
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Supports PDF, DOCX, PPTX, TXT, MD, PNG, JPG, WEBP (up to 25 MB)
        </p>
        {uploading && (
          <div className="mx-auto mt-4 max-w-md space-y-1.5">
            <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div
                className="h-full bg-indigo-600 transition-all"
                style={{ width: `${Math.max(8, uploadProgress)}%` }}
              />
            </div>
            <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
              {uploadProgress < 100 ? `Uploading (${uploadProgress}%)...` : "Extracting text & indexing chunks..."}
            </p>
          </div>
        )}
        {!uploading && statusMsg && <p className="mt-2 text-xs font-medium text-emerald-600">{statusMsg}</p>}
        {errorMsg && <p className="mt-2 text-xs font-medium text-rose-600">{errorMsg}</p>}
      </div>

      {/* Subject Folders & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {subjects.map((sub) => (
            <button
              key={sub}
              onClick={() => setFolderSubject(sub)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                folderSubject === sub
                  ? "bg-indigo-600 text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              }`}
            >
              <Folder className="h-3.5 w-3.5" />
              {sub}
            </button>
          ))}
        </div>

        <div className="relative w-64">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search uploaded files..."
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
          />
        </div>
      </div>

      {/* Document Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {filteredDocs.length === 0 ? (
          <div className="col-span-full rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            No study materials match your filter.
          </div>
        ) : (
          filteredDocs.map((doc) => {
            const selected = selectedDocIds.includes(doc.id);
            const isEditing = editingId === doc.id;
            return (
              <div
                key={doc.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-sm transition dark:bg-slate-900 ${
                  selected
                    ? "border-indigo-400 ring-1 ring-indigo-300 dark:border-indigo-700"
                    : "border-slate-200 dark:border-slate-800"
                }`}
              >
                <div>
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="rounded-lg bg-indigo-50 p-2 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400">
                        <FileText className="h-4 w-4" />
                      </div>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {doc.file_type}
                      </span>
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        Indexed
                      </span>
                    </div>

                    <button
                      onClick={() => onToggleDoc(doc.id)}
                      title="Include in chat context"
                      className="text-indigo-600 dark:text-indigo-400"
                    >
                      {selected ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4 text-slate-400" />}
                    </button>
                  </div>

                  {isEditing ? (
                    <div className="space-y-2 py-1">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                      <input
                        type="text"
                        value={editSubject}
                        onChange={(e) => setEditSubject(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                      <div className="flex gap-1.5">
                        <button
                          onClick={() => handleSaveRename(doc.id)}
                          className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs text-white"
                        >
                          Save
                        </button>
                        <button
                          onClick={() => setEditingId(null)}
                          className="rounded-lg bg-slate-200 px-2.5 py-1 text-xs text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white" title={doc.filename}>
                        {doc.filename}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {doc.subject} • {doc.page_count} pages • {formatBytes(doc.file_size_bytes)} • {doc.chunk_count} chunks
                      </p>
                    </>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                  <button
                    onClick={() => onOpenInChat(doc.id)}
                    className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300"
                  >
                    Ask in Chat
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handlePreview(doc.id)}
                      title="Preview extracted text"
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => {
                        setEditingId(doc.id);
                        setEditName(doc.filename);
                        setEditSubject(doc.subject);
                      }}
                      title="Rename or change subject"
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => handleDelete(doc.id)}
                      title="Delete file"
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-slate-800"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Document Preview Modal */}
      {(previewLoading || previewData) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {previewLoading ? "Loading preview..." : previewData?.document.filename}
                </h3>
                {previewData && (
                  <p className="text-xs text-slate-500">
                    {previewData.document.subject} • {previewData.document.page_count} pages • Showing first {previewData.chunks.length} sections
                  </p>
                )}
              </div>
              <button
                onClick={() => setPreviewData(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-5 text-xs">
              {previewData?.chunks.map((c) => (
                <div
                  key={c.chunk_index}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-800/50"
                >
                  <div className="mb-1.5 font-semibold text-indigo-600 dark:text-indigo-400">
                    Page {c.page_number} {c.section_title ? `• ${c.section_title}` : ""}
                  </div>
                  <p className="whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-200">
                    {c.content}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
