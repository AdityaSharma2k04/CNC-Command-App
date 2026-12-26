import { useState } from 'react';
import { ChevronDown, ChevronUp, Server } from 'lucide-react';
import {
  getSavedServerUrl,
  resolveApiBaseUrl,
  saveServerUrl,
} from '../../lib/storage';
import { useToast } from '../../components/ToastProvider';

export function ServerUrlDrawer() {
  const { notify } = useToast();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(
    () => getSavedServerUrl() ?? resolveApiBaseUrl(),
  );

  const handleSave = async () => {
    await saveServerUrl(value);
    notify(`Server URL saved: ${resolveApiBaseUrl()}`, 'success');
  };

  const handleReset = async () => {
    await saveServerUrl(null);
    const resolved = resolveApiBaseUrl();
    setValue(resolved);
    notify(`Server URL reset to default: ${resolved}`, 'info');
  };

  return (
    <div className="mt-4 border border-[#333333] bg-[#151515]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[40px] w-full items-center justify-between px-3 text-[11px] uppercase tracking-[0.16em] text-[#A1A1A1] hover:text-white"
      >
        <span className="flex items-center gap-2">
          <Server className="h-3.5 w-3.5 text-[#FF6600]" />
          Factory Server URL
        </span>
        {open ? (
          <ChevronUp className="h-4 w-4" />
        ) : (
          <ChevronDown className="h-4 w-4" />
        )}
      </button>

      {open && (
        <div className="space-y-3 border-t border-[#333333] p-3">
          <input
            type="url"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="http://localhost:4000"
            className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleSave}
              className="min-h-[36px] flex-1 bg-[#FF6600] text-[10px] font-bold uppercase tracking-[0.16em] text-white hover:bg-[#FF6600]/90"
            >
              Save URL
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="min-h-[36px] border border-[#333333] bg-[#292929] px-3 text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1] hover:text-white"
            >
              Reset
            </button>
          </div>
          <p className="text-[10px] text-[#A1A1A1]">
            Active endpoint: <span className="text-white">{resolveApiBaseUrl()}</span>
          </p>
        </div>
      )}
    </div>
  );
}
