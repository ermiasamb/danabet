-- Danabet MySQL 8.0+ Production Schema (InnoDB, utf8mb4, BIGINT santim money)
-- Note: All timestamps are stored as UTC ISO-8601 strings (VARCHAR(40)) for cross-driver parity with SQLite.

CREATE TABLE IF NOT EXISTS User (
  id VARCHAR(64) PRIMARY KEY,
  phone VARCHAR(64) NOT NULL UNIQUE,
  email VARCHAR(191) UNIQUE,
  passwordHash VARCHAR(255) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  kycLevel INT NOT NULL DEFAULT 0,
  language VARCHAR(8) NOT NULL DEFAULT 'en',
  referralCode VARCHAR(64) UNIQUE,
  riskScore INT NOT NULL DEFAULT 0,
  lastLoginAt VARCHAR(40),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  INDEX idx_user_status_created (status, createdAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS StaffUser (
  id VARCHAR(64) PRIMARY KEY,
  email VARCHAR(191) NOT NULL UNIQUE,
  passwordHash VARCHAR(255) NOT NULL,
  role VARCHAR(32) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  totpSecret VARCHAR(128),
  totpEnabled TINYINT(1) NOT NULL DEFAULT 0,
  ipAllowlist TEXT,
  lastLoginAt VARCHAR(40),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS OtpCode (
  id VARCHAR(64) PRIMARY KEY,
  phone VARCHAR(64) NOT NULL,
  codeHash VARCHAR(128) NOT NULL,
  purpose VARCHAR(32) NOT NULL,
  expiresAt VARCHAR(40) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  consumed TINYINT(1) NOT NULL DEFAULT 0,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  INDEX idx_otp_phone (phone, purpose),
  INDEX idx_otp_expires (expiresAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS KycDocument (
  id VARCHAR(64) PRIMARY KEY,
  userId VARCHAR(64) NOT NULL,
  type VARCHAR(32) NOT NULL,
  storageKey VARCHAR(255) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  reviewerId VARCHAR(64),
  reviewedAt VARCHAR(40),
  rejectReason VARCHAR(255),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT fk_kyc_user FOREIGN KEY (userId) REFERENCES User(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS SelfExclusion (
  id VARCHAR(64) PRIMARY KEY,
  userId VARCHAR(64) NOT NULL,
  until VARCHAR(40) NOT NULL,
  reason VARCHAR(255),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT fk_selfexcl_user FOREIGN KEY (userId) REFERENCES User(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS Wallet (
  id VARCHAR(64) PRIMARY KEY,
  userId VARCHAR(64) NOT NULL UNIQUE,
  currency VARCHAR(16) NOT NULL DEFAULT 'ETB',
  balance BIGINT NOT NULL DEFAULT 0,
  lockedBalance BIGINT NOT NULL DEFAULT 0,
  version INT NOT NULL DEFAULT 0,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT chk_wallet_balance CHECK (balance >= 0),
  CONSTRAINT chk_wallet_locked CHECK (lockedBalance >= 0 AND lockedBalance <= balance),
  CONSTRAINT fk_wallet_user FOREIGN KEY (userId) REFERENCES User(id) ON DELETE CASCADE,
  INDEX idx_wallet_updated (updatedAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS LedgerAccount (
  id VARCHAR(64) PRIMARY KEY,
  code VARCHAR(191) NOT NULL UNIQUE,
  type VARCHAR(32) NOT NULL,
  name VARCHAR(191) NOT NULL,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS LedgerTransaction (
  id VARCHAR(64) PRIMARY KEY,
  type VARCHAR(64) NOT NULL,
  referenceType VARCHAR(64),
  referenceId VARCHAR(128),
  idempotencyKey VARCHAR(191) NOT NULL UNIQUE,
  metadata LONGTEXT,
  createdBy VARCHAR(64),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS LedgerEntry (
  id VARCHAR(64) PRIMARY KEY,
  transactionId VARCHAR(64) NOT NULL,
  accountId VARCHAR(64) NOT NULL,
  direction VARCHAR(16) NOT NULL,
  amount BIGINT NOT NULL,
  balanceAfter BIGINT NOT NULL,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT chk_le_dir CHECK (direction IN ('DEBIT', 'CREDIT')),
  CONSTRAINT chk_le_amt CHECK (amount > 0),
  CONSTRAINT fk_le_tx FOREIGN KEY (transactionId) REFERENCES LedgerTransaction(id) ON DELETE RESTRICT,
  CONSTRAINT fk_le_acc FOREIGN KEY (accountId) REFERENCES LedgerAccount(id) ON DELETE RESTRICT,
  INDEX idx_ledger_entry_acc (accountId, createdAt),
  INDEX idx_ledger_entry_tx (transactionId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS IdempotencyKey (
  id VARCHAR(64) PRIMARY KEY,
  `key` VARCHAR(191) NOT NULL UNIQUE,
  userId VARCHAR(64),
  endpoint VARCHAR(191) NOT NULL,
  response LONGTEXT,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  expiresAt VARCHAR(40) NOT NULL,
  INDEX idx_idemp_expires (expiresAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS Agent (
  id VARCHAR(64) PRIMARY KEY,
  staffUserId VARCHAR(64) UNIQUE,
  displayName VARCHAR(191) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  dailyLimit BIGINT NOT NULL DEFAULT 50000000,
  floatLimit BIGINT NOT NULL DEFAULT 100000000,
  currentUnsettledAmount BIGINT NOT NULL DEFAULT 0,
  rating INT NOT NULL DEFAULT 50,
  lastActiveAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT fk_agent_staff FOREIGN KEY (staffUserId) REFERENCES StaffUser(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS AgentPaymentAccount (
  id VARCHAR(64) PRIMARY KEY,
  agentId VARCHAR(64) NOT NULL,
  provider VARCHAR(32) NOT NULL,
  accountNumber VARCHAR(128) NOT NULL,
  accountName VARCHAR(191) NOT NULL,
  minAmount BIGINT NOT NULL DEFAULT 1000,
  maxAmount BIGINT NOT NULL DEFAULT 50000000,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  dailyReceivedTotal BIGINT NOT NULL DEFAULT 0,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT fk_apa_agent FOREIGN KEY (agentId) REFERENCES Agent(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS DepositRequest (
  id VARCHAR(64) PRIMARY KEY,
  userId VARCHAR(64) NOT NULL,
  agentId VARCHAR(64),
  paymentAccountId VARCHAR(64),
  claimedAmount BIGINT NOT NULL,
  verifiedAmount BIGINT,
  bankReference VARCHAR(191),
  receiptStorageKey VARCHAR(255),
  status VARCHAR(32) NOT NULL DEFAULT 'awaiting_payment',
  paymentRefCode VARCHAR(64) UNIQUE,
  commissionBps INT NOT NULL DEFAULT 500,
  commissionAmount BIGINT NOT NULL DEFAULT 0,
  expiresAt VARCHAR(40) NOT NULL,
  verifiedAt VARCHAR(40),
  rejectedReason VARCHAR(255),
  slaDeadline VARCHAR(40),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT chk_dep_amt CHECK (claimedAmount > 0),
  CONSTRAINT fk_dep_user FOREIGN KEY (userId) REFERENCES User(id),
  CONSTRAINT fk_dep_agent FOREIGN KEY (agentId) REFERENCES Agent(id),
  CONSTRAINT fk_dep_apa FOREIGN KEY (paymentAccountId) REFERENCES AgentPaymentAccount(id),
  INDEX idx_deposit_user_status (userId, status, createdAt),
  INDEX idx_deposit_agent_status (agentId, status, createdAt),
  INDEX idx_deposit_created (createdAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS WithdrawalRequest (
  id VARCHAR(64) PRIMARY KEY,
  userId VARCHAR(64) NOT NULL,
  amount BIGINT NOT NULL,
  fee BIGINT NOT NULL DEFAULT 0,
  destinationProvider VARCHAR(32) NOT NULL,
  destinationAccount VARCHAR(128) NOT NULL,
  destinationName VARCHAR(191) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'pending_admin',
  approvedBy VARCHAR(64),
  assignedAgentId VARCHAR(64),
  payoutReference VARCHAR(191),
  payoutProofKey VARCHAR(255),
  commissionBps INT NOT NULL DEFAULT 200,
  commissionAmount BIGINT NOT NULL DEFAULT 0,
  idempotencyKey VARCHAR(191) UNIQUE,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT chk_wd_amt CHECK (amount > 0),
  CONSTRAINT fk_wd_user FOREIGN KEY (userId) REFERENCES User(id),
  CONSTRAINT fk_wd_agent FOREIGN KEY (assignedAgentId) REFERENCES Agent(id),
  INDEX idx_withdrawal_user_status (userId, status, createdAt),
  INDEX idx_withdrawal_status_created (status, createdAt),
  INDEX idx_withdrawal_agent_status (assignedAgentId, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS AgentSettlement (
  id VARCHAR(64) PRIMARY KEY,
  agentId VARCHAR(64) NOT NULL,
  periodStart VARCHAR(40) NOT NULL,
  periodEnd VARCHAR(40) NOT NULL,
  collectedTotal BIGINT NOT NULL,
  commissionTotal BIGINT NOT NULL,
  paidToCompany BIGINT NOT NULL,
  proofKey VARCHAR(255),
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  confirmedBy VARCHAR(64),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT fk_as_agent FOREIGN KEY (agentId) REFERENCES Agent(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS CommissionRule (
  id VARCHAR(64) PRIMARY KEY,
  scope VARCHAR(32) NOT NULL DEFAULT 'global',
  agentId VARCHAR(64),
  operation VARCHAR(32) NOT NULL,
  rateBps INT NOT NULL,
  effectiveFrom VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  createdBy VARCHAR(64),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS GameProvider (
  id VARCHAR(64) PRIMARY KEY,
  slug VARCHAR(128) NOT NULL UNIQUE,
  name VARCHAR(191) NOT NULL,
  adapter VARCHAR(64) NOT NULL,
  isActive TINYINT(1) NOT NULL DEFAULT 1,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS Game (
  id VARCHAR(64) PRIMARY KEY,
  slug VARCHAR(128) NOT NULL UNIQUE,
  name VARCHAR(191) NOT NULL,
  providerId VARCHAR(64),
  category VARCHAR(64) NOT NULL,
  config LONGTEXT,
  rtp DOUBLE,
  minBet BIGINT,
  maxBet BIGINT,
  isActive TINYINT(1) NOT NULL DEFAULT 1,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT fk_game_prov FOREIGN KEY (providerId) REFERENCES GameProvider(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS GameSession (
  id VARCHAR(64) PRIMARY KEY,
  gameId VARCHAR(64) NOT NULL,
  userId VARCHAR(64),
  mode VARCHAR(16) NOT NULL DEFAULT 'demo',
  token VARCHAR(191) NOT NULL UNIQUE,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT fk_gs_game FOREIGN KEY (gameId) REFERENCES Game(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS GameRound (
  id VARCHAR(64) PRIMARY KEY,
  sessionId VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'finished',
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT fk_gr_sess FOREIGN KEY (sessionId) REFERENCES GameSession(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS GameBet (
  id VARCHAR(64) PRIMARY KEY,
  userId VARCHAR(64),
  roundId VARCHAR(64) NOT NULL,
  betAmount BIGINT NOT NULL,
  winAmount BIGINT NOT NULL DEFAULT 0,
  providerTxId VARCHAR(191) UNIQUE,
  outcome LONGTEXT,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT fk_gb_user FOREIGN KEY (userId) REFERENCES User(id),
  CONSTRAINT fk_gb_round FOREIGN KEY (roundId) REFERENCES GameRound(id),
  INDEX idx_gamebet_user_created (userId, createdAt),
  INDEX idx_gamebet_round (roundId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS DemoBalance (
  id VARCHAR(64) PRIMARY KEY,
  userId VARCHAR(64) UNIQUE,
  balance BIGINT NOT NULL DEFAULT 100000,
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT chk_demo_bal CHECK (balance >= 0),
  CONSTRAINT fk_demo_user FOREIGN KEY (userId) REFERENCES User(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS BingoRoomTemplate (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(191) NOT NULL UNIQUE,
  ticketPrice BIGINT NOT NULL,
  houseBps INT NOT NULL DEFAULT 1500,
  minPlayers INT NOT NULL DEFAULT 2,
  maxCardsPerPlayer INT NOT NULL DEFAULT 5,
  lobbyCountdownSec INT NOT NULL DEFAULT 60,
  drawIntervalSec INT NOT NULL DEFAULT 5,
  stages LONGTEXT NOT NULL,
  tieMode VARCHAR(32) NOT NULL DEFAULT 'per_card',
  guaranteedPrize BIGINT NOT NULL DEFAULT 0,
  isActive TINYINT(1) NOT NULL DEFAULT 1,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT chk_bingo_price CHECK (ticketPrice > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS BingoRound (
  id VARCHAR(64) PRIMARY KEY,
  templateId VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'lobby',
  settingsSnapshot LONGTEXT NOT NULL,
  serverSeedHash VARCHAR(128) NOT NULL,
  serverSeed VARCHAR(128),
  drawnNumbers LONGTEXT NOT NULL,
  currentBall INT,
  pool BIGINT NOT NULL DEFAULT 0,
  playerCount INT NOT NULL DEFAULT 0,
  startsAt VARCHAR(40),
  endsAt VARCHAR(40),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT fk_br_tpl FOREIGN KEY (templateId) REFERENCES BingoRoomTemplate(id),
  INDEX idx_bingo_round_tpl_status (templateId, status, createdAt),
  INDEX idx_bingo_round_status_updated (status, updatedAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS BingoCard (
  id VARCHAR(64) PRIMARY KEY,
  roundId VARCHAR(64) NOT NULL,
  userId VARCHAR(64) NOT NULL,
  cardNumber INT,
  numbers LONGTEXT NOT NULL,
  isWinner TINYINT(1) NOT NULL DEFAULT 0,
  winningStage VARCHAR(64),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT fk_bc_round FOREIGN KEY (roundId) REFERENCES BingoRound(id) ON DELETE CASCADE,
  CONSTRAINT fk_bc_user FOREIGN KEY (userId) REFERENCES User(id),
  UNIQUE KEY idx_bingo_card_round_num (roundId, cardNumber),
  INDEX idx_bingo_card_round_user (roundId, userId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS BingoDraw (
  id VARCHAR(64) PRIMARY KEY,
  roundId VARCHAR(64) NOT NULL,
  drawIndex INT NOT NULL,
  ballNumber INT NOT NULL,
  drawnAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  UNIQUE KEY uq_bingo_draw (roundId, drawIndex),
  CONSTRAINT fk_bd_round FOREIGN KEY (roundId) REFERENCES BingoRound(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS BingoWinner (
  id VARCHAR(64) PRIMARY KEY,
  roundId VARCHAR(64) NOT NULL,
  cardId VARCHAR(64) NOT NULL,
  userId VARCHAR(64) NOT NULL,
  stage VARCHAR(64) NOT NULL,
  prize BIGINT NOT NULL,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT fk_bw_round FOREIGN KEY (roundId) REFERENCES BingoRound(id) ON DELETE CASCADE,
  CONSTRAINT fk_bw_card FOREIGN KEY (cardId) REFERENCES BingoCard(id),
  CONSTRAINT fk_bw_user FOREIGN KEY (userId) REFERENCES User(id),
  INDEX idx_bingo_winner_round (roundId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS AuditLog (
  id VARCHAR(64) PRIMARY KEY,
  actorType VARCHAR(32) NOT NULL,
  actorId VARCHAR(64),
  action VARCHAR(128) NOT NULL,
  entityType VARCHAR(64),
  entityId VARCHAR(128),
  `before` LONGTEXT,
  `after` LONGTEXT,
  ip VARCHAR(64),
  userAgent VARCHAR(512),
  requestId VARCHAR(64),
  prevHash VARCHAR(128),
  entryHash VARCHAR(128),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  INDEX idx_audit_created (createdAt),
  INDEX idx_audit_action_created (action, createdAt),
  INDEX idx_audit_actor_created (actorId, createdAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS RiskEvent (
  id VARCHAR(64) PRIMARY KEY,
  userId VARCHAR(64),
  type VARCHAR(64) NOT NULL,
  severity VARCHAR(16) NOT NULL DEFAULT 'low',
  details LONGTEXT,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  INDEX idx_risk_created (createdAt),
  INDEX idx_risk_user_created (userId, createdAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS Setting (
  `key` VARCHAR(191) PRIMARY KEY,
  value LONGTEXT NOT NULL,
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS SettingVersion (
  id VARCHAR(64) PRIMARY KEY,
  `key` VARCHAR(191) NOT NULL,
  value LONGTEXT NOT NULL,
  createdBy VARCHAR(64),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS Role (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(64) NOT NULL UNIQUE,
  description VARCHAR(255)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS Permission (
  id VARCHAR(64) PRIMARY KEY,
  `key` VARCHAR(128) NOT NULL UNIQUE,
  description VARCHAR(255)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS RolePermission (
  id VARCHAR(64) PRIMARY KEY,
  roleId VARCHAR(64) NOT NULL,
  permissionId VARCHAR(64) NOT NULL,
  UNIQUE KEY uq_role_perm (roleId, permissionId),
  CONSTRAINT fk_rp_role FOREIGN KEY (roleId) REFERENCES Role(id) ON DELETE CASCADE,
  CONSTRAINT fk_rp_perm FOREIGN KEY (permissionId) REFERENCES Permission(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS HiLoSession (
  id VARCHAR(64) PRIMARY KEY,
  userId VARCHAR(64),
  mode VARCHAR(16) NOT NULL,
  betAmount BIGINT NOT NULL,
  currentRank INT NOT NULL,
  currentSuit VARCHAR(8) NOT NULL,
  stepIndex INT NOT NULL DEFAULT 0,
  skipsUsed INT NOT NULL DEFAULT 0,
  multiplierBps INT NOT NULL DEFAULT 10000,
  serverSeedHash VARCHAR(128) NOT NULL,
  serverSeed VARCHAR(128) NOT NULL,
  history LONGTEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  payoutAmount BIGINT NOT NULL DEFAULT 0,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  settledAt VARCHAR(40),
  CONSTRAINT chk_hilo_mode CHECK (mode IN ('demo', 'real')),
  CONSTRAINT chk_hilo_bet CHECK (betAmount > 0),
  CONSTRAINT chk_hilo_status CHECK (status IN ('active', 'cashed_out', 'lost')),
  CONSTRAINT fk_hilo_user FOREIGN KEY (userId) REFERENCES User(id) ON DELETE SET NULL,
  INDEX idx_hilo_user_status (userId, status),
  INDEX idx_hilo_mode_status (mode, status, createdAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS Lucky50RoomTemplate (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(191) NOT NULL UNIQUE,
  ticketPrice BIGINT NOT NULL,
  firstBps INT NOT NULL DEFAULT 6000,
  secondBps INT NOT NULL DEFAULT 2000,
  houseBps INT NOT NULL DEFAULT 2000,
  maxCardsPerPlayer INT NOT NULL DEFAULT 50,
  isActive TINYINT(1) NOT NULL DEFAULT 1,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT chk_l50_price CHECK (ticketPrice > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS Lucky50Round (
  id VARCHAR(64) PRIMARY KEY,
  templateId VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'lobby',
  serverSeedHash VARCHAR(128) NOT NULL,
  serverSeed VARCHAR(128),
  firstNumber INT,
  secondNumber INT,
  pool BIGINT NOT NULL DEFAULT 0,
  soldCount INT NOT NULL DEFAULT 0,
  drawStartedAt VARCHAR(40),
  settledAt VARCHAR(40),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT chk_l50_status CHECK (status IN ('lobby', 'drawing', 'settled')),
  CONSTRAINT fk_l50r_tpl FOREIGN KEY (templateId) REFERENCES Lucky50RoomTemplate(id),
  INDEX idx_lucky50_round_tpl_status (templateId, status),
  INDEX idx_lucky50_round_status (status, createdAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS Lucky50Ticket (
  id VARCHAR(64) PRIMARY KEY,
  roundId VARCHAR(64) NOT NULL,
  userId VARCHAR(64) NOT NULL,
  cardNumber INT NOT NULL,
  `rank` INT NOT NULL DEFAULT 0,
  prize BIGINT NOT NULL DEFAULT 0,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT chk_l50t_num CHECK (cardNumber >= 1 AND cardNumber <= 50),
  UNIQUE KEY uq_l50_ticket (roundId, cardNumber),
  INDEX idx_lucky50_ticket_user (userId, roundId),
  CONSTRAINT fk_l50t_round FOREIGN KEY (roundId) REFERENCES Lucky50Round(id) ON DELETE CASCADE,
  CONSTRAINT fk_l50t_user FOREIGN KEY (userId) REFERENCES User(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS CrashRoomTemplate (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(191) NOT NULL UNIQUE,
  minBet BIGINT NOT NULL,
  maxBet BIGINT NOT NULL,
  bettingWindowSec INT NOT NULL DEFAULT 6,
  maxMultiplierBps INT NOT NULL DEFAULT 1000000,
  isActive TINYINT(1) NOT NULL DEFAULT 1,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT chk_crash_minbet CHECK (minBet > 0),
  CONSTRAINT chk_crash_maxbet CHECK (maxBet >= minBet)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS CrashRound (
  id VARCHAR(64) PRIMARY KEY,
  templateId VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'betting',
  serverSeedHash VARCHAR(128) NOT NULL,
  serverSeed VARCHAR(128),
  crashPointBps INT NOT NULL,
  currentMultiplierBps INT NOT NULL DEFAULT 10000,
  bettingEndsAt VARCHAR(40) NOT NULL,
  startedAt VARCHAR(40),
  crashedAt VARCHAR(40),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT chk_crash_status CHECK (status IN ('betting', 'flying', 'crashed')),
  CONSTRAINT fk_crash_tpl FOREIGN KEY (templateId) REFERENCES CrashRoomTemplate(id),
  INDEX idx_crash_round_tpl_status (templateId, status, createdAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS CrashBet (
  id VARCHAR(64) PRIMARY KEY,
  roundId VARCHAR(64) NOT NULL,
  userId VARCHAR(64),
  mode VARCHAR(16) NOT NULL,
  betAmount BIGINT NOT NULL,
  autoCashoutBps INT,
  cashoutMultiplierBps INT,
  payoutAmount BIGINT NOT NULL DEFAULT 0,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  idempotencyKey VARCHAR(191) UNIQUE,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  settledAt VARCHAR(40),
  CONSTRAINT chk_cb_mode CHECK (mode IN ('demo', 'real')),
  CONSTRAINT chk_cb_amt CHECK (betAmount > 0),
  CONSTRAINT chk_cb_status CHECK (status IN ('active', 'cashed_out', 'lost')),
  CONSTRAINT fk_cb_round FOREIGN KEY (roundId) REFERENCES CrashRound(id) ON DELETE CASCADE,
  CONSTRAINT fk_cb_user FOREIGN KEY (userId) REFERENCES User(id) ON DELETE SET NULL,
  INDEX idx_crash_bet_round_status (roundId, status),
  INDEX idx_crash_bet_user (userId, createdAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS MinesSession (
  id VARCHAR(64) PRIMARY KEY,
  userId VARCHAR(64),
  mode VARCHAR(16) NOT NULL,
  betAmount BIGINT NOT NULL,
  mineCount INT NOT NULL,
  minePositions LONGTEXT NOT NULL,
  revealedTiles LONGTEXT NOT NULL,
  multiplierBps INT NOT NULL DEFAULT 10000,
  serverSeedHash VARCHAR(128) NOT NULL,
  serverSeed VARCHAR(128) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  payoutAmount BIGINT NOT NULL DEFAULT 0,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  settledAt VARCHAR(40),
  CONSTRAINT chk_mines_mode CHECK (mode IN ('demo', 'real')),
  CONSTRAINT chk_mines_amt CHECK (betAmount > 0),
  CONSTRAINT chk_mines_cnt CHECK (mineCount >= 1 AND mineCount <= 24),
  CONSTRAINT chk_mines_status CHECK (status IN ('active', 'cashed_out', 'lost')),
  CONSTRAINT fk_mines_user FOREIGN KEY (userId) REFERENCES User(id) ON DELETE SET NULL,
  INDEX idx_mines_user_status (userId, status),
  INDEX idx_mines_mode_status (mode, status, createdAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS KenoRoomTemplate (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(191) NOT NULL UNIQUE,
  minBet BIGINT NOT NULL,
  maxBet BIGINT NOT NULL,
  drawIntervalSec INT NOT NULL DEFAULT 30,
  isActive TINYINT(1) NOT NULL DEFAULT 1,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT chk_keno_minbet CHECK (minBet > 0),
  CONSTRAINT chk_keno_maxbet CHECK (maxBet >= minBet)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS KenoRound (
  id VARCHAR(64) PRIMARY KEY,
  templateId VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'open',
  serverSeedHash VARCHAR(128) NOT NULL,
  serverSeed VARCHAR(128),
  drawnNumbers LONGTEXT NOT NULL,
  drawsAt VARCHAR(40) NOT NULL,
  settledAt VARCHAR(40),
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  updatedAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  CONSTRAINT chk_keno_status CHECK (status IN ('open', 'settled')),
  CONSTRAINT fk_keno_tpl FOREIGN KEY (templateId) REFERENCES KenoRoomTemplate(id),
  INDEX idx_keno_round_tpl_status (templateId, status, createdAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS KenoTicket (
  id VARCHAR(64) PRIMARY KEY,
  roundId VARCHAR(64) NOT NULL,
  userId VARCHAR(64),
  mode VARCHAR(16) NOT NULL,
  betAmount BIGINT NOT NULL,
  picks LONGTEXT NOT NULL,
  matchesCount INT NOT NULL DEFAULT 0,
  multiplierBps INT NOT NULL DEFAULT 0,
  payoutAmount BIGINT NOT NULL DEFAULT 0,
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  idempotencyKey VARCHAR(191) UNIQUE,
  createdAt VARCHAR(40) NOT NULL DEFAULT (CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z')),
  settledAt VARCHAR(40),
  CONSTRAINT chk_kt_mode CHECK (mode IN ('demo', 'real')),
  CONSTRAINT chk_kt_amt CHECK (betAmount > 0),
  CONSTRAINT chk_kt_status CHECK (status IN ('pending', 'won', 'lost')),
  CONSTRAINT fk_kt_round FOREIGN KEY (roundId) REFERENCES KenoRound(id) ON DELETE CASCADE,
  CONSTRAINT fk_kt_user FOREIGN KEY (userId) REFERENCES User(id) ON DELETE SET NULL,
  INDEX idx_keno_ticket_round (roundId, status),
  INDEX idx_keno_ticket_user (userId, createdAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Append-only tamper protection triggers (MySQL 8+)
DROP TRIGGER IF EXISTS trg_ledger_entry_no_update;
CREATE TRIGGER trg_ledger_entry_no_update BEFORE UPDATE ON LedgerEntry FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LedgerEntry is append-only';

DROP TRIGGER IF EXISTS trg_ledger_entry_no_delete;
CREATE TRIGGER trg_ledger_entry_no_delete BEFORE DELETE ON LedgerEntry FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LedgerEntry is append-only';

DROP TRIGGER IF EXISTS trg_ledger_tx_no_update;
CREATE TRIGGER trg_ledger_tx_no_update BEFORE UPDATE ON LedgerTransaction FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LedgerTransaction is append-only';

DROP TRIGGER IF EXISTS trg_ledger_tx_no_delete;
CREATE TRIGGER trg_ledger_tx_no_delete BEFORE DELETE ON LedgerTransaction FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LedgerTransaction is append-only';

DROP TRIGGER IF EXISTS trg_ledger_account_no_delete;
CREATE TRIGGER trg_ledger_account_no_delete BEFORE DELETE ON LedgerAccount FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LedgerAccount cannot be deleted';

DROP TRIGGER IF EXISTS trg_audit_no_update;
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON AuditLog FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'AuditLog is append-only';

DROP TRIGGER IF EXISTS trg_audit_no_delete;
CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON AuditLog FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'AuditLog is append-only';

DROP TRIGGER IF EXISTS trg_gamebet_no_update;
CREATE TRIGGER trg_gamebet_no_update BEFORE UPDATE ON GameBet FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GameBet is append-only';

DROP TRIGGER IF EXISTS trg_gamebet_no_delete;
CREATE TRIGGER trg_gamebet_no_delete BEFORE DELETE ON GameBet FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GameBet is append-only';

DROP TRIGGER IF EXISTS trg_setting_version_no_update;
CREATE TRIGGER trg_setting_version_no_update BEFORE UPDATE ON SettingVersion FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'SettingVersion is append-only';

DROP TRIGGER IF EXISTS trg_setting_version_no_delete;
CREATE TRIGGER trg_setting_version_no_delete BEFORE DELETE ON SettingVersion FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'SettingVersion is append-only';
