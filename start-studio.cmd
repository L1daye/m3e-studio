@echo off
rem 双击启动 M3E Studio（http://127.0.0.1:4317/）。关掉这个窗口，服务就停。
cd /d "%~dp0"
where node >nul 2>nul || (echo 找不到 node，请先安装 Node 22+ & pause & exit /b 1)
if not exist node_modules (echo 先装依赖：npm install & pause & exit /b 1)
start "" http://127.0.0.1:4317/
npm run studio
