@echo off
title SHM Billing - fresh demo data
cd /d "%~dp0.."
echo.
echo   This wipes the LOCAL demo data and loads fresh sample data:
echo   14 products with photos, 45 bills from April to today, 8 purchases, Q1 GST filed.
echo   (Only this laptop. The live website is never touched.)
echo.
pause
python tests\reset_demo.py
echo.
echo   Done. Refresh the browser (Ctrl+R).
pause
