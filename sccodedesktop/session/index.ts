/** The session: kernel, model, hands and home put together into an agent at work. */

export { FLOOR } from './floor.ts';
export { computerName, gitOf, INSTRUCTIONS_CHARACTERS, instructionsFor, layersFor, hereText, projectNotesFile, sectionsOf, systemText, type Instructions, type Layers, type Surroundings } from './prompt.ts';
export { findSkills, usable, type FoundSkill, type SkillPlace } from './skills.ts';
export { connectionOf, startSession, type Start } from './start.ts';
export { openHost, type Host, type HostSetup } from './host.ts';
export { THINKING, type Attachment, type ComputerView, type MemoryView, type Notice, type Request, type Response, type SessionSummary, type SettingsView, type Thinking, type UsageView } from './protocol.ts';
export { planUndo, recordedChanges, type Step } from './undo.ts';
export { openSnapshots, SKIPPED, type Snapshots, type Taken } from './snapshot.ts';
export { importConversation, type Brought } from './importing.ts';
export { listOldSessions, oldGrown, oldHome, type OldGrown, type OldSession } from './from-scream-code.ts';
export { whileAway, type Away, type AwayTurn, type Refusal } from './report.ts';
export { describeEvery, scheduleHands, type ScheduleSetup } from './schedule.ts';
export { beginTrial, judgeTrial, SEED_CHARACTERS, seedHand, takeBackTrial, takenBackByLuck, TRIAL_TURNS, trialNow, trialOf, WORSE_BY, type Trial, type Verdict } from './trial.ts';
export { rememberHand, type MemorySetup } from './memory.ts';
export { NOTE_KINDS } from '@sccode/home/format';
export { NOTE_CHARACTERS } from './notes.ts';
export { recallHand, type RecallSetup } from './recall.ts';
export { transcript, type CallView, type Item, type Transcript, type TurnView } from './transcript.ts';
export { duration, reveal, step, stretch, turnLine, type Language } from './words.ts';
export { APP_SEED, DEFAULT_WINDOW, HANDOFF, openSession, ROOM, type Session, type SessionEvent, type SessionSetup } from './session.ts';
export { connect } from '@sccode/model';
export { personsEnvironment } from '@sccode/hands/shell';
export { useThisNetwork } from './network.ts';
export { followSystem, type Network } from './systemproxy.ts';
export { keepDebuggerShut } from './place.ts';
// Who holds a lock in the home (the service's lock as well as a session's), for the surfaces, which see only this layer.
export { guardIn, holderGone, letGo, nameThisProcess, startedAt, takeLock, thisProcess } from '@sccode/home/store';
export { readModels, readSettings, type HomeSettings } from '@sccode/home/store';
