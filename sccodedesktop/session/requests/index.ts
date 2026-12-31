/** The areas of the host, each in its own file: their requests, answers and notices, together. */

import type { HostArea, HostParts } from './kit.ts';

import { memory, type Answers as MemoryAnswers, type Notices as MemoryNotices, type Requests as MemoryRequests } from './memory.ts';
import { growth, type Answers as GrowthAnswers, type Notices as GrowthNotices, type Requests as GrowthRequests } from './growth.ts';
import { learning, type Answers as LearningAnswers, type Notices as LearningNotices, type Requests as LearningRequests } from './learning.ts';
import { extend, type Answers as ExtendAnswers, type Notices as ExtendNotices, type Requests as ExtendRequests } from './extend.ts';
import { terminal, type Answers as TerminalAnswers, type Notices as TerminalNotices, type Requests as TerminalRequests } from './terminal.ts';
import { browser, type Answers as BrowserAnswers, type Notices as BrowserNotices, type Requests as BrowserRequests } from './browser.ts';
import { settings, type Answers as SettingsAnswers, type Notices as SettingsNotices, type Requests as SettingsRequests } from './settings.ts';
import { changes, type Answers as ChangesAnswers, type Notices as ChangesNotices, type Requests as ChangesRequests } from './changes.ts';
import { copies, type Answers as CopiesAnswers, type Notices as CopiesNotices, type Requests as CopiesRequests } from './copies.ts';
import { folders, type Answers as FoldersAnswers, type Notices as FoldersNotices, type Requests as FoldersRequests } from './folders.ts';
import { servers, type Answers as ServersAnswers, type Notices as ServersNotices, type Requests as ServersRequests } from './servers.ts';
import { far, type Answers as FarAnswers, type Requests as FarRequests } from './far.ts';
import { sessions, type Answers as SessionsAnswers, type Notices as SessionsNotices, type Requests as SessionsRequests } from './sessions.ts';
import { side, type Answers as SideAnswers, type Notices as SideNotices, type Requests as SideRequests } from './side.ts';
import { work, type Answers as WorkAnswers, type Notices as WorkNotices, type Requests as WorkRequests } from './work.ts';
import { balance, type Answers as BalanceAnswers, type Notices as BalanceNotices, type Requests as BalanceRequests } from './balance.ts';
import { importing, type Answers as ImportAnswers, type Notices as ImportNotices, type Requests as ImportRequests } from './import.ts';
import { platform, type Answers as PlatformAnswers, type Notices as PlatformNotices, type Requests as PlatformRequests } from './platform.ts';
import { plan, type Answers as PlanAnswers, type Notices as PlanNotices, type Requests as PlanRequests } from './plan.ts';
import { moving, type Answers as MovingAnswers, type Notices as MovingNotices, type Requests as MovingRequests } from './moving.ts';

export type AreaRequest = MemoryRequests | GrowthRequests | LearningRequests | ExtendRequests | TerminalRequests | BrowserRequests | SettingsRequests | ChangesRequests | CopiesRequests | FoldersRequests | ServersRequests | FarRequests | SessionsRequests | SideRequests | WorkRequests | PlatformRequests | MovingRequests | ImportRequests | BalanceRequests | PlanRequests;
export type AreaAnswer = MemoryAnswers | GrowthAnswers | LearningAnswers | ExtendAnswers | TerminalAnswers | BrowserAnswers | SettingsAnswers | ChangesAnswers | CopiesAnswers | FoldersAnswers | ServersAnswers | FarAnswers | SessionsAnswers | SideAnswers | WorkAnswers | PlatformAnswers | MovingAnswers | ImportAnswers | BalanceAnswers | PlanAnswers;
export type AreaNotice = MemoryNotices | GrowthNotices | LearningNotices | ExtendNotices | TerminalNotices | BrowserNotices | SettingsNotices | ChangesNotices | CopiesNotices | FoldersNotices | ServersNotices | SessionsNotices | SideNotices | WorkNotices | PlatformNotices | MovingNotices | ImportNotices | BalanceNotices | PlanNotices;

export const openAreas = (parts: HostParts): HostArea<{ readonly kind: string }, object>[] => [memory, growth, learning, extend, terminal, browser, settings, changes, copies, folders, servers, far, sessions, side, work, platform, moving, importing, balance, plan].map((open) => open(parts) as unknown as HostArea<{ readonly kind: string }, object>);
