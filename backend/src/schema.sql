PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 8000;
PRAGMA synchronous = NORMAL;
PRAGMA temp_store = MEMORY;
PRAGMA cache_size = -64000;
PRAGMA wal_autocheckpoint = 1000;
PRAGMA trusted_schema = OFF;

CREATE TABLE IF NOT EXISTS User (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE,
  email TEXT UNIQUE,
  passwordHash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  kycLevel INTEGER NOT NULL DEFAULT 0,
  language TEXT NOT NULL DEFAULT 'en',
  referralCode TEXT UNIQUE,
  riskScore INTEGER NOT NULL DEFAULT 0,
  lastLoginAt TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS StaffUser (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  passwordHash TEXT NOT NULL,
  role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  totpSecret TEXT,
  totpEnabled INTEGER NOT NULL DEFAULT 0,
  ipAllowlist TEXT,
  lastLoginAt TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS OtpCode (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  codeHash TEXT NOT NULL,
  purpose TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_otp_phone ON OtpCode(phone, purpose);

CREATE TABLE IF NOT EXISTS KycDocument (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL REFERENCES User(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  storageKey TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewerId TEXT,
  reviewedAt TEXT,
  rejectReason TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS SelfExclusion (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL REFERENCES User(id) ON DELETE CASCADE,
  until TEXT NOT NULL,
  reason TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS Wallet (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL UNIQUE REFERENCES User(id) ON DELETE CASCADE,
  currency TEXT NOT NULL DEFAULT 'ETB',
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  lockedBalance INTEGER NOT NULL DEFAULT 0 CHECK (lockedBalance >= 0 AND lockedBalance <= balance),
  version INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS LedgerAccount (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS LedgerTransaction (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  referenceType TEXT,
  referenceId TEXT,
  idempotencyKey TEXT NOT NULL UNIQUE,
  metadata TEXT,
  createdBy TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS LedgerEntry (
  id TEXT PRIMARY KEY,
  transactionId TEXT NOT NULL REFERENCES LedgerTransaction(id) ON DELETE RESTRICT,
  accountId TEXT NOT NULL REFERENCES LedgerAccount(id) ON DELETE RESTRICT,
  direction TEXT NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  balanceAfter INTEGER NOT NULL,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ledger_entry_acc ON LedgerEntry(accountId, createdAt);
CREATE INDEX IF NOT EXISTS idx_ledger_entry_tx ON LedgerEntry(transactionId);

-- Append-only enforcement at database engine level (blueprint §5, §15.1)
CREATE TRIGGER IF NOT EXISTS trg_ledger_entry_no_update BEFORE UPDATE ON LedgerEntry
BEGIN SELECT RAISE(ABORT, 'LedgerEntry is append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_ledger_entry_no_delete BEFORE DELETE ON LedgerEntry
BEGIN SELECT RAISE(ABORT, 'LedgerEntry is append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_ledger_tx_no_update BEFORE UPDATE ON LedgerTransaction
BEGIN SELECT RAISE(ABORT, 'LedgerTransaction is append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_ledger_tx_no_delete BEFORE DELETE ON LedgerTransaction
BEGIN SELECT RAISE(ABORT, 'LedgerTransaction is append-only'); END;

CREATE TABLE IF NOT EXISTS IdempotencyKey (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  userId TEXT,
  endpoint TEXT NOT NULL,
  response TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  expiresAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS Agent (
  id TEXT PRIMARY KEY,
  staffUserId TEXT UNIQUE REFERENCES StaffUser(id),
  displayName TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  dailyLimit INTEGER NOT NULL DEFAULT 50000000,
  floatLimit INTEGER NOT NULL DEFAULT 100000000,
  currentUnsettledAmount INTEGER NOT NULL DEFAULT 0,
  rating INTEGER NOT NULL DEFAULT 50,
  lastActiveAt TEXT NOT NULL DEFAULT (datetime('now')),
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS AgentPaymentAccount (
  id TEXT PRIMARY KEY,
  agentId TEXT NOT NULL REFERENCES Agent(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  accountNumber TEXT NOT NULL,
  accountName TEXT NOT NULL,
  minAmount INTEGER NOT NULL DEFAULT 1000,
  maxAmount INTEGER NOT NULL DEFAULT 50000000,
  status TEXT NOT NULL DEFAULT 'active',
  dailyReceivedTotal INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS DepositRequest (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL REFERENCES User(id),
  agentId TEXT REFERENCES Agent(id),
  paymentAccountId TEXT REFERENCES AgentPaymentAccount(id),
  claimedAmount INTEGER NOT NULL CHECK (claimedAmount > 0),
  verifiedAmount INTEGER,
  bankReference TEXT,
  receiptStorageKey TEXT,
  status TEXT NOT NULL DEFAULT 'awaiting_payment',
  paymentRefCode TEXT UNIQUE,
  commissionBps INTEGER NOT NULL DEFAULT 500,
  commissionAmount INTEGER NOT NULL DEFAULT 0,
  expiresAt TEXT NOT NULL,
  verifiedAt TEXT,
  rejectedReason TEXT,
  slaDeadline TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS WithdrawalRequest (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL REFERENCES User(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  fee INTEGER NOT NULL DEFAULT 0,
  destinationProvider TEXT NOT NULL,
  destinationAccount TEXT NOT NULL,
  destinationName TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_admin',
  approvedBy TEXT,
  assignedAgentId TEXT REFERENCES Agent(id),
  payoutReference TEXT,
  payoutProofKey TEXT,
  commissionBps INTEGER NOT NULL DEFAULT 200,
  commissionAmount INTEGER NOT NULL DEFAULT 0,
  idempotencyKey TEXT UNIQUE,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS AgentSettlement (
  id TEXT PRIMARY KEY,
  agentId TEXT NOT NULL REFERENCES Agent(id),
  periodStart TEXT NOT NULL,
  periodEnd TEXT NOT NULL,
  collectedTotal INTEGER NOT NULL,
  commissionTotal INTEGER NOT NULL,
  paidToCompany INTEGER NOT NULL,
  proofKey TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  confirmedBy TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS CommissionRule (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL DEFAULT 'global',
  agentId TEXT,
  operation TEXT NOT NULL,
  rateBps INTEGER NOT NULL,
  effectiveFrom TEXT NOT NULL DEFAULT (datetime('now')),
  createdBy TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS GameProvider (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  adapter TEXT NOT NULL,
  isActive INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS Game (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  providerId TEXT REFERENCES GameProvider(id),
  category TEXT NOT NULL,
  config TEXT,
  rtp REAL,
  minBet INTEGER,
  maxBet INTEGER,
  isActive INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS GameSession (
  id TEXT PRIMARY KEY,
  gameId TEXT NOT NULL REFERENCES Game(id),
  userId TEXT,
  mode TEXT NOT NULL DEFAULT 'demo',
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active',
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS GameRound (
  id TEXT PRIMARY KEY,
  sessionId TEXT NOT NULL REFERENCES GameSession(id),
  status TEXT NOT NULL DEFAULT 'finished',
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS GameBet (
  id TEXT PRIMARY KEY,
  userId TEXT REFERENCES User(id),
  roundId TEXT NOT NULL REFERENCES GameRound(id),
  betAmount INTEGER NOT NULL,
  winAmount INTEGER NOT NULL DEFAULT 0,
  providerTxId TEXT UNIQUE,
  outcome TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS DemoBalance (
  id TEXT PRIMARY KEY,
  userId TEXT UNIQUE REFERENCES User(id) ON DELETE CASCADE,
  balance INTEGER NOT NULL DEFAULT 100000 CHECK (balance >= 0),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS BingoRoomTemplate (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  ticketPrice INTEGER NOT NULL CHECK (ticketPrice > 0),
  houseBps INTEGER NOT NULL DEFAULT 1500,
  minPlayers INTEGER NOT NULL DEFAULT 2,
  maxCardsPerPlayer INTEGER NOT NULL DEFAULT 5,
  lobbyCountdownSec INTEGER NOT NULL DEFAULT 60,
  drawIntervalSec INTEGER NOT NULL DEFAULT 5,
  stages TEXT NOT NULL,
  tieMode TEXT NOT NULL DEFAULT 'per_card',
  guaranteedPrize INTEGER NOT NULL DEFAULT 0,
  isActive INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS BingoRound (
  id TEXT PRIMARY KEY,
  templateId TEXT NOT NULL REFERENCES BingoRoomTemplate(id),
  status TEXT NOT NULL DEFAULT 'lobby',
  settingsSnapshot TEXT NOT NULL,
  serverSeedHash TEXT NOT NULL,
  serverSeed TEXT,
  drawnNumbers TEXT NOT NULL DEFAULT '[]',
  currentBall INTEGER,
  pool INTEGER NOT NULL DEFAULT 0,
  playerCount INTEGER NOT NULL DEFAULT 0,
  startsAt TEXT,
  endsAt TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS BingoCard (
  id TEXT PRIMARY KEY,
  roundId TEXT NOT NULL REFERENCES BingoRound(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES User(id),
  cardNumber INTEGER,
  numbers TEXT NOT NULL,
  isWinner INTEGER NOT NULL DEFAULT 0,
  winningStage TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bingo_card_round_num ON BingoCard(roundId, cardNumber) WHERE cardNumber IS NOT NULL;

CREATE TABLE IF NOT EXISTS BingoDraw (
  id TEXT PRIMARY KEY,
  roundId TEXT NOT NULL REFERENCES BingoRound(id) ON DELETE CASCADE,
  drawIndex INTEGER NOT NULL,
  ballNumber INTEGER NOT NULL,
  drawnAt TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (roundId, drawIndex)
);

CREATE TABLE IF NOT EXISTS BingoWinner (
  id TEXT PRIMARY KEY,
  roundId TEXT NOT NULL REFERENCES BingoRound(id) ON DELETE CASCADE,
  cardId TEXT NOT NULL REFERENCES BingoCard(id),
  userId TEXT NOT NULL REFERENCES User(id),
  stage TEXT NOT NULL,
  prize INTEGER NOT NULL,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS AuditLog (
  id TEXT PRIMARY KEY,
  actorType TEXT NOT NULL,
  actorId TEXT,
  action TEXT NOT NULL,
  entityType TEXT,
  entityId TEXT,
  before TEXT,
  after TEXT,
  ip TEXT,
  userAgent TEXT,
  requestId TEXT,
  prevHash TEXT,
  entryHash TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS trg_audit_no_update BEFORE UPDATE ON AuditLog
BEGIN SELECT RAISE(ABORT, 'AuditLog is append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_audit_no_delete BEFORE DELETE ON AuditLog
BEGIN SELECT RAISE(ABORT, 'AuditLog is append-only'); END;

-- Additional tamper-protection triggers for financial & config auditability
CREATE TRIGGER IF NOT EXISTS trg_ledger_account_no_delete BEFORE DELETE ON LedgerAccount
BEGIN SELECT RAISE(ABORT, 'LedgerAccount cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS trg_gamebet_no_update BEFORE UPDATE ON GameBet
BEGIN SELECT RAISE(ABORT, 'GameBet is append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_gamebet_no_delete BEFORE DELETE ON GameBet
BEGIN SELECT RAISE(ABORT, 'GameBet is append-only'); END;

CREATE TABLE IF NOT EXISTS RiskEvent (
  id TEXT PRIMARY KEY,
  userId TEXT,
  type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'low',
  details TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS Setting (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS SettingVersion (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  createdBy TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS trg_setting_version_no_update BEFORE UPDATE ON SettingVersion
BEGIN SELECT RAISE(ABORT, 'SettingVersion is append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_setting_version_no_delete BEFORE DELETE ON SettingVersion
BEGIN SELECT RAISE(ABORT, 'SettingVersion is append-only'); END;

CREATE TABLE IF NOT EXISTS Role (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT
);

CREATE TABLE IF NOT EXISTS Permission (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  description TEXT
);

CREATE TABLE IF NOT EXISTS RolePermission (
  id TEXT PRIMARY KEY,
  roleId TEXT NOT NULL REFERENCES Role(id) ON DELETE CASCADE,
  permissionId TEXT NOT NULL REFERENCES Permission(id) ON DELETE CASCADE,
  UNIQUE (roleId, permissionId)
);

CREATE TABLE IF NOT EXISTS HiLoSession (
  id TEXT PRIMARY KEY,
  userId TEXT REFERENCES User(id) ON DELETE SET NULL,
  mode TEXT NOT NULL CHECK (mode IN ('demo', 'real')),
  betAmount INTEGER NOT NULL CHECK (betAmount > 0),
  currentRank INTEGER NOT NULL,
  currentSuit TEXT NOT NULL,
  stepIndex INTEGER NOT NULL DEFAULT 0,
  skipsUsed INTEGER NOT NULL DEFAULT 0,
  multiplierBps INTEGER NOT NULL DEFAULT 10000,
  serverSeedHash TEXT NOT NULL,
  serverSeed TEXT NOT NULL,
  history TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cashed_out', 'lost')),
  payoutAmount INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  settledAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_hilo_user_status ON HiLoSession(userId, status);

CREATE TABLE IF NOT EXISTS Lucky50RoomTemplate (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  ticketPrice INTEGER NOT NULL CHECK (ticketPrice > 0),
  firstBps INTEGER NOT NULL DEFAULT 6000,
  secondBps INTEGER NOT NULL DEFAULT 2000,
  houseBps INTEGER NOT NULL DEFAULT 2000,
  maxCardsPerPlayer INTEGER NOT NULL DEFAULT 50,
  isActive INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS Lucky50Round (
  id TEXT PRIMARY KEY,
  templateId TEXT NOT NULL REFERENCES Lucky50RoomTemplate(id),
  status TEXT NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'drawing', 'settled')),
  serverSeedHash TEXT NOT NULL,
  serverSeed TEXT,
  firstNumber INTEGER,
  secondNumber INTEGER,
  pool INTEGER NOT NULL DEFAULT 0,
  soldCount INTEGER NOT NULL DEFAULT 0,
  drawStartedAt TEXT,
  settledAt TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_lucky50_round_tpl_status ON Lucky50Round(templateId, status);

CREATE TABLE IF NOT EXISTS Lucky50Ticket (
  id TEXT PRIMARY KEY,
  roundId TEXT NOT NULL REFERENCES Lucky50Round(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES User(id),
  cardNumber INTEGER NOT NULL CHECK (cardNumber >= 1 AND cardNumber <= 50),
  rank INTEGER NOT NULL DEFAULT 0,
  prize INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (roundId, cardNumber)
);
CREATE INDEX IF NOT EXISTS idx_lucky50_ticket_user ON Lucky50Ticket(userId, roundId);

-- Production composite indexes for high-concurrency reads, reporting & cleanup
CREATE INDEX IF NOT EXISTS idx_user_status_created ON User(status, createdAt);
CREATE INDEX IF NOT EXISTS idx_wallet_updated ON Wallet(updatedAt);
CREATE INDEX IF NOT EXISTS idx_idemp_expires ON IdempotencyKey(expiresAt);
CREATE INDEX IF NOT EXISTS idx_otp_expires ON OtpCode(expiresAt);
CREATE INDEX IF NOT EXISTS idx_deposit_user_status ON DepositRequest(userId, status, createdAt);
CREATE INDEX IF NOT EXISTS idx_deposit_agent_status ON DepositRequest(agentId, status, createdAt);
CREATE INDEX IF NOT EXISTS idx_deposit_created ON DepositRequest(createdAt);
CREATE INDEX IF NOT EXISTS idx_withdrawal_user_status ON WithdrawalRequest(userId, status, createdAt);
CREATE INDEX IF NOT EXISTS idx_withdrawal_status_created ON WithdrawalRequest(status, createdAt);
CREATE INDEX IF NOT EXISTS idx_withdrawal_agent_status ON WithdrawalRequest(assignedAgentId, status);
CREATE INDEX IF NOT EXISTS idx_bingo_round_tpl_status ON BingoRound(templateId, status, createdAt);
CREATE INDEX IF NOT EXISTS idx_bingo_round_status_updated ON BingoRound(status, updatedAt);
CREATE INDEX IF NOT EXISTS idx_bingo_card_round_user ON BingoCard(roundId, userId);
CREATE INDEX IF NOT EXISTS idx_bingo_winner_round ON BingoWinner(roundId);
CREATE INDEX IF NOT EXISTS idx_gamebet_user_created ON GameBet(userId, createdAt);
CREATE INDEX IF NOT EXISTS idx_gamebet_round ON GameBet(roundId);
CREATE INDEX IF NOT EXISTS idx_audit_created ON AuditLog(createdAt);
CREATE INDEX IF NOT EXISTS idx_audit_action_created ON AuditLog(action, createdAt);
CREATE INDEX IF NOT EXISTS idx_audit_actor_created ON AuditLog(actorId, createdAt);
CREATE INDEX IF NOT EXISTS idx_risk_created ON RiskEvent(createdAt);
CREATE INDEX IF NOT EXISTS idx_risk_user_created ON RiskEvent(userId, createdAt);
CREATE INDEX IF NOT EXISTS idx_hilo_mode_status ON HiLoSession(mode, status, createdAt);
CREATE INDEX IF NOT EXISTS idx_lucky50_round_status ON Lucky50Round(status, createdAt);

-- ---------- Crash ("Addis Jet") ----------
CREATE TABLE IF NOT EXISTS CrashRoomTemplate (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  minBet INTEGER NOT NULL CHECK (minBet > 0),
  maxBet INTEGER NOT NULL CHECK (maxBet >= minBet),
  bettingWindowSec INTEGER NOT NULL DEFAULT 6,
  maxMultiplierBps INTEGER NOT NULL DEFAULT 1000000,
  isActive INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS CrashRound (
  id TEXT PRIMARY KEY,
  templateId TEXT NOT NULL REFERENCES CrashRoomTemplate(id),
  status TEXT NOT NULL DEFAULT 'betting' CHECK (status IN ('betting', 'flying', 'crashed')),
  serverSeedHash TEXT NOT NULL,
  serverSeed TEXT,
  crashPointBps INTEGER NOT NULL,
  currentMultiplierBps INTEGER NOT NULL DEFAULT 10000,
  bettingEndsAt TEXT NOT NULL,
  startedAt TEXT,
  crashedAt TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_crash_round_tpl_status ON CrashRound(templateId, status, createdAt);

CREATE TABLE IF NOT EXISTS CrashBet (
  id TEXT PRIMARY KEY,
  roundId TEXT NOT NULL REFERENCES CrashRound(id) ON DELETE CASCADE,
  userId TEXT REFERENCES User(id) ON DELETE SET NULL,
  mode TEXT NOT NULL CHECK (mode IN ('demo', 'real')),
  betAmount INTEGER NOT NULL CHECK (betAmount > 0),
  autoCashoutBps INTEGER,
  cashoutMultiplierBps INTEGER,
  payoutAmount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cashed_out', 'lost')),
  idempotencyKey TEXT UNIQUE,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  settledAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_crash_bet_round_status ON CrashBet(roundId, status);
CREATE INDEX IF NOT EXISTS idx_crash_bet_user ON CrashBet(userId, createdAt);

-- ---------- Mines (5x5 Grid) ----------
CREATE TABLE IF NOT EXISTS MinesSession (
  id TEXT PRIMARY KEY,
  userId TEXT REFERENCES User(id) ON DELETE SET NULL,
  mode TEXT NOT NULL CHECK (mode IN ('demo', 'real')),
  betAmount INTEGER NOT NULL CHECK (betAmount > 0),
  mineCount INTEGER NOT NULL CHECK (mineCount >= 1 AND mineCount <= 24),
  minePositions TEXT NOT NULL,
  revealedTiles TEXT NOT NULL DEFAULT '[]',
  multiplierBps INTEGER NOT NULL DEFAULT 10000,
  serverSeedHash TEXT NOT NULL,
  serverSeed TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cashed_out', 'lost')),
  payoutAmount INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  settledAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_mines_user_status ON MinesSession(userId, status);
CREATE INDEX IF NOT EXISTS idx_mines_mode_status ON MinesSession(mode, status, createdAt);

-- ---------- Keno (1-80 Multi-Room Draw) ----------
CREATE TABLE IF NOT EXISTS KenoRoomTemplate (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  minBet INTEGER NOT NULL CHECK (minBet > 0),
  maxBet INTEGER NOT NULL CHECK (maxBet >= minBet),
  drawIntervalSec INTEGER NOT NULL DEFAULT 30,
  isActive INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS KenoRound (
  id TEXT PRIMARY KEY,
  templateId TEXT NOT NULL REFERENCES KenoRoomTemplate(id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled')),
  serverSeedHash TEXT NOT NULL,
  serverSeed TEXT,
  drawnNumbers TEXT NOT NULL DEFAULT '[]',
  drawsAt TEXT NOT NULL,
  settledAt TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_keno_round_tpl_status ON KenoRound(templateId, status, createdAt);

CREATE TABLE IF NOT EXISTS KenoTicket (
  id TEXT PRIMARY KEY,
  roundId TEXT NOT NULL REFERENCES KenoRound(id) ON DELETE CASCADE,
  userId TEXT REFERENCES User(id) ON DELETE SET NULL,
  mode TEXT NOT NULL CHECK (mode IN ('demo', 'real')),
  betAmount INTEGER NOT NULL CHECK (betAmount > 0),
  picks TEXT NOT NULL,
  matchesCount INTEGER NOT NULL DEFAULT 0,
  multiplierBps INTEGER NOT NULL DEFAULT 0,
  payoutAmount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'won', 'lost')),
  idempotencyKey TEXT UNIQUE,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  settledAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_keno_ticket_round ON KenoTicket(roundId, status);
CREATE INDEX IF NOT EXISTS idx_keno_ticket_user ON KenoTicket(userId, createdAt);
