import React from 'react';
import { Crown, Bot, Smartphone, EyeOff } from 'lucide-react';

interface PatchManagerBarProps {
  viewMode: 'miniapp' | 'bot_panel' | 'split';
  onChangeViewMode: (mode: 'miniapp' | 'bot_panel' | 'split') => void;
  onHidePanel?: () => void;
}

/** Slim owner bar: switch between the Mini App and the bot panel. */
export const PatchManagerBar: React.FC<PatchManagerBarProps> = ({ viewMode, onChangeViewMode, onHidePanel }) => {
  const tab = (mode: 'miniapp' | 'bot_panel', label: string, Icon: typeof Bot) => (
    <button
      onClick={() => onChangeViewMode(mode)}
      className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
        viewMode === mode ? 'bg-amber-500/20 text-amber-200' : 'text-zinc-400 hover:text-zinc-200'
      }`}
    >
      <Icon className="h-3.5 w-3.5" /> {label}
    </button>
  );

  return (
    <div className="sticky top-0 z-40 flex items-center gap-2 border-b border-amber-500/30 bg-zinc-950/95 px-3 py-2 backdrop-blur">
      <Crown className="h-4 w-4 shrink-0 text-amber-400" />
      <div className="flex flex-1 gap-1">
        {tab('miniapp', 'Приложение', Smartphone)}
        {tab('bot_panel', 'Боты', Bot)}
      </div>
      {onHidePanel && (
        <button onClick={onHidePanel} className="p-1.5 text-zinc-500 hover:text-zinc-200" aria-label="Скрыть панель">
          <EyeOff className="h-4 w-4" />
        </button>
      )}
    </div>
  );
};

export default PatchManagerBar;
