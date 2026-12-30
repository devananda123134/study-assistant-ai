import type {
  ChatMessage,
  ContextPanelData,
  ConversationSummary,
  DashboardSummary,
  DocumentPreviewResponse,
  ExamEvaluateResponse,
  ExamGenerateResponse,
  HealthStatus,
  MemoryItem,
  SavedAnswer,
  StudyDocument,
  UserSettings,
} from "./types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, init);
  } catch {
    throw new Error(
      "Could not reach the backend server (or the request timed out). Make sure uvicorn is running on port 8000 and try again."
    );
  }
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      detail = body.detail || body.error || detail;
    } catch {
      // ignore non-JSON errors
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export function fetchHealth(): Promise<HealthStatus> {
  return request<HealthStatus>("/api/health");
}

export function fetchDocuments(): Promise<{ documents: StudyDocument[] }> {
  return request<{ documents: StudyDocument[] }>("/api/documents");
}

export function uploadDocumentWithProgress(
  file: File,
  subject: string,
  onProgress?: (pct: number) => void
): Promise<{ document: StudyDocument }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}/api/documents/upload`);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error("Invalid upload response."));
        }
      } else {
        try {
          const err = JSON.parse(xhr.responseText);
          reject(new Error(err.detail || `Upload failed (${xhr.status})`));
        } catch {
          reject(new Error(`Upload failed (${xhr.status})`));
        }
      }
    };
    xhr.onerror = () => reject(new Error("Network error while uploading file."));
    const form = new FormData();
    form.append("file", file);
    form.append("subject", subject || "General");
    xhr.send(form);
  });
}

export function renameDocument(
  documentId: string,
  patch: { filename?: string; subject?: string }
): Promise<{ document: StudyDocument }> {
  return request<{ document: StudyDocument }>(`/api/documents/${documentId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
}

export function previewDocument(
  documentId: string,
  page?: number
): Promise<DocumentPreviewResponse> {
  const qs = page ? `?page=${page}` : "";
  return request<DocumentPreviewResponse>(`/api/documents/${documentId}/preview${qs}`);
}

export function deleteDocument(documentId: string): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/api/documents/${documentId}`, { method: "DELETE" });
}

export function fetchConversations(): Promise<{ conversations: ConversationSummary[] }> {
  return request<{ conversations: ConversationSummary[] }>("/api/conversations");
}

export function fetchConversationMessages(
  conversationId: string
): Promise<{ conversation_id: string; messages: ChatMessage[] }> {
  return request<{ conversation_id: string; messages: ChatMessage[] }>(
    `/api/conversations/${conversationId}`
  );
}

export function deleteConversation(conversationId: string): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/api/conversations/${conversationId}`, {
    method: "DELETE",
  });
}

export interface StreamCallbacks {
  onStatus: (label: string) => void;
  onDelta: (text: string) => void;
  onDone: (payload: {
    conversation_id: string;
    message: ChatMessage;
    context_panel?: ContextPanelData;
  }) => void;
}

export async function streamChatMessage(
  payload: {
    message: string;
    conversation_id?: string | null;
    subject?: string;
    explanation_mode?: string | null;
    document_id?: string | null;
    document_ids?: string[];
    web_search_enabled?: boolean;
    enabled_tools?: string[];
    memory_enabled?: boolean;
  },
  callbacks: StreamCallbacks,
  signal?: AbortSignal
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/chat/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new Error("Could not reach the backend server. Make sure uvicorn is running on port 8000.");
  }

  if (!res.ok || !res.body) {
    throw new Error(`Streaming request failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n\n");
    buffer = lines.pop() || "";
    for (const block of lines) {
      const dataLine = block
        .split("\n")
        .find((l) => l.startsWith("data: "));
      if (!dataLine) continue;
      const evt = JSON.parse(dataLine.slice(6));
      if (evt.type === "status") callbacks.onStatus(evt.label);
      else if (evt.type === "delta") callbacks.onDelta(evt.text);
      else if (evt.type === "done") callbacks.onDone(evt);
    }
  }
}

export function fetchMemories(): Promise<{ memories: MemoryItem[] }> {
  return request<{ memories: MemoryItem[] }>("/api/memory");
}

export function saveMemory(payload: {
  category: string;
  key: string;
  value: string;
  subject?: string;
  permission_granted: boolean;
}): Promise<{ memory: MemoryItem }> {
  return request<{ memory: MemoryItem }>("/api/memory", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function deleteMemory(memoryId: string): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/api/memory/${memoryId}`, { method: "DELETE" });
}

export function clearAllMemories(): Promise<{ deleted_count: number }> {
  return request<{ deleted_count: number }>("/api/memory", { method: "DELETE" });
}

export function fetchSavedAnswers(): Promise<{ saved_answers: SavedAnswer[] }> {
  return request<{ saved_answers: SavedAnswer[] }>("/api/saved-answers");
}

export function saveAnswer(payload: {
  message_id: string;
  title: string;
  content: string;
  subject: string;
  citations: unknown[];
}): Promise<{ saved_answer: SavedAnswer }> {
  return request<{ saved_answer: SavedAnswer }>("/api/saved-answers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function deleteSavedAnswer(savedId: string): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/api/saved-answers/${savedId}`, { method: "DELETE" });
}

export function fetchSettings(): Promise<{ settings: UserSettings }> {
  return request<{ settings: UserSettings }>("/api/settings");
}

export function updateSettings(patch: Partial<UserSettings>): Promise<{ settings: UserSettings }> {
  return request<{ settings: UserSettings }>("/api/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
}

export function fetchDashboard(): Promise<DashboardSummary> {
  return request<DashboardSummary>("/api/dashboard");
}

export function recordQuizAttempt(payload: {
  topic: string;
  subject: string;
  score: number;
  total: number;
}): Promise<{ attempt: Record<string, unknown> }> {
  return request<{ attempt: Record<string, unknown> }>("/api/exam/quiz-attempt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function generateExamMaterial(payload: {
  mode: string;
  topic: string;
  marks?: number;
  subject?: string;
  count?: number;
  document_id?: string | null;
  document_ids?: string[];
  extra_input?: string | null;
}): Promise<ExamGenerateResponse> {
  return request<ExamGenerateResponse>("/api/exam/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function evaluateStudentAnswer(payload: {
  question: string;
  student_answer: string;
  max_marks: number;
  subject?: string;
}): Promise<ExamEvaluateResponse> {
  return request<ExamEvaluateResponse>("/api/exam/evaluate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function runCalculatorTool(payload: {
  expression: string;
  operation: string;
  variable?: string;
}): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>("/api/tools/calculate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function runPythonTool(code: string): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>("/api/tools/python", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
}
