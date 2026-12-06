/** Rapport OS "Bridge" mark: two overlapping circles, the shared space lit orange (you and your client, connected). */
export function BridgeMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className={className}>
      <rect width="48" height="48" rx="12" fill="#0b1114" />
      <circle cx="19" cy="24" r="9" fill="none" stroke="#fff" strokeWidth="2" />
      <circle cx="29" cy="24" r="9" fill="none" stroke="#fff" strokeWidth="2" />
      <path d="M24 16.5a9 9 0 0 1 0 15a9 9 0 0 1 0-15Z" fill="#ff791b" />
    </svg>
  );
}

export function BridgeLogo() {
  return (
    <span className="flex items-center gap-2.5">
      <BridgeMark size={32} className="shrink-0" />
      <span className="flex items-start">
        <span className="text-[20px] font-bold leading-none tracking-tight text-white">Rapport</span>
        <span className="ml-0.5 text-[10px] font-bold leading-none text-accent-500">OS</span>
      </span>
    </span>
  );
}
