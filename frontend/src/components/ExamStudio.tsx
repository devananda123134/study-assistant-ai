"use client";

import React, { useState } from "react";
import { Award, BookOpen, CheckCircle2, ClipboardCheck, HelpCircle, Layers, RotateCw, Sparkles } from "lucide-react";
import { evaluateStudentAnswer, generateExamMaterial } from "@/lib/api";
import type { ExamEvaluateResponse, ExamGenerateResponse, StudyDocument } from "@/lib/types";
import MarkdownRenderer from "./MarkdownRenderer";

interface ExamStudioProps {
  subject: string;
  documents: StudyDocument[];
}

type ExamMode =
  | "mark_answer"
  | "mcqs"
  | "flashcards"
  | "important_questions"
  | "chapter_summary"
  | "revision_notes"
  | "evaluate";

export default function ExamStudio({ subject, documents }: ExamStudioProps) {
  const [mode, setMode] = useState<ExamMode>("mark_answer");
  const [topic, setTopic] = useState("");
  const [marks, setMarks] = useState<number>(5);
  const [count, setCount] = useState<number>(5);
  const [documentId, setDocumentId] = useState<string>("");
  const [loading, setLoading] = useState(false);

  const [genResult, setGenResult] = useState<ExamGenerateResponse | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [flippedCards, setFlippedCards] = useState<Record<number, boolean>>({});

  // Evaluation state
  const [evalQuestion, setEvalQuestion] = useState("");
  const [studentAnswer, setStudentAnswer] = useState("");
  const [evalMaxMarks, setEvalMaxMarks] = useState<number>(5);
  const [evalResult, setEvalResult] = useState<ExamEvaluateResponse | null>(null);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!topic.trim()) return;
    setLoading(true);
    setGenResult(null);
    setSelectedAnswers({});
    setFlippedCards({});
    try {
      const res = await generateExamMaterial({
        mode,
        topic: topic.trim(),
        marks,
        subject,
        count,
        document_id: documentId || null,
      });
      setGenResult(res);
    } finally {
      setLoading(false);
    }
  }

  async function handleEvaluate(e: React.FormEvent) {
    e.preventDefault();
    if (!evalQuestion.trim() || !studentAnswer.trim()) return;
    setLoading(true);
    setEvalResult(null);
    try {
      const res = await evaluateStudentAnswer({
        question: evalQuestion.trim(),
        student_answer: studentAnswer.trim(),
        max_marks: evalMaxMarks,
        subject,
      });
      setEvalResult(res);
    } finally {
      setLoading(false);
    }
  }

  const tabs: { id: ExamMode; label: string; icon: React.ReactNode }[] = [
    { id: "mark_answer", label: "Mark-Based Answer", icon: <Award className="h-4 w-4" /> },
    { id: "mcqs", label: "MCQs Quiz", icon: <CheckCircle2 className="h-4 w-4" /> },
    { id: "flashcards", label: "Flashcards", icon: <Layers className="h-4 w-4" /> },
    { id: "important_questions", label: "Important Qs", icon: <HelpCircle className="h-4 w-4" /> },
    { id: "revision_notes", label: "Revision Notes", icon: <BookOpen className="h-4 w-4" /> },
    { id: "evaluate", label: "Evaluate Answer", icon: <ClipboardCheck className="h-4 w-4" /> },
  ];

  const data = (genResult?.data || {}) as Record<string, unknown>;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Examination Preparation Studio</h2>
        <p className="mt-0.5 text-sm text-slate-500">
          Generate exam-ready answers (2, 3, 5, 10, 15 marks), interactive MCQs, flashcards, revision sheets, or get feedback on your practice answers—prioritizing your uploaded notes.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setMode(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                mode === t.id
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {mode === "evaluate" ? (
        <form onSubmit={handleEvaluate} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="grid gap-3 sm:grid-cols-4">
            <input
              type="text"
              placeholder="Exam question (e.g. Explain ACID properties in DBMS)"
              value={evalQuestion}
              onChange={(e) => setEvalQuestion(e.target.value)}
              required
              className="sm:col-span-3 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
            <select
              value={evalMaxMarks}
              onChange={(e) => setEvalMaxMarks(Number(e.target.value))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              {[2, 3, 5, 10, 15].map((m) => (
                <option key={m} value={m}>
                  Out of {m} Marks
                </option>
              ))}
            </select>
          </div>
          <textarea
            rows={6}
            placeholder="Write or paste your practice answer here..."
            value={studentAnswer}
            onChange={(e) => setStudentAnswer(e.target.value)}
            required
            className="w-full rounded-lg border border-slate-300 p-3 text-sm focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {loading ? "Evaluating..." : "Evaluate My Answer"}
          </button>

          {evalResult && (
            <div className="mt-4 space-y-4 border-t border-slate-200 pt-4">
              {!evalResult.ok || !evalResult.evaluation ? (
                <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{evalResult.error}</div>
              ) : (
                <>
                  <div className="flex items-center justify-between rounded-xl bg-indigo-50 p-4">
                    <div>
                      <div className="text-xs font-medium uppercase text-indigo-600">Score Awarded</div>
                      <div className="text-2xl font-bold text-indigo-950">
                        {evalResult.evaluation.awarded_marks} / {evalResult.evaluation.max_marks}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-indigo-600">Percentage</div>
                      <div className="text-lg font-semibold text-indigo-900">
                        {evalResult.evaluation.percentage}%
                      </div>
                    </div>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                      <h4 className="mb-2 text-sm font-semibold text-emerald-900">Strengths</h4>
                      <ul className="list-disc space-y-1 pl-4 text-sm text-emerald-800">
                        {(evalResult.evaluation.strengths || []).map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
                      <h4 className="mb-2 text-sm font-semibold text-amber-900">Missing Points</h4>
                      <ul className="list-disc space-y-1 pl-4 text-sm text-amber-800">
                        {(evalResult.evaluation.missing_points || []).map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-4">
                    <h4 className="mb-1 text-sm font-semibold text-slate-900">Constructive Feedback</h4>
                    <p className="text-sm text-slate-700">{evalResult.evaluation.constructive_feedback}</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <h4 className="mb-2 text-sm font-semibold text-slate-900">Improved Model Answer</h4>
                    <MarkdownRenderer content={evalResult.evaluation.improved_model_answer} />
                  </div>
                </>
              )}
            </div>
          )}
        </form>
      ) : (
        <form onSubmit={handleGenerate} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="grid gap-3 md:grid-cols-4">
            <input
              type="text"
              placeholder="Topic, chapter, or exam question (e.g. Dijkstra's Algorithm)"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              required
              className="md:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
            {mode === "mark_answer" ? (
              <select
                value={marks}
                onChange={(e) => setMarks(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                {[2, 3, 5, 10, 15].map((m) => (
                  <option key={m} value={m}>
                    {m} Marks Format
                  </option>
                ))}
              </select>
            ) : mode !== "revision_notes" && mode !== "chapter_summary" ? (
              <select
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                {[3, 5, 8, 10].map((c) => (
                  <option key={c} value={c}>
                    {c} Items
                  </option>
                ))}
              </select>
            ) : (
              <div />
            )}

            <select
              value={documentId}
              onChange={(e) => setDocumentId(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="">All Uploaded Notes</option>
              {documents.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.filename}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {loading ? "Generating..." : "Generate Exam Material"}
          </button>

          {genResult && (
            <div className="mt-4 space-y-4 border-t border-slate-200 pt-4">
              {!genResult.ok ? (
                <div className="space-y-2 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                  <div className="font-semibold">Generation Paused</div>
                  <p>{genResult.error}</p>
                </div>
              ) : (
                <>
                  {mode === "mark_answer" && (
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                      <div className="flex items-center justify-between">
                        <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">
                          {String(data.marks || marks)} Marks Model Answer
                        </span>
                        <span className="text-xs text-slate-500">
                          {genResult.grounded_in_notes ? "Prioritized from uploaded notes" : "General academic synthesis"}
                        </span>
                      </div>
                      <MarkdownRenderer content={String(data.answer_markdown || "")} />
                    </div>
                  )}

                  {mode === "mcqs" && Array.isArray(data.questions) && (
                    <div className="space-y-4">
                      {(data.questions as Array<Record<string, unknown>>).map((q, qIdx) => {
                        const chosen = selectedAnswers[qIdx];
                        const correctIdx = Number(q.correct_index);
                        return (
                          <div key={qIdx} className="rounded-xl border border-slate-200 p-4">
                            <p className="mb-2 text-sm font-semibold text-slate-900">
                              Q{qIdx + 1}. {String(q.question)}
                            </p>
                            <div className="grid gap-2 sm:grid-cols-2">
                              {((q.options as string[]) || []).map((opt, oIdx) => {
                                const isChosen = chosen === oIdx;
                                const isCorrect = oIdx === correctIdx;
                                let style = "border-slate-200 hover:bg-slate-50";
                                if (chosen !== undefined) {
                                  if (isCorrect) style = "border-emerald-400 bg-emerald-50 text-emerald-900";
                                  else if (isChosen) style = "border-rose-400 bg-rose-50 text-rose-900";
                                }
                                return (
                                  <button
                                    type="button"
                                    key={oIdx}
                                    onClick={() => setSelectedAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))}
                                    className={`rounded-lg border px-3 py-2 text-left text-sm transition ${style}`}
                                  >
                                    {opt}
                                  </button>
                                );
                              })}
                            </div>
                            {chosen !== undefined && (
                              <p className="mt-2 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
                                <strong>Explanation:</strong> {String(q.explanation || "")}
                                {q.source_ref ? ` (Source: ${String(q.source_ref)})` : ""}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {mode === "flashcards" && Array.isArray(data.cards) && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      {(data.cards as Array<Record<string, unknown>>).map((card, cIdx) => {
                        const flipped = Boolean(flippedCards[cIdx]);
                        return (
                          <div
                            key={cIdx}
                            onClick={() => setFlippedCards((prev) => ({ ...prev, [cIdx]: !prev[cIdx] }))}
                            className="cursor-pointer rounded-xl border border-indigo-200 bg-gradient-to-br from-white to-indigo-50/40 p-4 shadow-sm transition hover:shadow"
                          >
                            <div className="mb-2 flex items-center justify-between text-xs font-medium text-indigo-600">
                              <span>{flipped ? "ANSWER" : `CARD ${cIdx + 1} • QUESTION`}</span>
                              <RotateCw className="h-3.5 w-3.5" />
                            </div>
                            <p className="text-sm font-medium text-slate-900">
                              {String(flipped ? card.back : card.front)}
                            </p>
                            {!flipped && Boolean(card.hint) && (
                              <p className="mt-2 text-xs text-slate-500">Hint: {String(card.hint)}</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {mode === "important_questions" && Array.isArray(data.questions) && (
                    <div className="space-y-3">
                      {(data.questions as Array<Record<string, unknown>>).map((item, idx) => (
                        <div key={idx} className="rounded-xl border border-slate-200 p-4">
                          <div className="mb-1 flex items-center gap-2">
                            <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                              {String(item.marks || 5)} Marks
                            </span>
                            <span className="text-xs text-slate-500">{String(item.focus_area || "")}</span>
                          </div>
                          <p className="text-sm font-semibold text-slate-900">{String(item.question)}</p>
                          <p className="mt-1 text-xs text-slate-600">{String(item.outline || "")}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {(mode === "revision_notes" || mode === "chapter_summary") && (
                    <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                      <h3 className="text-base font-bold text-slate-900">{String(data.title || topic)}</h3>
                      <MarkdownRenderer content={String(data.summary_markdown || "")} />
                    </div>
                  )}
                </>
              )}

              {genResult.citations.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Matched Study Note Citations
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {genResult.citations.map((c, idx) => (
                      <span
                        key={idx}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700"
                      >
                        📄 {c.document_name} (p.{c.page_number}
                        {c.section_title ? `, ${c.section_title}` : ""})
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </form>
      )}
    </div>
  );
}
