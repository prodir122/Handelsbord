#!/bin/sh
cd "$(dirname "$0")"
while true; do node server.js; [ $? -eq 42 ] || break; echo "Uppdaterad, startar om..."; done
