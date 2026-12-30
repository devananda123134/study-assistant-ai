"use client";

import React, { useEffect, useId, useState } from "react";

interface MermaidDiagramProps {
  code: string;
  title?: string;
  caption?: string;
}

export default function MermaidDiagram({ code, title, caption }: MermaidDiagramProps) {
  const uid = useId().replace(/:/g, "_");
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<string>("");

  useEffect(() => {
    let active = true;
    async function render() {
      try {
        const mermaid = (await import("mermaid")).default;
        const isDark = document.documentElement.classList.contains("dark");
        mermaid.initialize({
          startOnLoad: false,
          theme: isDark ? "dark" : "neutral",
          securityLevel: "strict",
        });
        const rendered = await mermaid.render(`mermaid_${uid}`, code);
        if (active) {
          setSvg(rendered.svg);
          setError("");
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not render diagram");
        }
      }
    }
    render();
    return () => {
      active = false;
    };
  }, [code, uid]);

  return (
    <div className="my-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {title && (
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
          {title}
        </div>
      )}
      {error ? (
        <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-200">{code}</pre>
      ) : svg ? (
        <div className="flex justify-center overflow-x-auto" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <div className="py-4 text-center text-xs text-slate-400">Rendering diagram...</div>
      )}
      {caption && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{caption}</p>}
    </div>
  );
}
