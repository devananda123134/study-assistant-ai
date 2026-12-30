"use client";

import React, { useState } from "react";
import { Calculator, Play, Terminal } from "lucide-react";
import { runCalculatorTool, runPythonTool } from "@/lib/api";

export default function ToolsWorkbench() {
  const [expression, setExpression] = useState("x^2 - 5*x + 6 = 0");
  const [operation, setOperation] = useState("solve");
  const [variable, setVariable] = useState("x");
  const [calcOutput, setCalcOutput] = useState<Record<string, unknown> | null>(null);

  const [code, setCode] = useState(
    "def fib(n):\n    a, b = 0, 1\n    for _ in range(n):\n        print(a, end=' ')\n        a, b = b, a + b\n\nfib(10)"
  );
  const [pyOutput, setPyOutput] = useState<Record<string, unknown> | null>(null);
  const [running, setRunning] = useState(false);

  async function handleCalc(e: React.FormEvent) {
    e.preventDefault();
    setRunning(true);
    try {
      const res = await runCalculatorTool({ expression, operation, variable });
      setCalcOutput(res);
    } finally {
      setRunning(false);
    }
  }

  async function handlePy(e: React.FormEvent) {
    e.preventDefault();
    setRunning(true);
    try {
      const res = await runPythonTool(code);
      setPyOutput(res);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6 lg:grid-cols-2">
      <form onSubmit={handleCalc} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2">
          <div className="rounded-lg bg-indigo-50 p-2 text-indigo-600">
            <Calculator className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900">Symbolic & Scientific Calculator</h3>
            <p className="text-xs text-slate-500">Powered by SymPy (solve, differentiate, integrate, simplify)</p>
          </div>
        </div>
        <input
          type="text"
          value={expression}
          onChange={(e) => setExpression(e.target.value)}
          placeholder="e.g. integrate x^2 * sin(x) or x^2 - 9 = 0"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-indigo-500 focus:outline-none"
        />
        <div className="flex gap-2">
          <select
            value={operation}
            onChange={(e) => setOperation(e.target.value)}
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="evaluate">Evaluate</option>
            <option value="simplify">Simplify</option>
            <option value="solve">Solve Equation</option>
            <option value="diff">Differentiate</option>
            <option value="integrate">Integrate</option>
            <option value="factor">Factor</option>
            <option value="expand">Expand</option>
          </select>
          <input
            type="text"
            value={variable}
            onChange={(e) => setVariable(e.target.value)}
            className="w-20 rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-sm"
            placeholder="x"
          />
          <button
            type="submit"
            disabled={running}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Compute
          </button>
        </div>
        {calcOutput && (
          <pre className="overflow-x-auto rounded-xl bg-slate-900 p-3 text-xs text-emerald-300">
            {JSON.stringify(calcOutput, null, 2)}
          </pre>
        )}
      </form>

      <form onSubmit={handlePy} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2">
          <div className="rounded-lg bg-emerald-50 p-2 text-emerald-600">
            <Terminal className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900">Sandboxed Python Runner</h3>
            <p className="text-xs text-slate-500">Test algorithms, numerical methods, and code snippets (5s timeout)</p>
          </div>
        </div>
        <textarea
          rows={6}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-slate-950 p-3 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={running}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
        >
          <Play className="h-3.5 w-3.5" />
          Run Python
        </button>
        {pyOutput && (
          <pre className="overflow-x-auto rounded-xl bg-slate-900 p-3 text-xs text-slate-200">
            {String(pyOutput.stdout || pyOutput.stderr || pyOutput.error || JSON.stringify(pyOutput, null, 2))}
          </pre>
        )}
      </form>
    </div>
  );
}
