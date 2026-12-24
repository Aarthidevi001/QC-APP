@echo off
cd /d "%~dp0backend"
python -m pip install -r requirements.txt
start "QC backend" python -m uvicorn app.main:app --port 8000
cd ..\frontend
call npm install
start "" http://localhost:5173
call npm run dev
