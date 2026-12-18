// 入力欄の部品（金額は空欄 = 不明。0円とは区別する）
import { type ReactNode, useId, useState } from "react";
import { parseYen } from "../../ui/format";
import { Switch } from "../../ui/components";

export function Section({ title, note, children }: { title?: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="form-section">
      {title ? <span className="eyebrow">{title}</span> : null}
      <div className="form-group">{children}</div>
      {note ? <div className="form-note">{note}</div> : null}
    </div>
  );
}

export function TextField({ label, value, onChange, placeholder, mono, type = "text", inputMode, autoCapitalize, testid }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean; type?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"]; autoCapitalize?: string; testid?: string;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type={type} value={value} placeholder={placeholder} className={mono ? "mono" : ""} inputMode={inputMode}
        autoCapitalize={autoCapitalize} autoCorrect="off" spellCheck={false} data-testid={testid} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function TextArea({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const id = useId();
  return (
    <div className="field vertical">
      <label htmlFor={id} className="small">{label}</label>
      <textarea id={id} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function YenField({ label, value, onChange, testid }: { label: string; value: number | null; onChange: (v: number | null) => void; testid?: string }) {
  const id = useId();
  const [text, setText] = useState(value === null ? "" : String(value));
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} inputMode="numeric" className="mono" placeholder="未入力" value={text} data-testid={testid}
        onChange={(e) => {
          const v = parseYen(e.target.value);
          setText(v === null ? "" : String(v));
          onChange(v);
        }} />
      <span className="suffix">円</span>
    </div>
  );
}

export function ToggleField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="field">
      <span className="label" style={{ color: "var(--text1)" }}>{label}</span>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

export function SelectField<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

export function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="date" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
