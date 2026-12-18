-- SABSN Billing — database schema (single shop: Sri Ayyappa Bala Sai Nursery). MySQL 8 / MariaDB 10.6+.
-- Created and upgraded by `npm run migrate` (safe to run again: CREATE TABLE IF NOT EXISTS).
-- Money is DECIMAL(12,2) rupees; the app calculates in paise. Times are India time (+05:30).
SET NAMES utf8mb4;

-- Shop details printed on bills (exactly one row, id = 1).
CREATE TABLE IF NOT EXISTS settings (
  id            TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  shop_name     VARCHAR(120) NOT NULL,
  tagline       VARCHAR(160) NOT NULL DEFAULT '',
  bill_header   VARCHAR(60)  NOT NULL DEFAULT '',
  address       VARCHAR(255) NOT NULL DEFAULT '',
  phone1        VARCHAR(20)  NOT NULL DEFAULT '',
  phone2        VARCHAR(20)  NOT NULL DEFAULT '',
  gstin         VARCHAR(15)  NOT NULL DEFAULT '',
  jurisdiction  VARCHAR(80)  NOT NULL DEFAULT '',
  terms         TEXT         NOT NULL,
  next_bill_no  INT UNSIGNED NOT NULL DEFAULT 1,
  gst_scheme    ENUM('none','composition','regular') NOT NULL DEFAULT 'none',   -- none = no GSTIN (plain BILL)
  bill_gst_mode ENUM('add','incl') NOT NULL DEFAULT 'add',   -- GST added on top of the price, or inside it (the % comes from each GST number)
  plan          ENUM('monthly','quarterly','yearly') NULL,   -- app subscription (Settings → Subscription)
  plan_until    DATE         NULL,                        -- last day the plan covers
  plan_started_at DATETIME   NULL,                        -- exact timestamp when approved package started
  plan_expires_at DATETIME   NULL,                        -- exact timestamp when approved package expires
  updated_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT chk_settings_one CHECK (id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Logins. The owner logs in with email + password (staff share it; separate staff logins are off).
CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(60)  NOT NULL,
  role          ENUM('owner','staff','admin') NOT NULL,
  email         VARCHAR(120) NULL,                  -- login email (unique, lower case)
  phone         VARCHAR(10)  NOT NULL DEFAULT '',   -- shop mobile
  password_hash VARCHAR(255) NOT NULL,              -- bcrypt
  login_ver     INT UNSIGNED NOT NULL DEFAULT 0,    -- +1 on password change: every other device logs in again
  active        TINYINT(1)   NOT NULL DEFAULT 1,
  billing_allowed TINYINT(1) NOT NULL DEFAULT 1,    -- admin can allow/disallow billing per user
  plan          ENUM('monthly','quarterly','yearly') NULL,
  plan_started_at DATETIME   NULL,
  plan_expires_at DATETIME   NULL,
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login    DATETIME     NULL,
  UNIQUE KEY uq_email (email),
  KEY idx_billing_plan (role, active, billing_allowed, plan_expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Phones and computers that logged in (cookie token stored hashed). "Stay logged in" lives here too.
CREATE TABLE IF NOT EXISTS devices (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  token_hash  CHAR(64)     NOT NULL,                -- sha256 of the device cookie
  install_id  CHAR(64)     NOT NULL DEFAULT '',     -- sha256 of the browser / phone-app install id (same install = same place)
  name        VARCHAR(100) NOT NULL DEFAULT '',
  revoked     TINYINT(1)   NOT NULL DEFAULT 0,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_used   DATETIME     NULL,
  login_hash  CHAR(64)     NULL,                    -- sha256 of this device's "stay logged in" token (cleared by Log out)
  login_uid   INT UNSIGNED NULL,
  login_ver   INT UNSIGNED NULL,
  UNIQUE KEY uq_token (token_hash),
  KEY idx_install (install_id, revoked),
  KEY idx_revoked_used (revoked, last_used),
  CONSTRAINT fk_device_user FOREIGN KEY (login_uid) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Every login try (wrong passwords lock a device / an IP for a while).
CREATE TABLE IF NOT EXISTS login_attempts (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  kind        ENUM('shop','admin') NOT NULL DEFAULT 'shop',   -- shop and /admin logins are limited separately
  ip          VARCHAR(45)  NOT NULL,
  device_id   INT UNSIGNED NULL,
  success     TINYINT(1)   NOT NULL,
  at          DATETIME     NOT NULL,
  KEY idx_ip_at (ip, at),
  KEY idx_dev_at (device_id, at),
  KEY idx_kind_success_at (kind, success, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Server sessions (the id is stored hashed).
CREATE TABLE IF NOT EXISTS sessions (
  id       CHAR(64)     NOT NULL PRIMARY KEY,
  data     MEDIUMTEXT   NOT NULL,
  expires  INT UNSIGNED NOT NULL,
  KEY idx_expires (expires)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Small saved values & admin configuration (e.g. UPI ID, plans, dues seen).
CREATE TABLE IF NOT EXISTS kv (
  k  VARCHAR(64)  NOT NULL PRIMARY KEY,
  v  TEXT         NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Product categories (one row per name; products point to it)
CREATE TABLE IF NOT EXISTS categories (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(60)  NOT NULL,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Plants, pots, supplies and services. Price / HSN / unit fill in on New Bill when the product is picked (all optional).
CREATE TABLE IF NOT EXISTS products (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(120) NOT NULL,
  details     VARCHAR(160) NOT NULL DEFAULT '',
  category_id INT UNSIGNED  NOT NULL,                -- categories.id
  price       DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  hsn         VARCHAR(8)   NOT NULL DEFAULT '',
  unit        VARCHAR(12)  NOT NULL DEFAULT '',   -- '' = pieces; kg, bag, L, m … (decimal quantities)
  barcode     VARCHAR(40)  NULL,
  photo       VARCHAR(40)  NULL,                  -- <24 hex>.jpg in uploads/products/s1/
  photo_name  VARCHAR(120) NULL,                  -- the photo's original file name (bulk photo upload matches on it)
  active      TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_barcode (barcode),
  KEY idx_active_cat_name (active, category_id, name),
  KEY idx_name (name),
  KEY idx_photo_name (photo_name),
  CONSTRAINT fk_product_category FOREIGN KEY (category_id) REFERENCES categories(id),
  CONSTRAINT chk_product_price CHECK (price >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Customers are saved by mobile number (old customers show while typing).
CREATE TABLE IF NOT EXISTS customers (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name         VARCHAR(80)  NOT NULL,
  phone        VARCHAR(16)  NULL,                  -- India: 10 digits; others: +<code><number>
  gstin        VARCHAR(15)  NOT NULL DEFAULT '',
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_bill_at DATETIME     NULL,
  due_paise    BIGINT       NOT NULL DEFAULT 0,       -- Pay later still owed (paise), kept by syncDues on every bill / payment change
  UNIQUE KEY uq_phone (phone),
  KEY idx_due (due_paise),
  KEY idx_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bills (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bill_no        INT UNSIGNED NOT NULL,                     -- running number (settings.next_bill_no)
  sl_no          VARCHAR(20)  NOT NULL DEFAULT '',          -- the shop's own bill-book number, red on the bill
  bill_date      DATE         NOT NULL,
  bill_time      TIME         NOT NULL,
  customer_id    INT UNSIGNED NULL,
  customer_name  VARCHAR(80)  NOT NULL,
  customer_phone VARCHAR(16)  NOT NULL DEFAULT '',
  customer_gstin VARCHAR(15)  NOT NULL DEFAULT '',             -- buyer's GSTIN (B2B); another state than seller_gstin = IGST
  seller_gstin   VARCHAR(15)  NULL,                         -- the shop GSTIN picked on this bill ('' = No GST, NULL = older bill: the Settings GSTIN)
  total          DECIMAL(12,2) NOT NULL,                    -- what the customer pays
  gst_mode       ENUM('none','add','incl') NOT NULL DEFAULT 'none',   -- frozen per bill
  gst_rate       DECIMAL(5,2) NOT NULL DEFAULT 0,
  taxable        DECIMAL(12,2) NOT NULL DEFAULT 0,
  cgst           DECIMAL(12,2) NOT NULL DEFAULT 0,
  sgst           DECIMAL(12,2) NOT NULL DEFAULT 0,
  igst           DECIMAL(12,2) NOT NULL DEFAULT 0,
  round_off      DECIMAL(6,2)  NOT NULL DEFAULT 0,
  items_count    INT UNSIGNED NOT NULL,                     -- pieces: whole quantities added up, a line sold by weight counts 1
  paid_by        ENUM('Cash','UPI','Later') NOT NULL,       -- Later = Pay later (see dues_payments)
  kind           ENUM('normal','custom') NOT NULL DEFAULT 'normal',
  advance        DECIMAL(12,2) NOT NULL DEFAULT 0,          -- Custom Bill: paid now; the rest is owed like Pay later
  advance_by     ENUM('','Cash','UPI') NOT NULL DEFAULT '',
  status         ENUM('ok','cancelled') NOT NULL DEFAULT 'ok',
  cancel_reason  VARCHAR(160) NULL,
  cancelled_by   INT UNSIGNED NULL,
  cancelled_at   DATETIME     NULL,
  created_by     INT UNSIGNED NOT NULL,
  device_name    VARCHAR(100) NOT NULL DEFAULT '',
  client_ref     CHAR(32)     NOT NULL,                     -- one tap = one bill (a double tap returns the same bill)
  version        INT UNSIGNED NOT NULL DEFAULT 0,           -- +1 on every edit / cancel: an edit made on an older copy is refused
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME     NULL,
  UNIQUE KEY uq_bill_no (bill_no),
  UNIQUE KEY uq_client_ref (client_ref),
  KEY idx_date (bill_date),
  KEY idx_status_date (status, bill_date),                                              -- reports + dashboard (date ranges of valid bills)
  KEY idx_cust_dues (customer_id, paid_by, status),                                   -- one customer's Pay later bills (dues), also the customer FK
  KEY idx_status_cust_date (status, customer_id, bill_date),                          -- new customers report
  KEY idx_phone (customer_phone),
  KEY idx_sl_no (sl_no),                                                               -- next Sl. No. + search by bill-book number
  KEY idx_seller_gstin (seller_gstin),                                                 -- bills per GST number (GST page)
  KEY idx_created_by (created_by),
  KEY idx_cancelled_by (cancelled_by),
  CONSTRAINT fk_bill_customer  FOREIGN KEY (customer_id)  REFERENCES customers(id),
  CONSTRAINT fk_bill_user      FOREIGN KEY (created_by)   REFERENCES users(id),
  CONSTRAINT fk_bill_cancelled FOREIGN KEY (cancelled_by) REFERENCES users(id),
  CONSTRAINT chk_bill_money CHECK (total >= 0 AND advance >= 0 AND advance <= total AND items_count > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Bill lines keep their own name, price and amount, so old bills never change when a product changes or is deleted.
CREATE TABLE IF NOT EXISTS bill_items (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bill_id     INT UNSIGNED NOT NULL,
  product_id  INT UNSIGNED NULL,
  name        VARCHAR(120) NOT NULL,
  details     VARCHAR(160) NOT NULL DEFAULT '',
  hsn         VARCHAR(8)   NOT NULL DEFAULT '',
  qty         DECIMAL(10,3) NOT NULL,              -- 2, 2.5 (kg) …
  unit        VARCHAR(12)  NOT NULL DEFAULT '',   -- '' = pieces
  rate        DECIMAL(12,2) NOT NULL,
  amount      DECIMAL(12,2) NOT NULL,
  taxable     DECIMAL(12,2) NOT NULL DEFAULT 0,
  tax         DECIMAL(12,2) NOT NULL DEFAULT 0,
  sort        SMALLINT UNSIGNED NOT NULL,
  KEY idx_bill (bill_id, sort),
  KEY idx_product (product_id),
  KEY idx_name (name),
  CONSTRAINT fk_item_bill    FOREIGN KEY (bill_id)    REFERENCES bills(id)    ON DELETE CASCADE,
  CONSTRAINT fk_item_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
  CONSTRAINT chk_item CHECK (qty > 0 AND rate >= 0 AND amount >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Money received for Pay later bills (full or part). What a customer owes = their Pay later bills − these.
CREATE TABLE IF NOT EXISTS dues_payments (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  customer_id INT UNSIGNED NOT NULL,
  amount      DECIMAL(12,2) NOT NULL,
  method      ENUM('Cash','UPI') NOT NULL,
  note        VARCHAR(120) NOT NULL DEFAULT '',
  paid_at     DATETIME     NOT NULL,
  created_by  INT UNSIGNED NULL,
  KEY idx_customer (customer_id, paid_at),
  KEY idx_paid_at (paid_at),
  CONSTRAINT fk_due_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
  CONSTRAINT fk_due_user     FOREIGN KEY (created_by)  REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT chk_due_amount CHECK (amount > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The shop's GST numbers (GST page). Picked per bill on New Bill and printed on that bill.
CREATE TABLE IF NOT EXISTS gst_numbers (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  gstin      VARCHAR(15)  NOT NULL,
  name       VARCHAR(80)  NOT NULL DEFAULT '',
  rate       DECIMAL(5,2) NOT NULL DEFAULT 0.00,   -- GST % added on bills made with this number (0 = printed only)
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_gstin (gstin)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Subscription payments via Admin UPI ID (billboard user pays & submits UTR -> Admin verifies & approves)
CREATE TABLE IF NOT EXISTS plan_payments (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  plan        ENUM('monthly','quarterly','yearly') NOT NULL,
  plan_label  VARCHAR(60)  NOT NULL DEFAULT '',
  months      TINYINT UNSIGNED NOT NULL DEFAULT 1,
  amount      DECIMAL(10,2) NOT NULL,
  upi_id      VARCHAR(120) NOT NULL DEFAULT '',
  utr         VARCHAR(60)  NULL,
  payer_name  VARCHAR(80)  NOT NULL DEFAULT '',
  user_note   VARCHAR(255) NOT NULL DEFAULT '',
  status      ENUM('pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
  period_from DATETIME     NULL,
  period_to   DATETIME     NULL,
  admin_note  VARCHAR(255) NOT NULL DEFAULT '',
  created_by  INT UNSIGNED NULL,
  reviewed_by INT UNSIGNED NULL,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at DATETIME     NULL,
  KEY idx_status (status, created_at),
  KEY idx_status_reviewed (status, reviewed_at),
  KEY idx_created_at (created_at),
  KEY idx_plan_status (plan, status),
  KEY idx_created_by (created_by),
  KEY idx_utr (utr)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Notifications for Admin (/admin dashboard: payment submitted, plan expiry alerts, approvals)
CREATE TABLE IF NOT EXISTS admin_notifications (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  type       VARCHAR(40)  NOT NULL,
  title      VARCHAR(160) NOT NULL,
  message    VARCHAR(500) NOT NULL DEFAULT '',
  payment_id INT UNSIGNED NULL,
  reset_id   INT UNSIGNED NULL,
  is_read    TINYINT(1)   NOT NULL DEFAULT 0,
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at    DATETIME     NULL,
  KEY idx_read_at (is_read, created_at),
  KEY idx_type_created (type, created_at),
  KEY idx_payment (payment_id),
  KEY idx_reset (reset_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- User password-reset messages sent from the login screen to /admin
CREATE TABLE IF NOT EXISTS password_reset_requests (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED NULL,
  email       VARCHAR(120) NOT NULL,
  user_name   VARCHAR(80)  NOT NULL DEFAULT '',
  message     VARCHAR(500) NOT NULL DEFAULT '',
  ip          VARCHAR(45)  NOT NULL DEFAULT '',
  status      ENUM('pending','resolved','dismissed') NOT NULL DEFAULT 'pending',
  admin_note  VARCHAR(255) NOT NULL DEFAULT '',
  resolved_by INT UNSIGNED NULL,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at DATETIME     NULL,
  KEY idx_status (status, created_at),
  KEY idx_email (email),
  KEY idx_ip_created (ip, created_at),
  KEY idx_user_status (user_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Who did what (logins, bills cancelled, settings changed …).
CREATE TABLE IF NOT EXISTS audit_log (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED NULL,
  action      VARCHAR(40)  NOT NULL,
  detail      VARCHAR(500) NOT NULL DEFAULT '',
  ip          VARCHAR(45)  NOT NULL DEFAULT '',
  at          DATETIME     NOT NULL,
  KEY idx_at (at),
  KEY idx_action_at (action, at),
  KEY idx_user_at (user_id, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Every bill as it was BEFORE an edit / cancel / delete (the bill with its lines as JSON): nothing is lost for good.
CREATE TABLE IF NOT EXISTS bill_revisions (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bill_id     INT UNSIGNED NOT NULL,                -- no foreign key: the record stays when the bill is deleted
  bill_no     INT UNSIGNED NOT NULL,
  version     INT UNSIGNED NOT NULL,
  action      ENUM('edit','cancel','delete') NOT NULL,
  snapshot    MEDIUMTEXT   NOT NULL,                -- JSON: the bill row + its lines
  user_id     INT UNSIGNED NULL,
  at          DATETIME     NOT NULL,
  KEY idx_bill (bill_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The one settings row (the owner fills in the rest on the first-run screen).
INSERT IGNORE INTO settings (id, shop_name, terms) VALUES (1, 'Sri Ayyappa Bala Sai Nursery', '');
