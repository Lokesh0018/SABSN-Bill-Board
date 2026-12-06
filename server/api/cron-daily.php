<?php
/**
 * Daily check from the server's cron (hPanel → Advanced → Cron Jobs, every day 09:05):
 *   php /home/uXXXXXXXX/domains/…/public_html/billing/api/cron-daily.php
 * Asks Razorpay about AutoPay shops whose month ends now (no Telegram message is sent).
 * It also runs by itself on the first app/bot use after 9 AM, so a missing cron only makes it later. Command line only.
 */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/license.php';
require __DIR__ . '/lib/pay.php';
daily_tick();
echo 'daily check done ' . date('c') . "\n";
