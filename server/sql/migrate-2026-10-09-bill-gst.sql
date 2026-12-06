-- SHM Billing: GST on bills (run once on databases created before 2026-10-09). Safe: only adds columns.
ALTER TABLE settings
  ADD COLUMN bill_gst_on   TINYINT(1)   NOT NULL DEFAULT 0 AFTER comp_rate,
  ADD COLUMN bill_gst_rate DECIMAL(4,2) NOT NULL DEFAULT 18.00 AFTER bill_gst_on,
  ADD COLUMN bill_gst_mode ENUM('add','incl') NOT NULL DEFAULT 'add' AFTER bill_gst_rate;
ALTER TABLE bills
  ADD COLUMN gst_mode  ENUM('none','add','incl') NOT NULL DEFAULT 'none' AFTER total,
  ADD COLUMN gst_rate  DECIMAL(4,2)  NOT NULL DEFAULT 0 AFTER gst_mode,
  ADD COLUMN taxable   DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER gst_rate,
  ADD COLUMN cgst      DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER taxable,
  ADD COLUMN sgst      DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER cgst,
  ADD COLUMN igst      DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER sgst,
  ADD COLUMN round_off DECIMAL(6,2)  NOT NULL DEFAULT 0 AFTER igst;
ALTER TABLE bill_items
  ADD COLUMN taxable DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER amount,
  ADD COLUMN tax     DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER taxable;
UPDATE bills SET taxable = total WHERE gst_mode = 'none';
UPDATE bill_items SET taxable = amount WHERE tax = 0;
