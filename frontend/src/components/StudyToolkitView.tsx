"use client";

import React, { useState } from "react";
import {
  Award,
  BookOpen,
  Calculator,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  FileSpreadsheet,
  GitBranch,
  Layers,
  Lightbulb,
  Play,
  RotateCw,
  Sparkles,
} from "lucide-react";
import {
  evaluateStudentAnswer,
  generateExamMaterial,
  recordQuizAttempt,
  runCalculatorTool,
  runPythonTool,
} from "@/lib/api";
import type { ExamEvaluateResponse, ExamGenerateResponse, StudyDocument } from "@/lib/types";
import MarkdownRenderer from "./MarkdownRenderer";
import MermaidDiagram from "./MermaidDiagram";

interface StudyToolkitViewProps {
  subject: string;
  documents: StudyDocument[];
  onQuizCompleted: () => void;
}

type ToolId =
  | "revision_notes"
  | "flashcards"
  | "mcqs"
  | "question_paper"
  | "concept_explainer"
  | "math_solver"
  | "code_explainer"
  | "mindmap"
  | "revision_planner"
  | "important_questions"
  | "mark_answer"
  | "evaluate";

export default function StudyToolkitView({
  subject,
  documents,
  onQuizCompleted,
}: StudyToolkitViewProps) {
  const [tool, setTool] = useState<ToolId>("revision_notes");
  const [topic, setTopic] = useState("");
  const [marks, setMarks] = useState<number>(5);
  const [count, setCount] = useState<number>(5);
  const [documentId, setDocumentId] = useState<string>("");
  const [extraInput, setExtraInput] = useState("");
  const [loading, setLoading] = useState(false);

  const [genResult, setGenResult] = useState<ExamGenerateResponse | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [quizSaved, setQuizSaved] = useState(false);
  const [flippedCards, setFlippedCards] = useState<Record<number, boolean>>({});

  // Math solver state
  const [mathExpr, setMathExpr] = useState("x^2 - 5*x + 6 = 0");
  const [mathOp, setMathOp] = useState("solve");
  const [mathVar, setMathVar] = useState("x");
  const [mathOutput, setMathOutput] = useState<Record<string, unknown> | null>(null);

  // Code runner state
  const [pyCode, setPyCode] = useState(
    "def binary_search(arr, target):\n    lo, hi = 0, len(arr) - 1\n    while lo <= hi:\n        mid = (lo + hi) // 2\n        if arr[mid] == target:\n            return mid\n        elif arr[mid] < target:\n            lo = mid + 1\n        else:\n            hi = mid - 1\n    return -1\n\nprint(binary_search([2, 5, 8, 12, 16, 23], 12))"
  );
  const [pyOutput, setPyOutput] = useState<Record<string, unknown> | null>(null);

  // Answer evaluator state
  const [evalQuestion, setEvalQuestion] = useState("");
  const [studentAnswer, setStudentAnswer] = useState("");
  const [evalMaxMarks, setEvalMaxMarks] = useState<number>(5);
  const [evalResult, setEvalResult] = useState<ExamEvaluateResponse | null>(null);

  const toolsList: Array<{ id: ToolId; label: string; icon: React.ReactNode }> = [
    { id: "revision_notes", label: "Notes Summarizer", icon: <BookOpen className="h-3.5 w-3.5" /> },
    { id: "flashcards", label: "Flashcard Generator", icon: <Layers className="h-3.5 w-3.5" /> },
    { id: "mcqs", label: "MCQ Generator", icon: <CheckCircle2 className="h-3.5 w-3.5" /> },
    { id: "question_paper", label: "Question Paper", icon: <FileSpreadsheet className="h-3.5 w-3.5" /> },
    { id: "concept_explainer", label: "Concept Explainer", icon: <Lightbulb className="h-3.5 w-3.5" /> },
    { id: "math_solver", label: "Mathematical Solver", icon: <Calculator className="h-3.5 w-3.5" /> },
    { id: "code_explainer", label: "Code Explainer", icon: <Code2 className="h-3.5 w-3.5" /> },
    { id: "mindmap", label: "Mind Map Generator", icon: <GitBranch className="h-3.5 w-3.5" /> },
    { id: "revision_planner", label: "Revision Planner", icon: <Calendar className="h-3.5 w-3.5" /> },
    { id: "important_questions", label: "Important Qs", icon: <Sparkles className="h-3.5 w-3.5" /> },
    { id: "mark_answer", label: "Exam Marks Answer", icon: <Award className="h-3.5 w-3.5" /> },
    { id: "evaluate", label: "Evaluate Answer", icon: <ClipboardCheck className="h-3.5 w-3.5" /> },
  ];

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    const effectiveTopic = tool === "code_explainer" && !topic.trim() ? "Explain this code snippet" : topic.trim();
    if (!effectiveTopic) return;
    setLoading(true);
    setGenResult(null);
    setSelectedAnswers({});
    setQuizSaved(false);
    setFlippedCards({});
    try {
      const res = await generateExamMaterial({
        mode: tool,
        topic: effectiveTopic,
        marks,
        subject,
        count,
        document_id: documentId || null,
        extra_input: tool === "code_explainer" ? pyCode : extraInput || null,
      });
      setGenResult(res);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmitQuizScore(questions: Array<Record<string, unknown>>) {
    let score = 0;
    questions.forEach((q, idx) => {
      if (selectedAnswers[idx] === Number(q.correct_index)) score += 1;
    });
    await recordQuizAttempt({
      topic: topic.trim() || "Study Quiz",
      subject: subject || "General",
      score,
      total: questions.length,
    });
    setQuizSaved(true);
    onQuizCompleted();
  }

  async function handleMathSolve(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      setMathOutput(await runCalculatorTool({ expression: mathExpr, operation: mathOp, variable: mathVar }));
    } finally {
      setLoading(false);
    }
  }

  async function handleRunPython() {
    setLoading(true);
    try {
      setPyOutput(await runPythonTool(pyCode));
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
      setEvalResult(
        await evaluateStudentAnswer({
          question: evalQuestion.trim(),
          student_answer: studentAnswer.trim(),
          max_marks: evalMaxMarks,
          subject,
        })
      );
    } finally {
      setLoading(false);
    }
  }

  const data = (genResult?.data || {}) as Record<string, unknown>;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">Study Toolkit</h2>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Dedicated interactive study tools powered by your uploaded notes, SymPy, Python, and Gemini.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {toolsList.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setTool(t.id);
                setGenResult(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                tool === t.id
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mathematical Solver */}
      {tool === "math_solver" && (
        <form
          onSubmit={handleMathSolve}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
        >
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">SymPy Mathematical Solver</h3>
          <div className="grid gap-3 md:grid-cols-4">
            <input
              type="text"
              value={mathExpr}
              onChange={(e) => setMathExpr(e.target.value)}
              placeholder="e.g. x^2 - 5*x + 6 = 0 or x^3 * sin(x)"
              className="md:col-span-2 rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            <select
              value={mathOp}
              onChange={(e) => setMathOp(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="solve">Solve Equation</option>
              <option value="evaluate">Evaluate</option>
              <option value="simplify">Simplify</option>
              <option value="diff">Differentiate</option>
              <option value="integrate">Integrate</option>
              <option value="factor">Factor</option>
              <option value="expand">Expand</option>
            </select>
            <div className="flex gap-2">
              <input
                type="text"
                value={mathVar}
                onChange={(e) => setMathVar(e.target.value)}
                className="w-16 rounded-xl border border-slate-300 px-2 py-2 text-center font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
                placeholder="x"
              />
              <button
                type="submit"
                disabled={loading}
                className="flex-1 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
              >
                Solve
              </button>
            </div>
          </div>
          {mathOutput && (
            <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 text-xs text-emerald-300">
              {JSON.stringify(mathOutput, null, 2)}
            </pre>
          )}
        </form>
      )}

      {/* Answer Evaluator */}
      {tool === "evaluate" && (
        <form
          onSubmit={handleEvaluate}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="grid gap-3 sm:grid-cols-4">
            <input
              type="text"
              placeholder="Exam question (e.g. Explain Backpropagation)"
              value={evalQuestion}
              onChange={(e) => setEvalQuestion(e.target.value)}
              required
              className="sm:col-span-3 rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            <select
              value={evalMaxMarks}
              onChange={(e) => setEvalMaxMarks(Number(e.target.value))}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              {[2, 3, 5, 10, 15].map((m) => (
                <option key={m} value={m}>
                  Out of {m} Marks
                </option>
              ))}
            </select>
          </div>
          <textarea
            rows={5}
            placeholder="Paste your practice answer here..."
            value={studentAnswer}
            onChange={(e) => setStudentAnswer(e.target.value)}
            required
            className="w-full rounded-xl border border-slate-300 p-3 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {loading ? "Evaluating..." : "Evaluate Answer"}
          </button>

          {evalResult && (
            <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              {!evalResult.ok || !evalResult.evaluation ? (
                <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{evalResult.error}</div>
              ) : (
                <>
                  <div className="flex items-center justify-between rounded-xl bg-indigo-50 p-4 dark:bg-indigo-950/50">
                    <div>
                      <div className="text-xs font-medium uppercase text-indigo-600 dark:text-indigo-400">Score</div>
                      <div className="text-2xl font-bold text-indigo-950 dark:text-white">
                        {evalResult.evaluation.awarded_marks} / {evalResult.evaluation.max_marks}
                      </div>
                    </div>
                    <div className="text-lg font-semibold text-indigo-700 dark:text-indigo-300">
                      {evalResult.evaluation.percentage}%
                    </div>
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-300">{evalResult.evaluation.constructive_feedback}</p>
                  <MarkdownRenderer content={evalResult.evaluation.improved_model_answer} />
                </>
              )}
            </div>
          )}
        </form>
      )}

      {/* LLM + RAG Powered Tools */}
      {tool !== "math_solver" && tool !== "evaluate" && (
        <form
          onSubmit={handleGenerate}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="grid gap-3 md:grid-cols-4">
            <input
              type="text"
              placeholder={
                tool === "code_explainer"
                  ? "Algorithm or function name (e.g. Binary Search)"
                  : "Topic, chapter, or module (e.g. Perceptron & Backpropagation)"
              }
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              required={tool !== "code_explainer"}
              className="md:col-span-2 rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            {tool === "mark_answer" ? (
              <select
                value={marks}
                onChange={(e) => setMarks(Number(e.target.value))}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                {[2, 3, 5, 10, 15].map((m) => (
                  <option key={m} value={m}>
                    {m} Marks Format
                  </option>
                ))}
              </select>
            ) : tool === "mcqs" || tool === "flashcards" || tool === "important_questions" || tool === "revision_planner" ? (
              <select
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                {[3, 5, 7, 10].map((c) => (
                  <option key={c} value={c}>
                    {c} {tool === "revision_planner" ? "Days" : "Items"}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={extraInput}
                onChange={(e) => setExtraInput(e.target.value)}
                placeholder="Optional preference (e.g. beginner)"
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            )}

            <select
              value={documentId}
              onChange={(e) => setDocumentId(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">All Uploaded Notes</option>
              {documents.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.filename}
                </option>
              ))}
            </select>
          </div>

          {tool === "code_explainer" && (
            <div className="space-y-2">
              <textarea
                rows={7}
                value={pyCode}
                onChange={(e) => setPyCode(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-950 p-3 font-mono text-xs text-slate-100"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleRunPython}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Play className="h-3.5 w-3.5" />
                  Run in Python Sandbox
                </button>
              </div>
              {pyOutput && (
                <pre className="overflow-x-auto rounded-xl bg-slate-950 p-3 text-xs text-emerald-300">
                  {String(pyOutput.stdout || pyOutput.stderr || pyOutput.error || "")}
                </pre>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {loading ? "Generating..." : "Run Study Tool"}
          </button>

          {genResult && (
            <div className="space-y-4 border-t border-slate-200 pt-4 dark:border-slate-800">
              {!genResult.ok ? (
                <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">{genResult.error}</div>
              ) : (
                <>
                  {tool === "mcqs" && Array.isArray(data.questions) && (
                    <div className="space-y-4">
                      {(data.questions as Array<Record<string, unknown>>).map((q, qIdx) => {
                        const chosen = selectedAnswers[qIdx];
                        const correctIdx = Number(q.correct_index);
                        return (
                          <div key={qIdx} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                            <p className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">
                              Q{qIdx + 1}. {String(q.question)}
                            </p>
                            <div className="grid gap-2 sm:grid-cols-2">
                              {((q.options as string[]) || []).map((opt, oIdx) => {
                                let style = "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800";
                                if (chosen !== undefined) {
                                  if (oIdx === correctIdx) style = "border-emerald-400 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200";
                                  else if (chosen === oIdx) style = "border-rose-400 bg-rose-50 text-rose-900 dark:bg-rose-950/60 dark:text-rose-200";
                                }
                                return (
                                  <button
                                    type="button"
                                    key={oIdx}
                                    onClick={() => setSelectedAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))}
                                    className={`rounded-xl border px-3 py-2 text-left text-sm transition ${style}`}
                                  >
                                    {opt}
                                  </button>
                                );
                              })}
                            </div>
                            {chosen !== undefined && (
                              <p className="mt-2 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                <strong>Explanation:</strong> {String(q.explanation || "")}
                              </p>
                            )}
                          </div>
                        );
                      })}
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          disabled={quizSaved}
                          onClick={() => handleSubmitQuizScore(data.questions as Array<Record<string, unknown>>)}
                          className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {quizSaved ? "Score Saved to Dashboard!" : "Save Quiz Score to Dashboard"}
                        </button>
                      </div>
                    </div>
                  )}

                  {tool === "flashcards" && Array.isArray(data.cards) && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      {(data.cards as Array<Record<string, unknown>>).map((card, idx) => {
                        const flipped = Boolean(flippedCards[idx]);
                        return (
                          <div
                            key={idx}
                            onClick={() => setFlippedCards((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                            className="cursor-pointer rounded-2xl border border-indigo-200 bg-indigo-50/30 p-4 shadow-sm transition hover:shadow dark:border-indigo-900 dark:bg-indigo-950/30"
                          >
                            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                              <span>{flipped ? "ANSWER" : `CARD ${idx + 1}`}</span>
                              <RotateCw className="h-3.5 w-3.5" />
                            </div>
                            <p className="text-sm font-medium text-slate-900 dark:text-white">
                              {String(flipped ? card.back : card.front)}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {tool === "mindmap" && Boolean(data.mermaid_code) && (
                    <MermaidDiagram title={String(data.title || topic)} code={String(data.mermaid_code)} />
                  )}

                  {tool === "question_paper" && Array.isArray(data.sections) && (
                    <div className="space-y-4 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                      <div className="flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                        <h3 className="text-base font-bold">{String(data.title || topic)}</h3>
                        <span className="text-xs font-semibold text-indigo-600">
                          Total Marks: {String(data.total_marks || 100)}
                        </span>
                      </div>
                      {(data.sections as Array<Record<string, unknown>>).map((sec, sIdx) => (
                        <div key={sIdx} className="space-y-2">
                          <h4 className="text-sm font-bold text-indigo-700 dark:text-indigo-400">{String(sec.name)}</h4>
                          <p className="text-xs text-slate-500">{String(sec.instructions || "")}</p>
                          <ul className="space-y-1.5 text-sm">
                            {((sec.questions as Array<Record<string, unknown>>) || []).map((q, qIdx) => (
                              <li key={qIdx} className="flex justify-between gap-4">
                                <span>
                                  <strong>{String(q.number || qIdx + 1)}.</strong> {String(q.question)}
                                </span>
                                <span className="shrink-0 font-semibold text-slate-500">[{String(q.marks)}M]</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}

                  {tool === "revision_planner" && Array.isArray(data.days) && (
                    <div className="grid gap-3 md:grid-cols-2">
                      {(data.days as Array<Record<string, unknown>>).map((day, idx) => (
                        <div key={idx} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                          <div className="text-xs font-bold uppercase text-indigo-600 dark:text-indigo-400">
                            {String(day.day)}
                          </div>
                          <div className="mt-1 text-xs font-semibold text-slate-800 dark:text-slate-100">
                            Goal: {String(day.goal || "")}
                          </div>
                          <ul className="mt-2 list-disc pl-4 text-xs text-slate-600 dark:text-slate-300">
                            {((day.activities as string[]) || []).map((act, aIdx) => (
                              <li key={aIdx}>{act}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}

                  {tool === "important_questions" && Array.isArray(data.questions) && (
                    <div className="space-y-3">
                      {(data.questions as Array<Record<string, unknown>>).map((item, idx) => (
                        <div key={idx} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                          <div className="mb-1 flex items-center gap-2">
                            <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                              {String(item.marks || 5)} Marks
                            </span>
                            <span className="text-xs text-slate-500">{String(item.focus_area || "")}</span>
                          </div>
                          <p className="text-sm font-semibold text-slate-900 dark:text-white">{String(item.question)}</p>
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{String(item.outline || "")}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {(tool === "revision_notes" || tool === "mark_answer" || tool === "concept_explainer" || tool === "code_explainer") && (
                    <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                      <MarkdownRenderer
                        content={String(
                          data.summary_markdown ||
                            data.answer_markdown ||
                            data.detailed_markdown ||
                            data.explanation_markdown ||
                            ""
                        )}
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </form>
      )}
    </div>
  );
}
