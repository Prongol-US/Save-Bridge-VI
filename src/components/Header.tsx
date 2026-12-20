import { Download } from 'lucide-react';
import type { WorkspaceTab } from '../types/save';

interface HeaderProps {
  activeTab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  canExport: boolean;
  onExportZip: () => void;
}

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'mapping', label: 'Mapping' },
  { id: 'tree', label: 'Output Tree' },
  { id: 'inspector', label: 'Inspector' },
  { id: 'guide', label: 'Guide' },
];

export function Header({
  activeTab,
  onTabChange,
  canExport,
  onExportZip,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#232a36] bg-[#0b0d11]/95 backdrop-blur-sm">
      <div className="flex h-16 w-full max-w-none items-center justify-between gap-8 px-6 lg:px-10">
        {/* Left: Wordmark and navigation tabs */}
        <div className="flex items-center gap-8 lg:gap-10 min-w-0">
          <button
            type="button"
            onClick={() => onTabChange('mapping')}
            className="font-display text-lg font-bold tracking-tight text-[#f0f4f8] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded"
          >
            SaveBridge
          </button>

          <nav
            aria-label="Workspace views"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  className={`relative py-1.5 whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded ${
                    isActive
                      ? 'text-[#f0f4f8]'
                      : 'text-[#8b96a7] hover:text-[#d7dee8]'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-[17px] h-[2px] bg-emerald-400"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Right: Single primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onExportZip}
            disabled={!canExport}
            className="inline-flex items-center gap-2 rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-[#041f15] transition-colors duration-150 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-[#1c232f] disabled:text-[#667184] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export .ZIP
          </button>
        </div>
      </div>

      {/* Mobile navigation strip (keeps mobile sticky total compact) */}
      <nav
        aria-label="Mobile workspace views"
        className="flex md:hidden items-center gap-4 overflow-x-auto border-t border-[#1b222d] px-4 py-2 text-xs font-medium"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              className={`whitespace-nowrap shrink-0 px-1 py-0.5 transition-colors ${
                isActive ? 'text-emerald-300' : 'text-[#8b96a7]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
