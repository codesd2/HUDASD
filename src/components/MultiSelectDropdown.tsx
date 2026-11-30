import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

export interface MultiSelectOption {
  value: string;
  label: string;
  colorHex?: string;
}

interface MultiSelectDropdownProps {
  label?: string;
  options: MultiSelectOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  allowAdd?: boolean;
  onAddOption?: (newValue: string) => void | Promise<void>;
  addPlaceholder?: string;
  minSelected?: number;
}

export function MultiSelectDropdown({
  label,
  options,
  selected,
  onChange,
  placeholder = 'Select options...',
  allowAdd = false,
  onAddOption,
  addPlaceholder = 'Add new option...',
  minSelected = 0,
}: MultiSelectDropdownProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [newOptionInput, setNewOptionInput] = useState('');
  const [adding, setAdding] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [open]);

  // Merge configured options with any already-selected values that might not be in the global list yet
  const mergedOptions = useMemo(() => {
    const map = new Map<string, MultiSelectOption>();
    for (const opt of options) {
      map.set(opt.value, opt);
    }
    for (const val of selected) {
      if (val && !map.has(val)) {
        map.set(val, { value: val, label: val });
      }
    }
    return Array.from(map.values());
  }, [options, selected]);

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return mergedOptions;
    return mergedOptions.filter(
      (opt) => opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q)
    );
  }, [mergedOptions, search]);

  const toggleValue = (val: string) => {
    const exists = selected.includes(val);
    if (exists) {
      if (selected.length <= minSelected) return;
      onChange(selected.filter((item) => item !== val));
    } else {
      onChange([...selected, val]);
    }
  };

  const handleAddNew = async () => {
    const clean = newOptionInput.trim();
    if (!clean || adding) return;
    setAdding(true);
    try {
      if (onAddOption) {
        await onAddOption(clean);
      }
      if (!selected.includes(clean)) {
        onChange([...selected, clean]);
      }
      setNewOptionInput('');
    } finally {
      setAdding(false);
    }
  };

  const optionLabelMap = useMemo(() => {
    const m = new Map<string, MultiSelectOption>();
    for (const o of mergedOptions) m.set(o.value, o);
    return m;
  }, [mergedOptions]);

  return (
    <div ref={containerRef} className="relative w-full">
      {label && (
        <label className="block text-[11px] font-medium text-[#466369] mb-1 truncate">
          {label}
        </label>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border bg-white text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
          open ? 'border-[#006D77] ring-1 ring-[#006D77]' : 'border-[#D2E4E8] hover:border-[#83C5BE]'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1 min-w-0 flex-1">
          {selected.length === 0 ? (
            <span className="text-[#6B858B] truncate">{placeholder}</span>
          ) : (
            <>
              {selected.slice(0, 2).map((val) => {
                const meta = optionLabelMap.get(val);
                return (
                  <span
                    key={val}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#EDF6F9] border border-[#D2E4E8] text-[11px] font-medium text-[#0F292E] max-w-[115px]"
                  >
                    {meta?.colorHex && (
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-[#C6DCE1] shrink-0"
                        style={{ backgroundColor: meta.colorHex }}
                      />
                    )}
                    <span className="truncate">{meta?.label || val}</span>
                    {selected.length > minSelected && (
                      <span
                        role="button"
                        tabIndex={0}
                        aria-label={`Remove ${meta?.label || val}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleValue(val);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            toggleValue(val);
                          }
                        }}
                        className="text-[#466369] hover:text-red-700 shrink-0"
                      >
                        <X className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </span>
                );
              })}
              {selected.length > 2 && (
                <span className="text-[11px] font-mono font-semibold text-[#006D77] px-1">
                  +{selected.length - 2}
                </span>
              )}
            </>
          )}
        </div>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#466369] shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-1 z-40 min-w-[230px] bg-white rounded-xl border border-[#D2E4E8] shadow-lg p-2 space-y-2">
          {mergedOptions.length > 6 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6B858B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter options..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-[#D2E4E8] text-xs focus:outline-none focus:border-[#006D77]"
              />
            </div>
          )}

          <div className="max-h-48 overflow-y-auto space-y-0.5 pr-0.5">
            {filteredOptions.length === 0 ? (
              <p className="text-[11px] text-[#6B858B] px-2 py-2 text-center">No matching options</p>
            ) : (
              filteredOptions.map((opt) => {
                const isSelected = selected.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => toggleValue(opt.value)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#EDF6F9] text-[#0F292E] font-semibold' : 'text-[#39575D] hover:bg-[#F7FAFB]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          isSelected ? 'bg-[#006D77] border-[#006D77] text-white' : 'bg-white border-[#C6DCE1]'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3" />}
                      </span>
                      {opt.colorHex && (
                        <span
                          className="w-3 h-3 rounded-full border border-[#C6DCE1] shrink-0"
                          style={{ backgroundColor: opt.colorHex }}
                        />
                      )}
                      <span className="truncate">{opt.label}</span>
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {allowAdd && (
            <div className="pt-1.5 border-t border-[#EDF6F9] flex items-center gap-1.5">
              <input
                type="text"
                value={newOptionInput}
                onChange={(e) => setNewOptionInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    handleAddNew();
                  }
                }}
                placeholder={addPlaceholder}
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[#D2E4E8] text-xs focus:outline-none focus:border-[#006D77]"
              />
              <button
                type="button"
                disabled={!newOptionInput.trim() || adding}
                onClick={handleAddNew}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#006D77] text-white text-[11px] font-semibold hover:bg-[#00575F] disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Plus className="w-3 h-3" />
                <span>Add</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
