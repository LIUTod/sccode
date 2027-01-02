/** The hands: this computer, and the lock at the edge of the world. */

export { Allowed } from './allowed.ts';
export { fileHands, LINE_CHARACTERS, PICTURE_BYTES, READ_BYTES, READ_LINES, READ_TEXT, ownDisk, type Disk, type FilesSetup } from './files.ts';
export { hashOf, keep, Keeping, type Kept } from './keep.ts';
export { addressIn, keyFile, knownHosts, nameFor, shownAs, sshConfig, type Address, type KnownHost, type Reached, type Typed } from './servers/config.ts';
export { openAskpass, startsScripts, type Askpass, type Prompt } from './servers/askpass.ts';
export { wayTo, type Program, type Way } from './servers/way.ts';
export { dial, FOR_OURS, type Dial, type DialEvent, type DialWhy, type HostKey } from './servers/dial.ts';
export { farMachine, type FarMachine } from './far/machine.ts';
export { farWhy } from './far/why.ts';
export { fetchThere } from './far/fetching.ts';
export { openPort, type OpenedPort } from './far/opened.ts';
export { openPassage, type Passage, thereAs } from './far/passage.ts';
export type { NotThrough, Place, Ports } from './far/ports.ts';
export { carryingHands } from './far/carrying.ts';
export { farDisk, farLookup } from './far/disk.ts';
export { given, quoted } from './far/run.ts';
export { FarError, type FarStat, type Sftp } from './far/sftp.ts';
export { busyBetween, mostOf, type Listening, type Look as ServerLook, type Service as ServiceNow, type Wanted } from './servers/look.ts';
export { openLibrary, ownChannel, type Library, type LibraryHandler } from './library.ts';
export { CALL_MS, callable, connectServer, START_MS, WAIT_MS, withoutKeys, type Auth, type McpSetup, type Offer, type Server, type ServerSettings, type ServerState, type ServiceResult, type TroubleKind, type Why } from './mcp.ts';
export { commandPath } from './mcp-wire.ts';
export { signIn, SignInTrouble, signOut, withGrant, type Grant, type SignInKind, type SignInSetup } from './oauth.ts';
export { PAGE_BYTES, PAGE_CHARACTERS, readableText, webFetchHand, type WebSetup } from './web.ts';
export { webSearchHand, type HostedSearch, type SearchHand, type SearchSetup } from './search.ts';
export { bwrapArguments, findConfinement, seatbeltProfile, type Confinement } from './lock/confine.ts';
export { describeDanger, lockOf, OUTWARD, type Action, type Answered, type Ask, type Asking, type Decision, type Lock, type LockSetup, type Mode, type OnServer, type Proposed } from './lock/lock.ts';
export { toGate } from './gate.ts';
export { describeRule, offersFor, ruling } from './lock/rules.ts';
export { HERE, type Danger, type DangerKind, type Lookup, type Lost, type LostIn } from './lock/danger.ts';
export { holdsKeys, keysUnder } from './lock/secrets.ts';
export { looksOnly } from './lock/looks.ts';
export { othersIn } from './lock/there.ts';
export { commandsIn, dialectOf, type Command } from './lock/reading.ts';
export { printedText, rewritten, textIn } from './encoding.ts';
export { fenced, unfenced } from './fence.ts';
export { CACHES, entries, fromHome, inside, openedTo, placesFor, readable, readOnly, real, temporary, unlocked, writeVerdict, type Kind, type Places, type Where } from './lock/places.ts';
export { identities, oneAtATime, readRegular, writeReplacing, type Identity, type Opened, type Writing } from './disk.ts';
export { firstOf, KEEP_HEAD, KEEP_TAIL, lastOf, Output, said } from './output.ts';
export { commandLineOf, endedByModel, endOf, jobHands, Jobs, waitedFor, type JobView } from './jobs.ts';
export {
  addressOf,
  browserHands,
  browserOn,
  Browsing,
  findBrowser,
  versionOf,
  VIEW as PAGE_VIEW,
  type ActView,
  type BrowserHands,
  type BrowserSetup,
  type BrowserView,
  type SiteView,
  type BrowsingEvent,
  type Look,
  type Choices,
  type FileView,
  type Found,
  type HandedOver,
  type PageView,
  type Pointed,
  type StepView,
} from './browser.ts';
export { personsThere } from './far/terminal.ts';
export { terminalHands, type TerminalHandsSetup } from './terminal/hands.ts';
export { personsShell, personsStart, shellName, shellsHere, terminalEnvironment, type ShellChoice } from './terminal/shells.ts';
export { MOST_PERSON, Terminals, type Colors, type Terminal, type TerminalEvent, type TerminalView, type Told, type Using } from './terminal/terminals.ts';
export { endAsked, endTogether } from './ending.ts';
export { findPython, onPath } from './findpython.ts';
export { pythonHand, type PythonHand, type PythonSetup } from './python.ts';
export { commandLine, defaultShell, FRONT_MS, killGroup, personsCommand, personsEnvironment, programMissed, shellHand, type Environment, type Front, type LetGo, type Mover, type ShellHand, type ShellSetup } from './shell.ts';
export { badArguments, fitted, lineOf, listed, usageOf } from './usage.ts';
