/** Preformatted text in code type, scrolled sideways rather than wrapped. */
export function CodeBlock({ children, label }: { children: string; label?: string }) {
  return (
    <pre
      aria-label={label}
      tabIndex={0}
      className="text-code m-0 overflow-x-auto rounded-[10px] border border-border bg-muted p-4 [overflow-wrap:normal]"
    >
      {children}
    </pre>
  );
}
