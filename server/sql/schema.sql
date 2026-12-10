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
  comp_rate     DECIMAL(4,2) NOT NULL DEFAULT 1.00,   -- composition tax % on sales
  bill_gst_on   TINYINT(1)   NOT NULL DEFAULT 0,      -- GST on bills (Tax Invoice); OFF = Bill of Supply
  bill_gst_rate DECIMAL(4,2) NOT NULL DEFAULT 18.00,
  bill_gst_mode ENUM('add','incl') NOT NULL DEFAULT 'add',
  updated_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT chk_settings_one CHECK (id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Logins. The owner logs in with email + password (staff share it; separate staff logins are off).
CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(60)  NOT NULL,
  role          ENUM('owner','staff') NOT NULL,
  email         VARCHAR(120) NULL,                  -- login email (unique, lower case)
  phone         VARCHAR(10)  NOT NULL DEFAULT '',   -- shop mobile
  password_hash VARCHAR(255) NOT NULL,              -- bcrypt
  login_ver     INT UNSIGNED NOT NULL DEFAULT 0,    -- +1 on password change: every other device logs in again
  active        TINYINT(1)   NOT NULL DEFAULT 1,
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login    DATETIME     NULL,
  UNIQUE KEY uq_email (email),
  KEY idx_role_active (role, active)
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
  ip          VARCHAR(45)  NOT NULL,
  device_id   INT UNSIGNED NULL,
  success     TINYINT(1)   NOT NULL,
  at          DATETIME     NOT NULL,
  KEY idx_ip_at (ip, at),
  KEY idx_dev_at (device_id, at),
  KEY idx_success_at (success, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Server sessions (the id is stored hashed).
CREATE TABLE IF NOT EXISTS sessions (
  id       CHAR(64)     NOT NULL PRIMARY KEY,
  data     MEDIUMTEXT   NOT NULL,
  expires  INT UNSIGNED NOT NULL,
  KEY idx_expires (expires)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Small saved values (e.g. which Pay later bills the owner has already seen).
CREATE TABLE IF NOT EXISTS kv (
  k  VARCHAR(64)  NOT NULL PRIMARY KEY,
  v  VARCHAR(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Plants, pots, supplies and services. The price is typed on every bill, so it is optional here.
CREATE TABLE IF NOT EXISTS products (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(120) NOT NULL,
  details     VARCHAR(160) NOT NULL DEFAULT '',
  category    VARCHAR(60)  NOT NULL DEFAULT 'Other',
  price       DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  hsn         VARCHAR(8)   NOT NULL DEFAULT '',
  barcode     VARCHAR(40)  NULL,
  photo       VARCHAR(40)  NULL,                  -- <24 hex>.jpg in uploads/products/s1/
  photo_name  VARCHAR(120) NULL,                  -- the photo's original file name (bulk photo upload matches on it)
  active      TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_barcode (barcode),
  KEY idx_active_cat_name (active, category, name),
  KEY idx_name (name),
  KEY idx_photo_name (photo_name),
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
  UNIQUE KEY uq_phone (phone),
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
  customer_gstin VARCHAR(15)  NOT NULL DEFAULT '',
  seller_gstin   VARCHAR(15)  NULL,                         -- the shop GSTIN picked on this bill ('' = No GST, NULL = older bill: the Settings GSTIN)
  total          DECIMAL(12,2) NOT NULL,                    -- what the customer pays
  gst_mode       ENUM('none','add','incl') NOT NULL DEFAULT 'none',   -- frozen per bill
  gst_rate       DECIMAL(4,2) NOT NULL DEFAULT 0,
  taxable        DECIMAL(12,2) NOT NULL DEFAULT 0,
  cgst           DECIMAL(12,2) NOT NULL DEFAULT 0,
  sgst           DECIMAL(12,2) NOT NULL DEFAULT 0,
  igst           DECIMAL(12,2) NOT NULL DEFAULT 0,
  round_off      DECIMAL(6,2)  NOT NULL DEFAULT 0,
  items_count    INT UNSIGNED NOT NULL,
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
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_bill_no (bill_no),
  UNIQUE KEY uq_client_ref (client_ref),
  KEY idx_date (bill_date),
  KEY idx_status_date (status, bill_date, paid_by, total, customer_id, items_count),   -- reports, dashboard + GST from the index
  KEY idx_dues (paid_by, status, customer_id),                                         -- Pay later totals
  KEY idx_phone (customer_phone),
  KEY idx_customer (customer_id),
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
  qty         INT UNSIGNED NOT NULL,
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

-- Supplier bills (for GST). The photo is kept outside the website (data_dir/bill-photos).
CREATE TABLE IF NOT EXISTS purchases (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  inv_date       DATE          NOT NULL,
  supplier       VARCHAR(120)  NOT NULL,
  supplier_gstin VARCHAR(15)   NOT NULL DEFAULT '',
  inv_no         VARCHAR(40)   NOT NULL,
  taxable        DECIMAL(12,2) NOT NULL,
  cgst           DECIMAL(12,2) NOT NULL DEFAULT 0,
  sgst           DECIMAL(12,2) NOT NULL DEFAULT 0,
  igst           DECIMAL(12,2) NOT NULL DEFAULT 0,
  total          DECIMAL(12,2) NOT NULL,
  rcm            TINYINT(1)    NOT NULL DEFAULT 0,
  note           VARCHAR(160)  NOT NULL DEFAULT '',
  photo          VARCHAR(40)   NULL,
  created_by     INT UNSIGNED  NOT NULL,
  created_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_supplier_inv (supplier, inv_no),
  KEY idx_date (inv_date),
  CONSTRAINT fk_purchase_user FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT chk_purchase_money CHECK (taxable >= 0 AND cgst >= 0 AND sgst >= 0 AND igst >= 0 AND total >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- GST returns marked as filed.
-- The shop's GST numbers (GST page). Picked per bill on New Bill and printed on that bill.
CREATE TABLE IF NOT EXISTS gst_numbers (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  gstin      VARCHAR(15)  NOT NULL,
  name       VARCHAR(80)  NOT NULL DEFAULT '',
  rate       DECIMAL(5,2) NOT NULL DEFAULT 0.00,   -- GST % added on bills made with this number (0 = printed only)
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_gstin (gstin)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS gst_filings (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  form         ENUM('CMP-08','GSTR-4') NOT NULL,
  period       VARCHAR(12)   NOT NULL,     -- '2026-27-Q2' (CMP-08) or '2026-27' (GSTR-4)
  filed_on     DATE          NOT NULL,
  arn          VARCHAR(20)   NOT NULL DEFAULT '',
  amount_paid  DECIMAL(12,2) NOT NULL DEFAULT 0,
  created_by   INT UNSIGNED  NOT NULL,
  created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_form_period (form, period),
  CONSTRAINT fk_filing_user FOREIGN KEY (created_by) REFERENCES users(id)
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
  KEY idx_action_at (action, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The one settings row (the owner fills in the rest on the first-run screen).
INSERT IGNORE INTO settings (id, shop_name, terms) VALUES (1, 'Sri Ayyappa Bala Sai Nursery', '');
