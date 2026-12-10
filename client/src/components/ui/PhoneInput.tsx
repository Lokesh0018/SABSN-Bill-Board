import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';
import { COUNTRIES, cleanNational, countryFromPaste, countryOf, joinPhone, splitPhone, type Country } from '@/lib/phone';

/**
 * Country code + number. `value` / `onChange` use the stored form: India = 10 digits, others = "+<code><number>".
 * The number box stops at that country's longest number; India is the default.
 */
export function PhoneInput({ value, onChange, id, className }: { value: string; onChange: (v: string) => void; id?: string; className?: string }) {
  const [country, setCountry] = useState<Country>(() => splitPhone(value).country);
  // a number set from outside (an old customer picked) brings its own country
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value) { const c = splitPhone(value).country; if (c.dial !== country.dial) setCountry(c); }
  }
  const national = value ? (value.startsWith('+') ? splitPhone(value).national : value) : '';

  const pickCountry = (c: Country) => { setCountry(c); onChange(joinPhone(c, cleanNational(c, national))); };
  const type = (raw: string) => {
    const pasted = countryFromPaste(raw);
    const c = pasted ?? country;
    if (pasted && pasted.iso !== country.iso) setCountry(pasted);
    const digits = pasted ? String(raw).replace(/^\s*(\+|00)/, '').replace(/\D/g, '').slice(c.dial.length) : raw;
    onChange(joinPhone(c, cleanNational(c, digits)));
  };

  const left = national ? country.max - national.length : 0;
  return (
    <div className={className}>
      <div className="flex rounded-xl transition focus-within:ring-4 focus-within:ring-leaf-500/25">
        <span className="relative shrink-0">
          <select aria-label="Country code" value={country.iso} onChange={e => pickCountry(countryOf(e.target.value))}
            className="h-10 w-[96px] cursor-pointer appearance-none rounded-l-xl border border-r-0 border-line bg-soft pl-3 pr-7 text-[13.5px] font-semibold text-ink outline-none transition-colors duration-200 hover:bg-line-soft focus:border-leaf-500">
            {COUNTRIES.map(c => <option key={c.iso} value={c.iso}>{c.iso} +{c.dial} · {c.name}</option>)}
          </select>
          {/* the closed box shows just "IN +91" */}
          <span aria-hidden className="pointer-events-none absolute inset-y-px left-px right-0 flex items-center gap-1 rounded-l-xl bg-soft pl-3 pr-2 text-[13.5px] font-semibold">
            <span className="text-ink-3">{country.iso}</span> +{country.dial}
            <ChevronDown className="ml-auto size-3.5 text-ink-3" />
          </span>
        </span>
        <input id={id} className="input tnum rounded-l-none focus:ring-0" type="tel" inputMode="numeric" autoComplete="off"
          placeholder={country.min === country.max ? `${country.max}-digit number` : `${country.min}–${country.max} digits`}
          value={national} onChange={e => type(e.target.value)} />
      </div>
      {national && left > 0 && (
        <span className={cn('mt-1 block text-[12px]', national.length >= country.min ? 'text-ink-3' : 'text-soil-600')}>
          {national.length}/{country.max} digits
        </span>
      )}
    </div>
  );
}
