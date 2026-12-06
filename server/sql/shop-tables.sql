-- SHM Billing — tables for ONE shop. {p} = the shop's prefix (s1_, s2_, …).
-- The server runs this for every new shop (license.php create_shop_tables); never import it by hand.
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS {p}settings (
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
  print_mode    ENUM('a4','rc','both') NOT NULL DEFAULT 'a4',
  gst_scheme    ENUM('none','composition','regular') NOT NULL DEFAULT 'none',   -- none = no GSTIN (plain BILL)
  comp_rate     DECIMAL(4,2) NOT NULL DEFAULT 1.00,   -- composition tax % on sales (traders 1%)
  bill_gst_on   TINYINT(1)   NOT NULL DEFAULT 0,      -- GST on bills (Tax Invoice); OFF = Bill of Supply
  bill_gst_rate DECIMAL(4,2) NOT NULL DEFAULT 18.00,  -- % used on the next bills when ON
  bill_gst_mode ENUM('add','incl') NOT NULL DEFAULT 'add',   -- add = on top of price · incl = price already includes GST
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS {p}users (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(60)  NOT NULL,
  role        ENUM('owner','staff') NOT NULL,
  phone       VARCHAR(10)  NOT NULL DEFAULT '',    -- login mobile (owner)
  login_ver   INT UNSIGNED NOT NULL DEFAULT 0,     -- +1 on password change / admin reset → other phones log in again
  pin_hash    VARCHAR(255) NOT NULL,
  active      TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login  DATETIME     NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS {p}login_attempts (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ip          VARCHAR(45)  NOT NULL,
  device_id   INT UNSIGNED NULL,
  success     TINYINT(1)   NOT NULL,
  at          DATETIME     NOT NULL,
  KEY ip_at (ip, at),
  KEY dev_at (device_id, at),
  KEY at_idx (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS {p}products (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(120) NOT NULL,
  details     VARCHAR(160) NOT NULL DEFAULT '',
  category    VARCHAR(60)  NOT NULL DEFAULT 'Other',
  price       DECIMAL(12,2) NOT NULL,
  hsn         VARCHAR(8)   NOT NULL DEFAULT '',
  barcode     VARCHAR(40)  NULL,
  photo       VARCHAR(80)  NULL,
  photo_name  VARCHAR(120) NULL,
  active      TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_barcode (barcode),
  KEY idx_active_cat (active, category),
  KEY idx_name (name),
  KEY idx_photo_name (photo_name),
  CONSTRAINT {p}chk_price CHECK (price >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS {p}customers (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(80)  NOT NULL,
  phone       VARCHAR(10)  NULL,
  gstin       VARCHAR(15)  NOT NULL DEFAULT '',
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_bill_at DATETIME    NULL,
  UNIQUE KEY uq_phone (phone),
  KEY idx_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS {p}bills (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bill_no        INT UNSIGNED NOT NULL,
  sl_no          VARCHAR(20)  NOT NULL DEFAULT '',          -- the shop's own serial number (typed, optional), red on the bill
  bill_date      DATE         NOT NULL,
  bill_time      TIME         NOT NULL,
  customer_id    INT UNSIGNED NULL,
  customer_name  VARCHAR(80)  NOT NULL,
  customer_phone VARCHAR(10)  NOT NULL DEFAULT '',
  customer_gstin VARCHAR(15)  NOT NULL DEFAULT '',
  total          DECIMAL(12,2) NOT NULL,                    -- what the customer pays
  gst_mode       ENUM('none','add','incl') NOT NULL DEFAULT 'none',   -- frozen per bill: later setting changes never alter old bills
  gst_rate       DECIMAL(4,2) NOT NULL DEFAULT 0,
  taxable        DECIMAL(12,2) NOT NULL DEFAULT 0,           -- owner's amount (value before GST)
  cgst           DECIMAL(12,2) NOT NULL DEFAULT 0,
  sgst           DECIMAL(12,2) NOT NULL DEFAULT 0,
  igst           DECIMAL(12,2) NOT NULL DEFAULT 0,
  round_off      DECIMAL(6,2)  NOT NULL DEFAULT 0,
  items_count    INT UNSIGNED NOT NULL,
  paid_by        ENUM('Cash','UPI','Later') NOT NULL,   -- Later = Pay later (a due, see dues_payments)
  kind           ENUM('normal','custom') NOT NULL DEFAULT 'normal',   -- custom = Custom Bill (typed products, advance + balance)
  advance        DECIMAL(12,2) NOT NULL DEFAULT 0,          -- Custom Bill: paid now; the rest (total - advance) is owed like Pay later
  advance_by     ENUM('','Cash','UPI') NOT NULL DEFAULT '',
  status         ENUM('ok','cancelled') NOT NULL DEFAULT 'ok',
  cancel_reason  VARCHAR(160) NULL,
  cancelled_by   INT UNSIGNED NULL,
  cancelled_at   DATETIME     NULL,
  created_by     INT UNSIGNED NOT NULL,
  device_name    VARCHAR(100) NOT NULL DEFAULT '',   -- which phone / computer made the bill
  client_ref     CHAR(32)     NOT NULL,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_bill_no (bill_no),
  UNIQUE KEY uq_client_ref (client_ref),
  KEY idx_date (bill_date),
  KEY idx_status_date (status, bill_date, paid_by, total, customer_id, items_count),   -- reports + GST without reading every row
  KEY idx_phone (customer_phone),
  KEY idx_customer (customer_id),
  CONSTRAINT {p}fk_bill_customer FOREIGN KEY (customer_id) REFERENCES {p}customers(id),
  CONSTRAINT {p}fk_bill_user FOREIGN KEY (created_by) REFERENCES {p}users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS {p}bill_items (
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
  KEY idx_bill (bill_id),
  KEY idx_product (product_id),
  CONSTRAINT {p}fk_item_bill FOREIGN KEY (bill_id) REFERENCES {p}bills(id),
  CONSTRAINT {p}fk_item_product FOREIGN KEY (product_id) REFERENCES {p}products(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS {p}purchases (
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
  photo          VARCHAR(40)   NULL,          -- photo of the supplier bill (kept outside the website)
  created_by     INT UNSIGNED  NOT NULL,
  created_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_supplier_inv (supplier, inv_no),
  KEY idx_date (inv_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS {p}gst_filings (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  form         ENUM('CMP-08','GSTR-4') NOT NULL,
  period       VARCHAR(12)   NOT NULL,     -- '2026-27-Q2' (CMP-08) or '2026-27' (GSTR-4)
  filed_on     DATE          NOT NULL,
  arn          VARCHAR(20)   NOT NULL DEFAULT '',
  amount_paid  DECIMAL(12,2) NOT NULL DEFAULT 0,
  created_by   INT UNSIGNED  NOT NULL,
  created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_form_period (form, period)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS {p}audit_log (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED NULL,
  action      VARCHAR(40)  NOT NULL,
  detail      VARCHAR(500) NOT NULL DEFAULT '',
  ip          VARCHAR(45)  NOT NULL DEFAULT '',
  at          DATETIME     NOT NULL,
  KEY idx_at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Money received for "Pay later" bills (full or part). What a customer owes = their Pay later bills − these.
CREATE TABLE IF NOT EXISTS {p}dues_payments (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  customer_id INT UNSIGNED NOT NULL,
  amount      DECIMAL(12,2) NOT NULL,
  method      ENUM('Cash','UPI') NOT NULL,
  note        VARCHAR(120) NOT NULL DEFAULT '',
  paid_at     DATETIME     NOT NULL,
  created_by  INT UNSIGNED NULL,
  KEY idx_customer (customer_id),
  KEY idx_paid_at (paid_at),
  CONSTRAINT {p}chk_due_amt CHECK (amount > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
