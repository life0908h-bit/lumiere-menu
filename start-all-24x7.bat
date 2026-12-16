@echo off
cd /d "%~dp0"
echo Starting Lumiere Menu 24x7 servers on ports 4000, 4001, 4002, 4003...
start "Lumiere Master (4000)" /min cmd /c "set PORT=4000&& node server/index.js --prod"
start "Roast & Crumb (4001)" /min cmd /c "set PORT=4001&& node server/index.js --prod --venue=roast-and-crumb"
start "Saffron & Stone (4002)" /min cmd /c "set PORT=4002&& node server/index.js --prod --venue=saffron-and-stone"
start "Nocturne Rooftop (4003)" /min cmd /c "set PORT=4003&& node server/index.js --prod --venue=nocturne-rooftop"
echo All 4 servers started in minimized windows!
echo Master Studio: http://localhost:4000/admin
echo Roast & Crumb: http://localhost:4001
echo Saffron & Stone: http://localhost:4002
echo Nocturne Rooftop: http://localhost:4003
pause
