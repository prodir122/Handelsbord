# Handelsbord (paper trading, webbversion)

Kör i webbläsaren på din egen dator. Talar bara med Alpacas paper-konto (låtsaspengar).

## Starta
1. Installera Node.js 22 LTS (nodejs.org). Ingen npm install behövs.
2. Dubbelklicka på start.bat (Windows) eller kör ./start.sh. Webbläsaren öppnas på http://localhost:3210
3. Under Inställningar: klistra in Alpaca paper-nycklar, din e-post (krävs av SEC) och GitHub-förrådet för uppdateringar.

## Uppdatera
Inställningar > Sök uppdatering > Installera uppdatering. Appen startar om sig själv (via start.bat).

## Säkerhet
- Servern lyssnar bara på 127.0.0.1 och kräver en särskild header, så andra webbplatser kan inte skicka order via den.
- Risk per affär kapas vid 2 % av portföljen och en enskild aktie vid 25 %.
- Nycklarna ligger i %USERPROFILE%\.handelsbord\settings.json.
