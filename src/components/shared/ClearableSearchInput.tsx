import { useRef } from 'react';

/**
 * A search field for Arabic titles and names, with an × that appears once
 * something is typed and empties it. The × is at the field's left edge in
 * every interface language: the text is Arabic and starts at the right.
 */
export function ClearableSearchInput({
  value,
  onChange,
  placeholder,
  clearLabel,
  inputClassName = 'h-8 text-lg rounded',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  clearLabel: string;
  /** The field's height, text size and corners, where it stands among larger controls. */
  inputClassName?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="relative flex-1 flex">
      <input
        ref={inputRef}
        type="text"
        dir="rtl"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`flex-1 min-w-0 pr-3 pl-8 border border-app-border-medium
                 focus:outline-none focus:border-app-accent text-right font-arabic ${inputClassName}`}
      />
      {value !== '' && (
        <button
          type="button"
          onClick={() => {
            onChange('');
            inputRef.current?.focus();
          }}
          aria-label={clearLabel}
          title={clearLabel}
          className="absolute left-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded flex items-center justify-center
                     text-app-text-secondary hover:bg-red-50 hover:text-red-600 transition-colors"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      )}
    </div>
  );
}
