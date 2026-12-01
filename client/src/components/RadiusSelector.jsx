const PRESETS = [
  { label: '100 m', value: 100 },
  { label: '500 m', value: 500 },
  { label: '1 km', value: 1000 },
  { label: '2 km', value: 2000 },
];

export default function RadiusSelector({ value, onChange, disabled = false, allowCustom = true }) {
  const isPreset = PRESETS.some((p) => p.value === value);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((preset) => {
          const active = value === preset.value;
          return (
            <button
              key={preset.value}
              type="button"
              disabled={disabled}
              onClick={() => onChange(preset.value)}
              className={`toon-pill px-4 py-2 font-display font-bold text-sm disabled:cursor-not-allowed disabled:opacity-50 ${
                active ? 'bg-trace text-paper' : 'bg-white text-dim'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {allowCustom && (
        <div className="flex items-center gap-2">
          <input
            type="number"
            inputMode="numeric"
            min={50}
            max={20000}
            step={50}
            disabled={disabled}
            value={isPreset ? '' : value}
            placeholder="Custom distance"
            onChange={(e) => {
              const num = Number(e.target.value);
              if (Number.isFinite(num) && num > 0) onChange(num);
            }}
            className="toon-card shadow-none w-full px-3 py-2 text-sm font-mono font-bold text-paper placeholder:font-sans placeholder:font-semibold placeholder:text-dim disabled:opacity-50"
          />
          <span className="text-xs font-bold text-dim whitespace-nowrap">meters</span>
        </div>
      )}
    </div>
  );
}
