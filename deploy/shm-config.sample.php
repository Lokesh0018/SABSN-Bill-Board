<?php
// SHM Billing v2.3 — server config for Hostinger.
// Put this file OUTSIDE public_html, e.g.  /home/uXXXXXXXX/shm-config.php   (the folder ABOVE public_html).
// Rename it to shm-config.php, fill in every PUT-… value, then:  chmod 600 shm-config.php
// The app refuses to start online payments / the bot while a value still says PUT-.
return [
    // --- database (hPanel → Databases) ---
    'db_host'    => 'localhost',
    'db_port'    => 3306,
    'db_name'    => 'uXXXXXXXX_shm',          // database name from hPanel
    'db_user'    => 'uXXXXXXXX_shmapp',       // database user from hPanel
    'db_pass'    => 'PUT-THE-DATABASE-PASSWORD-HERE',

    // --- the website ---
    'site_url'   => 'https://billing.yourdomain.com/',   // the app's own address, with the / at the end (payment pages link back here)
    'https_only' => true,                     // keep true: the app refuses plain http
    'key_secret' => 'PUT-A-LONG-RANDOM-SECRET-HERE',     // 32+ random characters; locks the saved license keys (bot "Show Key"). Never change it later.
    'log_dir'    => __DIR__ . '/shm-logs',    // error log, outside the website

    // --- Telegram admin bot (@BotFather) ---
    'tg_token'       => 'PUT-THE-BOT-TOKEN-FROM-BOTFATHER',
    'tg_secret'      => 'PUT-A-RANDOM-WEBHOOK-SECRET',   // 32+ letters/numbers; the same text goes in setWebhook (guide step 6)
    'tg_admin_chats' => [688777422],                     // Telegram user IDs allowed to use the bot

    // --- Razorpay (Dashboard → Account & Settings → API keys / Webhooks) ---
    'rzp_key_id'         => 'rzp_live_PUT-KEY-ID',
    'rzp_key_secret'     => 'PUT-KEY-SECRET',
    'rzp_webhook_secret' => 'PUT-THE-WEBHOOK-SECRET',    // the secret you typed when adding the webhook (guide step 7)

    // --- your business (receipts + Terms / Privacy / Refund / Contact page) ---
    'seller_name'    => 'SHM Technologies',
    'seller_address' => 'PUT-YOUR-FULL-ADDRESS',
    'seller_email'   => 'PUT-YOUR-EMAIL',
    'seller_gstin'   => '',                   // only if you are GST-registered
    'support_phone'  => 'PUT-YOUR-MOBILE',    // shown to shop owners in My Plan

    // real-money test only: [shop id => rupees] makes that ONE shop pay a tiny amount (remove after the test)
    // 'test_price'  => [6 => 1],
];
