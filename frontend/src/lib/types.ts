export interface HealthStatus {
  status: string;
  gemini_configured: boolean;
  gemini_model: string;
  document_count: number;
  memory_count: number;
}

export interface StudyDocument {
  id: string;
  filename: string;
  file_type: string;
  subject: string;
  page_count: number;
  chunk_count: number;
  file_size_bytes: number;
  ocr_applied: boolean;
  created_at: string;
}

export interface DocumentPreviewChunk {
  chunk_index: number;
  page_number: number;
  section_title: string;
  content: string;
}

export interface DocumentPreviewResponse {
  document: StudyDocument;
  chunks: DocumentPreviewChunk[];
}

export interface Citation {
  source_type: "uploaded_document" | "external_web";
  document_id?: string;
  document_name?: string;
  page_number?: number;
  section_title?: string;
  score?: number;
  title?: string;
  url?: string;
  source_name?: string;
  excerpt?: string;
}

export interface ToolTrace {
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  duration_ms: number;
}

export interface DiagramArtifact {
  title: string;
  diagram_type: string;
  mermaid_code: string;
  caption?: string;
}

export interface MemoryProposal {
  category: "preference" | "studied_topic" | "difficult_topic" | "progress" | "goal";
  key: string;
  value: string;
  subject?: string;
  reason?: string;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  citations: Citation[];
  tool_traces: ToolTrace[];
  diagrams: DiagramArtifact[];
  memory_proposals: MemoryProposal[];
  created_at: string;
}

export interface ContextPanelData {
  related_concepts: string[];
  follow_up_questions: string[];
}

export interface ConversationSummary {
  id: string;
  title: string;
  subject: string;
  message_count: number;
  created_at: string;
  updated_at: string;
}

export interface MemoryItem {
  id: string;
  category: "preference" | "studied_topic" | "difficult_topic" | "progress" | "goal";
  key: string;
  value: string;
  subject: string;
  permission_granted: number;
  created_at: string;
  updated_at: string;
}

export interface SavedAnswer {
  id: string;
  message_id: string;
  title: string;
  content: string;
  subject: string;
  citations: Citation[];
  created_at: string;
}

export interface UserSettings {
  id: string;
  memory_enabled: boolean;
  web_search_default: boolean;
  theme: "light" | "dark";
  preferred_style: string;
  student_name: string;
  student_course: string;
  updated_at: string;
}

export interface DashboardSummary {
  total_documents: number;
  total_pages: number;
  subjects_studied: string[];
  total_conversations: number;
  saved_answers_count: number;
  completed_quizzes: number;
  average_quiz_score: number;
  quiz_history: Array<{
    id: string;
    topic: string;
    subject: string;
    score: number;
    total: number;
    percentage: number;
    created_at: string;
  }>;
  recent_conversations: Array<{
    id: string;
    title: string;
    subject: string;
    updated_at: string;
    message_count: number;
  }>;
  recent_documents: StudyDocument[];
  frequently_studied_topics: Array<{ topic: string; subject: string; detail: string }>;
  recommended_revision: Array<{ topic: string; subject: string; reason: string }>;
}

export interface ExamGenerateResponse {
  ok: boolean;
  session_id?: string;
  mode: string;
  topic: string;
  marks?: number;
  grounded_in_notes: boolean;
  citations: Citation[];
  error?: string;
  data: Record<string, unknown> | null;
}

export interface ExamEvaluateResponse {
  ok: boolean;
  grounded_in_notes?: boolean;
  citations: Citation[];
  error?: string;
  evaluation: {
    awarded_marks: number;
    max_marks: number;
    percentage: number;
    strengths: string[];
    missing_points: string[];
    constructive_feedback: string;
    improved_model_answer: string;
  } | null;
}
