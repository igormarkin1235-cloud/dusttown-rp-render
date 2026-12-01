import React, { useState } from 'react';
import {
  RPEvent,
  UserProfile,
  AdminInfo,
  Award,
  CaseBox,
  CaseItemDefinition,
  CompletionOutcome,
  Achievement,
  Faction
} from '../types';
import { AdminEventsManager } from './AdminEventsManager';
import { AdminAdminsManager } from './AdminAdminsManager';
import { AdminUsersManager } from './AdminUsersManager';
import { AdminAwardsManager } from './AdminAwardsManager';
import { AdminCasesManager } from './AdminCasesManager';
import { AdminAchievementsManager } from './AdminAchievementsManager';
import { AdminFactionsManager } from './AdminFactionsManager';
import { BotControlPanel } from './BotControlPanel';
import { Shield, Calendar, Users, Award as AwardIcon, Package, Lock, Trophy, Flag, ShieldAlert } from 'lucide-react';

interface AdminPanelProps {
  currentUser: UserProfile;
  admins: AdminInfo[];
  events: RPEvent[];
  profiles: UserProfile[];
  awards: Award[];
  cases: CaseBox[];
  caseItems: CaseItemDefinition[];
  achievements?: Achievement[];
  factions?: Faction[];
  onCreateEvent: (event: RPEvent) => void;
  onTogglePauseEvent: (eventId: string) => void;
  onCompleteEvent: (outcome: CompletionOutcome) => void;
  onDeleteEvent: (eventId: string) => void;
  onAddAdmin: (admin: AdminInfo) => void;
  onRemoveAdmin: (username: string) => void;
  onUpdateAdminTags: (username: string, tags: string[]) => void;
  onGrantMoney: (userId: string, amount: number) => void;
  onSetInfiniteMoney: (userId: string, isInfinite: boolean) => void;
  onIssueAward: (award: Award) => void;
  onRevokeAward: (awardId: string) => void;
  onCreateCase: (newCase: CaseBox) => void;
  onDeleteCase: (caseId: string) => void;
  onCreateItem: (newItem: CaseItemDefinition) => void;
  onSelectProfile: (profile: UserProfile) => void;
  onIssueLotteryTicket: (userId: string, ticketItem: any) => void;
  onCreateAchievement?: (achievement: Achievement) => void;
  onDeleteAchievement?: (achievementId: string) => void;
  onCreateFaction?: (faction: Faction) => void;
  onUpdateFaction?: (faction: Faction) => void;
  onDeleteFaction?: (factionId: string) => void;
  onUpdateMemberRole?: (factionId: string, targetUserId: string, newRoleTitle: string, newRoleColor?: string) => void;
  onKickMember?: (factionId: string, targetUserId: string) => void;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  currentUser,
  admins,
  events,
  profiles,
  awards,
  cases,
  caseItems,
  achievements = [],
  factions = [],
  onCreateEvent,
  onTogglePauseEvent,
  onCompleteEvent,
  onDeleteEvent,
  onAddAdmin,
  onRemoveAdmin,
  onUpdateAdminTags,
  onGrantMoney,
  onSetInfiniteMoney,
  onIssueAward,
  onRevokeAward,
  onCreateCase,
  onDeleteCase,
  onCreateItem,
  onSelectProfile,
  onIssueLotteryTicket,
  onCreateAchievement,
  onDeleteAchievement,
  onCreateFaction,
  onUpdateFaction,
  onDeleteFaction,
  onUpdateMemberRole,
  onKickMember
}) => {
  const [activeTab, setActiveTab] = useState<'events' | 'blackjack' | 'factions' | 'admins' | 'users' | 'awards' | 'cases' | 'achievements'>('events');

  const isAdmin =
    admins.some(a => a.username.toLowerCase() === currentUser.username.toLowerCase()) ||
    currentUser.username.toLowerCase() === '@mrwhitepio';

  if (!isAdmin) {
    return (
      <div className="p-8 rounded-3xl bg-zinc-950 border border-red-500/40 text-center space-y-3">
        <Lock className="w-12 h-12 text-red-500 mx-auto" />
        <h3 className="text-lg font-bold font-heading text-red-400 uppercase">
          Доступ ограничен
        </h3>
        <p className="text-xs text-zinc-400 max-w-md mx-auto">
          Управление доступно только владельцу проекта (@MrWhitePio) и назначенным администраторам. Переключитесь на профиль администратора в верхнем меню.
        </p>
      </div>
    );
  }

  const isOwnerUser = currentUser.username.toLowerCase() === '@mrwhitepio';
  const tabs: Array<{ id: typeof activeTab; label: string; icon: typeof Shield; ownerOnly?: boolean }> = [
    { id: 'events', label: 'Ивенты и РП', icon: Calendar },
    { id: 'blackjack', label: 'Боты', icon: ShieldAlert },
    { id: 'users', label: 'Балансы', icon: Users },
    { id: 'awards', label: 'Награды', icon: AwardIcon },
    { id: 'cases', label: 'Кейсы', icon: Package },
    { id: 'achievements', label: `Достижения (${achievements.length})`, icon: Trophy },
    { id: 'factions', label: `Фракции (${factions.length})`, icon: Flag },
    { id: 'admins', label: 'Админы', icon: Shield, ownerOnly: true }
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Shield className="h-5 w-5 shrink-0 text-amber-400" />
        <h2 className="text-base font-bold font-heading uppercase tracking-wide text-amber-400">Админка</h2>
        <span className="ml-auto truncate text-[11px] text-zinc-500">{currentUser.username}{isOwnerUser ? ' · создатель' : ''}</span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tabs.filter(t => !t.ownerOnly || isOwnerUser).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setActiveTab(id)}
            className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-bold transition ${
              activeTab === id ? 'bg-amber-500 text-black' : 'border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      {/* Tab Panels */}
      {activeTab === 'events' && (
        <AdminEventsManager
          currentUser={currentUser}
          events={events}
          profiles={profiles}
          onCreateEvent={onCreateEvent}
          onTogglePauseEvent={onTogglePauseEvent}
          onCompleteEvent={onCompleteEvent}
          onDeleteEvent={onDeleteEvent}
        />
      )}

      {activeTab === 'blackjack' && (
        <BotControlPanel onOpenMiniApp={() => setActiveTab('events')} />
      )}

      {activeTab === 'factions' && (
        <AdminFactionsManager
          factions={factions}
          profiles={profiles}
          currentUserId={currentUser.id}
          currentUsername={currentUser.username}
          onCreateFaction={onCreateFaction || (() => {})}
          onUpdateFaction={onUpdateFaction || (() => {})}
          onDeleteFaction={onDeleteFaction || (() => {})}
          onUpdateMemberRole={onUpdateMemberRole || (() => {})}
          onKickMember={onKickMember || (() => {})}
        />
      )}

      {activeTab === 'admins' && (
        <AdminAdminsManager
          admins={admins}
          onAddAdmin={onAddAdmin}
          onRemoveAdmin={onRemoveAdmin}
          onUpdateAdminTags={onUpdateAdminTags}
        />
      )}

      {activeTab === 'users' && (
        <AdminUsersManager
          profiles={profiles}
          onGrantMoney={onGrantMoney}
          onSetInfiniteMoney={onSetInfiniteMoney}
          onSelectProfile={onSelectProfile}
          onIssueLotteryTicket={onIssueLotteryTicket}
        />
      )}

      {activeTab === 'awards' && (
        <AdminAwardsManager
          awards={awards}
          profiles={profiles}
          currentAdminUsername={currentUser.username}
          onIssueAward={onIssueAward}
          onRevokeAward={onRevokeAward}
        />
      )}

      {activeTab === 'cases' && (
        <AdminCasesManager
          cases={cases}
          caseItems={caseItems}
          onCreateCase={onCreateCase}
          onDeleteCase={onDeleteCase}
          onCreateItem={onCreateItem}
        />
      )}

      {activeTab === 'achievements' && (
        <AdminAchievementsManager
          achievements={achievements}
          profiles={profiles}
          currentAdminUsername={currentUser.username}
          onCreateAchievement={ach => onCreateAchievement && onCreateAchievement(ach)}
          onDeleteAchievement={id => onDeleteAchievement && onDeleteAchievement(id)}
        />
      )}
    </div>
  );
};
