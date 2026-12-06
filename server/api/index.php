<?php
/** SHM Billing API — the only PHP entry point. Usage: api/?r=<route> */
declare(strict_types=1);

require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/auth.php';
require __DIR__ . '/lib/settings.php';
require __DIR__ . '/lib/products.php';
require __DIR__ . '/lib/bills.php';
require __DIR__ . '/lib/gst.php';
require __DIR__ . '/lib/license.php';
require __DIR__ . '/lib/pay.php';

security_headers();
if (cfg()['https_only'] && !is_https()) fail('Please open the app with https://', 403);

$routes = [
    'GET auth/me'            => 'r_auth_me',
    'POST auth/setup'        => 'r_auth_setup',
    'POST auth/login'        => 'r_auth_login',
    'POST auth/logout'       => 'r_auth_logout',
    'POST auth/password'     => 'r_auth_password',
    'POST auth/phone'        => 'r_auth_phone',
    'POST auth/pass-check'   => 'r_auth_pass_check',
    'GET auth/account'       => 'r_auth_account',
    'GET users'              => 'r_users_list',
    'POST users/add'         => 'r_users_add',
    'POST users/remove'      => 'r_users_remove',
    'POST settings'          => 'r_settings_save',
    'POST settings/gst'      => 'r_settings_bill_gst',
    'GET products'           => 'r_products_list',
    'POST products/save'     => 'r_products_save',
    'POST products/hide'     => 'r_products_hide',
    'POST products/photo'    => 'r_products_photo',
    'POST products/photos'   => 'r_products_photos',
    'POST products/import'   => 'r_products_import',
    'GET products/template'  => 'r_products_template',
    'GET customers/lookup'   => 'r_customers_lookup',
    'GET customers/search'   => 'r_customers_search',
    'GET dues'               => 'r_dues_list',
    'POST products/delete'   => 'r_products_delete',
    'GET badges'             => 'r_badges',
    'GET dues/customer'      => 'r_dues_customer',
    'POST dues/pay'          => 'r_dues_pay',
    'POST bills'             => 'r_bills_create',
    'POST bills/custom'      => 'r_bills_custom',
    'GET bills'              => 'r_bills_list',
    'GET bills/get'          => 'r_bills_get',
    'POST bills/cancel'      => 'r_bills_cancel',
    'GET bills/export'       => 'r_bills_export',
    'GET reports'            => 'r_reports',
    'GET backup'             => 'r_backup',
    'GET gst/overview'       => 'r_gst_overview',
    'GET gst/cmp08'          => 'r_gst_cmp08',
    'GET gst/gstr4'          => 'r_gst_gstr4',
    'GET gst/hsn'            => 'r_gst_hsn',
    'GET gst/export'         => 'r_gst_export',
    'GET gst/report'         => 'r_gst_report',
    'POST gst/settings'      => 'r_gst_settings',
    'GET gst/split'          => 'r_gst_split',
    'POST gst/filed'         => 'r_gst_filed',
    'POST gst/unfile'        => 'r_gst_unfile',
    'GET purchases'          => 'r_purchases_list',
    'POST purchases/save'    => 'r_purchases_save',
    'POST purchases/delete'  => 'r_purchases_delete',
    'POST purchases/photo'   => 'r_purchases_photo_upload',
    'GET purchases/photo'    => 'r_purchases_photo_view',
    'GET products/sales'     => 'r_products_sales',
    'GET devices'            => 'r_devices_list',
    'POST devices/remove'    => 'r_devices_remove',
    'POST devices/rename'    => 'r_devices_rename',
    'POST license/activate'  => 'r_license_activate',
    'GET plans'              => 'r_plans',
    'GET plan'               => 'r_plan',
    'POST plan/request'      => 'r_plan_request',
    'POST pay/start'         => 'r_pay_start',
    'POST pay/check'         => 'r_pay_check',
    'POST pay/verify'        => 'r_pay_verify',
    'POST autopay/start'     => 'r_autopay_start',
    'POST autopay/verify'    => 'r_autopay_verify',
    'POST autopay/cancel'    => 'r_autopay_cancel',
];

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$route = is_string($_GET['r'] ?? null) ? $_GET['r'] : '';
$key = "$method $route";
if (!isset($routes[$key])) fail('Not found', 404);

start_session();
csrf_check();
shop_from_device();      // the license key entered on this device decides the shop (and its tables)
license_gate($key);      // no key / paused / plan ended / feature not in the plan
tg_defer(true);          // answer first; Telegram messages + the daily check after it
$routes[$key]();
