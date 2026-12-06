import { renderBlocks, type ContractFields, type Run, type SignatureInfo } from "@/lib/contract-defs";
import { cx } from "@/components/ui";

function Runs({ runs }: { runs: Run[] }) {
  return (
    <>
      {runs.map((r, i) => (
        <span
          key={i}
          className={cx(r.bold && "font-semibold", r.missing ? "rounded bg-amber-200 px-1 text-amber-900" : r.field && "rounded bg-orange-100/70 px-0.5")}
          title={r.field ? `Field: ${r.field}` : undefined}
        >
          {r.text}
        </span>
      ))}
    </>
  );
}

function SigLine({ label, value, script }: { label: string; value: string | null; script?: boolean }) {
  return (
    <div className="mt-3">
      <div className="text-[9px] uppercase tracking-wider text-zinc-500">{label}</div>
      <div className={cx("min-h-6 border-b border-zinc-400 pb-0.5", script && "italic text-lg")}>{value}</div>
    </div>
  );
}

/** Paper-style preview: the same blocks the PDF is built from. */
export function ContractPreview({ body, fields, sig }: { body: string; fields: ContractFields; sig: SignatureInfo }) {
  const blocks = renderBlocks(body, fields);
  return (
    <article className="rounded-md bg-white px-10 py-10 font-[Helvetica,Arial,sans-serif] text-[13px] leading-relaxed text-[#1f2328] shadow-2xl">
      {blocks.map((b, i) => {
        if (b.type === "h1")
          return (
            <div key={i} className="mb-4">
              <h1 className="text-2xl font-bold text-[#0b1f3a]">
                <Runs runs={b.runs} />
              </h1>
              <div className="mt-1.5 h-[3px] w-9 bg-[#ff791b]" />
            </div>
          );
        if (b.type === "h2")
          return (
            <h2 key={i} className="mb-2 mt-5 text-[15px] font-bold text-[#0b1f3a]">
              <Runs runs={b.runs} />
            </h2>
          );
        if (b.type === "li")
          return (
            <div key={i} className="mb-1 flex gap-2 pl-3">
              <span>•</span>
              <p>
                <Runs runs={b.runs} />
              </p>
            </div>
          );
        if (b.type === "p")
          return (
            <p key={i} className="mb-2.5">
              <Runs runs={b.runs} />
            </p>
          );
        return (
          <div key={i} className="mt-4 grid grid-cols-2 gap-6">
            <div>
              <div className="font-bold text-[#0b1f3a]">Provider</div>
              <div>{sig.providerName}</div>
              <SigLine label="Signature" value={sig.providerSigned} script />
              <SigLine label="Name" value={sig.providerSigner} />
              <SigLine label="Title" value="Founder" />
              <SigLine label="Date signed" value={sig.providerDate} />
            </div>
            <div>
              <div className="font-bold text-[#0b1f3a]">Client</div>
              <div>{sig.clientBusiness}</div>
              <SigLine label="Signature" value={sig.clientSigned} script />
              <SigLine label="Name" value={sig.clientName} />
              <SigLine label="Title" value={sig.clientTitle} />
              <SigLine label="Date signed" value={sig.clientDate} />
            </div>
          </div>
        );
      })}
    </article>
  );
}
