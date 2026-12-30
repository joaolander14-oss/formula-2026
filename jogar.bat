@echo off
title Formula 2026
cd /d "%~dp0"
where python >nul 2>nul || (echo Python nao encontrado. Instale o Python e tente de novo. & pause & exit /b 1)
python servidor.py
pause
