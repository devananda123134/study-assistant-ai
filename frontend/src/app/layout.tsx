import type { Metadata } from "next";
import "katex/dist/katex.min.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "StudyAI — Augmented LLM Study Assistant",
  description:
    "Personalized college study assistant with RAG over PDF/DOCX/PPTX/TXT/Images, Web Search, SymPy Calculator, Python Sandbox, Memory, and Exam Prep.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="font-sans antialiased bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        {children}
      </body>
    </html>
  );
}
