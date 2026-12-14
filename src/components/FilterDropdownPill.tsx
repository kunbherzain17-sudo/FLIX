import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check } from 'lucide-react';

export interface DropdownOption {
  value: string;
  label: string;
}

interface FilterDropdownPillProps {
  label: string;
  value: string;
  options: ReadonlyArray<DropdownOption>;
  onChange: (value: string) => void;
}

export const FilterDropdownPill: React.FC<FilterDropdownPillProps> = ({
  label,
  value,
  options,
  onChange
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find((opt) => opt.value === value) || options[0];

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
        className={`inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
          isOpen
            ? 'border-white/45 bg-[#1c1c22] text-white'
            : 'border-white/12 bg-[#151518] text-white/90 hover:border-white/30 hover:bg-[#1c1c22]'
        }`}
      >
        <span>{selectedOption?.label || ''}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-white/70 transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          role="listbox"
          aria-label={`${label} options`}
          className="absolute left-0 top-full z-40 mt-2 max-h-72 min-w-[170px] overflow-y-auto rounded-2xl border border-white/12 bg-[#121216]/96 p-1.5 shadow-[0_18px_46px_rgba(0,0,0,0.92)] backdrop-blur-2xl animate-fade-in"
        >
          {options.map((option) => {
            const isSelected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(option.value);
                  setIsOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-white text-[#0b0b0d] font-bold'
                    : 'text-white/85 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                <span className="truncate">{option.label}</span>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#0b0b0d]" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
