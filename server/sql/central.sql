-- SHM Billing — shared tables: shops, license keys, devices, payments, Telegram bot.
-- Each shop's own data lives in its own tables (s1_bills, s2_bills, …) made from shop-tables.sql.
-- Run once (phpMyAdmin Import or the mysql client). Safe to run again.

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS shops (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(120) NOT NULL,
  owner_phone   VARCHAR(10)  NOT NULL DEFAULT '',
  owner_email   VARCHAR(120) NULL,                   -- owner's login email (finds the shop on the login page; one shop per email)
  plan          ENUM('standard','pro','advanced') NOT NULL DEFAULT 'standard',
  status        ENUM('active','blocked') NOT NULL DEFAULT 'active',
  valid_till    DATE         NOT NULL,               -- last day the plan is paid for (inclusive)
  key_hash      CHAR(64)     NOT NULL,               -- sha256 of the license key; the key itself is never stored
  key_hint      VARCHAR(20)  NOT NULL,               -- SHM-7K2P-••••-4TDA (shown in the app and the bot)
  key_enc       VARCHAR(255) NULL,
  sub_id        VARCHAR(40)  NULL,                   -- Razorpay subscription (AutoPay)
  sub_status    VARCHAR(20)  NOT NULL DEFAULT '',    -- '' off · created · on · failed · changed
  sub_plan      VARCHAR(20)  NOT NULL DEFAULT '',    -- plan the AutoPay amount was made for                   -- the key, locked with the server secret (bot "Show Key")
  extra_devices SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  bill_day      TINYINT UNSIGNED NULL,               -- fixed day of the month the plan ends on (31 = last day of short months) -- admin can allow more devices than the plan gives
  first_paid    TINYINT(1) NOT NULL DEFAULT 1,       -- 0 = new shop: locked until the owner picks a plan and pays
  pin_reset     TINYINT(1)   NOT NULL DEFAULT 0,
  reset_code    CHAR(64)     NULL,                   -- sha256 of the one-time code for a login reset (bot shows it to the admin)     -- admin asked: owner sets a new PIN on an already activated device
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_key (key_hash),
  UNIQUE KEY uq_owner_email (owner_email),
  KEY idx_valid (valid_till)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS shop_devices (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  shop_id     INT UNSIGNED NOT NULL,
  token_hash  CHAR(64)     NOT NULL,
  install_id  CHAR(64)     NOT NULL DEFAULT '',      -- sha256 of the phone app's install id (same phone re-activating = same slot)
  name        VARCHAR(100) NOT NULL DEFAULT '',
  revoked     TINYINT(1)   NOT NULL DEFAULT 0,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_used   DATETIME     NULL,
  login_hash  CHAR(64)     NULL,                     -- "stay logged in": sha256 of this phone's login token (cleared by Log out)
  login_uid   INT UNSIGNED NULL,
  login_ver   INT UNSIGNED NULL,                     -- password version at login: a password change ends it
  UNIQUE KEY uq_token (token_hash),
  KEY idx_shop (shop_id, revoked),
  CONSTRAINT fk_dev_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payments (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  shop_id       INT UNSIGNED NOT NULL,
  plan          ENUM('standard','pro','advanced') NOT NULL,
  amount        INT UNSIGNED NOT NULL,                -- paise
  gst_paise     INT UNSIGNED NOT NULL DEFAULT 0,      -- 18% GST inside amount (amount = plan price + GST)
  method        ENUM('razorpay','cash','free','autopay') NOT NULL,
  status        ENUM('created','paid','expired') NOT NULL DEFAULT 'created',
  rzp_order_id  VARCHAR(40)  NULL,                   -- one-tap payment in the app
  rzp_link_id   VARCHAR(40)  NULL,
  rzp_link_url  VARCHAR(200) NULL,
  rzp_payment_id VARCHAR(40) NULL,
  period_from   DATE         NULL,
  period_to     DATE         NULL,
  note          VARCHAR(160) NOT NULL DEFAULT '',
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at       DATETIME     NULL,
  UNIQUE KEY uq_link (rzp_link_id),
  UNIQUE KEY uq_order (rzp_order_id),
  UNIQUE KEY uq_rzp_payment (rzp_payment_id),
  KEY idx_shop (shop_id, status),
  CONSTRAINT fk_pay_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS license_attempts (
  id   BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ip   VARCHAR(45) NOT NULL,
  ok   TINYINT(1)  NOT NULL,
  at   DATETIME    NOT NULL,
  KEY ip_at (ip, at),
  KEY at_idx (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bot_state (
  chat_id     BIGINT       NOT NULL PRIMARY KEY,
  state       VARCHAR(30)  NOT NULL DEFAULT '',
  data        TEXT         NOT NULL,
  updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_log (
  id      BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  shop_id INT UNSIGNED NULL,
  action  VARCHAR(40)  NOT NULL,
  detail  VARCHAR(500) NOT NULL DEFAULT '',
  at      DATETIME     NOT NULL,
  KEY idx_at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS kv (
  k  VARCHAR(40)  NOT NULL PRIMARY KEY,
  v  VARCHAR(200) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Node.js login sessions (server/src/core.js). id = sha256 of the session cookie (the cookie itself is never stored); expires = unix seconds.
CREATE TABLE IF NOT EXISTS sessions (id CHAR(64) NOT NULL PRIMARY KEY, data MEDIUMTEXT NOT NULL, expires INT UNSIGNED NOT NULL, KEY idx_expires (expires)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
