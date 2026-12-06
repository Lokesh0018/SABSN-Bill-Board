-- SHM Billing — database schema (MySQL 5.7+/8, MariaDB 10.4+)
-- Run once in phpMyAdmin (Import) or the mysql client.

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS settings (
  id            TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  shop_name     VARCHAR(120) NOT NULL,
  tagline       VARCHAR(160) NOT NULL DEFAULT '',
  bill_header   VARCHAR(60)  NOT NULL DEFAULT '|| OM SAI ||',
  address       VARCHAR(255) NOT NULL DEFAULT '',
  phone1        VARCHAR(20)  NOT NULL DEFAULT '',
  phone2        VARCHAR(20)  NOT NULL DEFAULT '',
  gstin         VARCHAR(15)  NOT NULL DEFAULT '',
  jurisdiction  VARCHAR(80)  NOT NULL DEFAULT '',
  terms         TEXT         NOT NULL,
  next_bill_no  INT UNSIGNED NOT NULL DEFAULT 1,
  print_mode    ENUM('a4','rc','both') NOT NULL DEFAULT 'a4',
  gst_scheme    ENUM('composition','regular') NOT NULL DEFAULT 'composition',
  comp_rate     DECIMAL(4,2) NOT NULL DEFAULT 1.00,   -- composition tax % on sales (traders 1%)
  bill_gst_on   TINYINT(1)   NOT NULL DEFAULT 0,      -- GST on bills (Tax Invoice); OFF = Bill of Supply
  bill_gst_rate DECIMAL(4,2) NOT NULL DEFAULT 18.00,  -- % used on the next bills when ON
  bill_gst_mode ENUM('add','incl') NOT NULL DEFAULT 'add',   -- add = on top of price · incl = price already includes GST
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (id, shop_name, tagline, address, phone1, phone2, gstin, jurisdiction, terms, next_bill_no, print_mode)
VALUES (1, 'SRI SAI HOME NEEDS', 'Furniture · Mattresses · Home Needs',
        'D.No. 6-107/1C, Chandrampalem Junction, Madhurawada, Visakhapatnam – 530 048',
        '83416 51860', '97014 97974', '37GOVPK7007G1ZF', 'Visakhapatnam',
        'Goods once sold will not be taken back or exchanged.\nOur responsibility ceases once the goods leave our premises.',
        1, 'a4');

CREATE TABLE IF NOT EXISTS users (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(60)  NOT NULL,
  role        ENUM('owner','staff') NOT NULL,
  pin_hash    VARCHAR(255) NOT NULL,
  active      TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login  DATETIME     NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS trusted_devices (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  token_hash  CHAR(64)     NOT NULL UNIQUE,
  name        VARCHAR(100) NOT NULL DEFAULT '',
  revoked     TINYINT(1)   NOT NULL DEFAULT 0,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_used   DATETIME     NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_attempts (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ip          VARCHAR(45)  NOT NULL,
  device_id   INT UNSIGNED NULL,
  success     TINYINT(1)   NOT NULL,
  at          DATETIME     NOT NULL,
  KEY ip_at (ip, at),
  KEY dev_at (device_id, at),
  KEY at_idx (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS products (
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
  CONSTRAINT chk_price CHECK (price >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customers (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(80)  NOT NULL,
  phone       VARCHAR(10)  NULL,
  gstin       VARCHAR(15)  NOT NULL DEFAULT '',
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_bill_at DATETIME    NULL,
  UNIQUE KEY uq_phone (phone),
  KEY idx_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bills (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bill_no        INT UNSIGNED NOT NULL,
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
  paid_by        ENUM('Cash','UPI') NOT NULL,
  status         ENUM('ok','cancelled') NOT NULL DEFAULT 'ok',
  cancel_reason  VARCHAR(160) NULL,
  cancelled_by   INT UNSIGNED NULL,
  cancelled_at   DATETIME     NULL,
  created_by     INT UNSIGNED NOT NULL,
  client_ref     CHAR(32)     NOT NULL,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_bill_no (bill_no),
  UNIQUE KEY uq_client_ref (client_ref),
  KEY idx_date (bill_date),
  KEY idx_status_date (status, bill_date, paid_by, total, customer_id, items_count),   -- reports + GST without reading every row
  KEY idx_phone (customer_phone),
  KEY idx_customer (customer_id),
  CONSTRAINT fk_bill_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
  CONSTRAINT fk_bill_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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
  KEY idx_bill (bill_id),
  KEY idx_product (product_id),
  CONSTRAINT fk_item_bill FOREIGN KEY (bill_id) REFERENCES bills(id),
  CONSTRAINT fk_item_product FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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
  photo          VARCHAR(40)   NULL,          -- photo of the supplier bill (kept outside the website)
  created_by     INT UNSIGNED  NOT NULL,
  created_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_supplier_inv (supplier, inv_no),
  KEY idx_date (inv_date)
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
  UNIQUE KEY uq_form_period (form, period)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_log (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED NULL,
  action      VARCHAR(40)  NOT NULL,
  detail      VARCHAR(500) NOT NULL DEFAULT '',
  ip          VARCHAR(45)  NOT NULL DEFAULT '',
  at          DATETIME     NOT NULL,
  KEY idx_at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
