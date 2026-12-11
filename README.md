# TFT Duo Overlay

Lokales OBS-Overlay für **TFT Ranked und Double Up**. Zeigt Rangsymbol und genauen Rang im Fokus, dazu Name und LP dezent. Die letzten zehn Placements stehen als einzelne Badges unter der Karte auf transparentem Hintergrund. Double Up zeigt **beide Spieler mit ihrem eigenen Double-Up-Rang** und zählt gemeinsame Spiele als Teamplätze **1–4**.

## Starten

Node.js 22 oder neuer installieren. Keine zusätzlichen Pakete oder Build-Schritte notwendig.

```powershell
cd "D:\Programmier Umgebung\TFTDuoOverlay"
npm start
```

1. <http://127.0.0.1:3210> im Browser öffnen.
2. Ranked oder Double Up und Serverregion auswählen. Ingame-Namen und Tags selbst eingeben (für Double Up beide Konten derselben Region).
3. Eigenen Development-API-Token vom [Riot Developer Portal](https://developer.riotgames.com/) eintragen und speichern.
4. In OBS eine **Browserquelle** anlegen: URL `http://127.0.0.1:3210/overlay`, **760 × 300 Pixel**. Der Seitenhintergrund ist transparent. Nicht die Einstellungsseite als Quelle verwenden.
5. Den lokalen Dienst während des Streams laufen lassen. Mit `Ctrl+C` beenden.

Die Einstellungsseite enthält eine explizit gekennzeichnete **Demo-Vorschau**. Die kopierte OBS-URL enthält niemals Demodaten. Direkt erreichbar unter `/overlay?demo=1`.

### Token ersetzen

Development-Tokens deaktiviert Riot nach 24 Stunden. Im Developer Portal einen neuen erzeugen und im Tokenfeld speichern. **Kein Neustart nötig; die Session bleibt erhalten.** Ein leeres Tokenfeld behält den vorhandenen Token bei. Nach 401/403 pausieren API-Abfragen bis zum erneuten Speichern.

Token und Kontoeinstellungen liegen ausschließlich lokal in `.data/config.json`. Dieser Ordner ist von Git ausgeschlossen. Die API gibt den Token nie an die Oberfläche zurück. Die Datei enthält den Token im Klartext: nicht teilen oder veröffentlichen. Die App bindet nur an `127.0.0.1`, prüft Host und Origin und benötigt für Änderungen einen eigenen Request-Header. Sie ist für den lokalen PC vorgesehen, nicht für öffentliches Hosting.

### Session-Verhalten

- Beim ersten Speichern beginnt eine Session. **Neue Session starten** setzt den Startzeitpunkt; optional kann eine Uhrzeit innerhalb der letzten sieben Tage gewählt werden.
- Es zählen abgeschlossene Spiele, die **ab diesem Zeitpunkt begonnen haben**. Ein bei Sessionstart bereits laufendes Spiel gehört nicht dazu.
- Neustarts und Tokenwechsel erhalten den gespeicherten Sessionstart. Geänderte Spieler oder Region beginnen eine neue Session.
- Normalmodus, Hyper Roll und andere Queues zählen nicht zur Ranked-/Double-Up-Statistik.
- Bei Double Up zählen nur Spiele, in denen beide gewählten Spieler im selben Team waren. Ein Match zählt einmal. Der Durchschnitt umfasst alle passenden Session-Spiele, die Leiste nur die letzten zehn (neuestes zuerst).
- Double Up liefert derzeit individuelle Platzierungen 1–8: 1/2 → Teamplatz 1, 3/4 → 2, 5/6 → 3, 7/8 → 4. Die App prüft die acht eindeutigen Plätze, bevor sie daraus Teams ableitet. Bei einer abweichenden Datenform wird das Match ausgelassen und ein Hinweis angezeigt. Diese Zuordnung muss beim ersten Live-Test mit euren echten Matches bestätigt werden.
- Kein Eintrag für die ausgewählte Rangliste wird als **Unranked** angezeigt. HTTP-Fehler werden nicht als Unranked verschleiert.

## Riot-Anbindung

| Zweck | Endpoint |
| --- | --- |
| Name + Tag → PUUID | `GET /riot/account/v1/accounts/by-riot-id/{gameName}/{tagLine}` |
| Rangdaten pro Spieler | `GET /tft/league/v1/by-puuid/{puuid}` |
| Match-IDs seit Sessionstart | `GET /tft/match/v1/matches/by-puuid/{puuid}/ids` |
| Matchdetails / Placements | `GET /tft/match/v1/matches/{matchId}` |

Ranglisten: `RANKED_TFT` / `RANKED_TFT_DOUBLE_UP`. Match-Queues: 1100 / 1160. Rangabfragen verwenden den Plattformhost (z. B. `euw1`), Matches den Regionalhost (z. B. `europe`). Account-Auflösung für SEA verwendet `asia`.

Ein zentraler Poller aktualisiert etwa alle 60 Sekunden nach Abschluss einer Abfrage. OBS fragt nur den lokalen Cache ab. Riot-Anfragen werden seriell mit mindestens 1,3 Sekunden Abstand gestartet, Matchdetails zwischengespeichert und lange Matchlisten paginiert. HTTP 429 beachtet `Retry-After`; Netzwerk- und Serverfehler erhalten letzte Werte mit sichtbarem Hinweis. Ein zweiter OBS-Tab erzeugt keine zusätzlichen Riot-Abfragen. Beim Nachladen langer Sessions dauert das erste Ergebnis entsprechend länger. Riot kann neue Matchdaten verzögert bereitstellen.

Die Teamzuordnung verwendet keine undokumentierte `partner_id` und ruft keine Daten über laufende Gegner ab. Ein aktueller Token sowie reale Konten werden ausschließlich vom Nutzer lokal eingetragen; ohne diese Eingaben sind echte Riot-Antworten nicht verifiziert.

## Entwicklung & Tests

```powershell
npm test
```

Node-Test-Runner mit synthetischen Riot-Antworten: getrennte Ranglisten, Teamplätze, Sessionfilter, Duplikate, Pagination, Tokenwechsel, Rate Limits, parallele Konfigurationsänderungen, HTTP-Zugriffsschutz und Persistenz. Keine API-Schlüssel für Tests erforderlich.

Dateien: `server.js` stellt HTTP und lokale Speicherung bereit; `src/riot.js` kapselt Riot-Abfragen, `src/tracker.js` aktualisiert die Session, `src/stats.js` validiert und berechnet die Statistik. Die Oberfläche in `public/` benötigt kein Framework.

Optional einen anderen Port setzen: `$env:PORT=3211; npm start`. In OBS dann den entsprechenden Port verwenden. Zusätzliche Instanzen mit demselben Riot-Token können gemeinsam dessen Anfragelimit erreichen.

## Quellen und Nutzung

- [Riot TFT-Dokumentation](https://developer.riotgames.com/docs/tft)
- [Riot API-Referenz: TFT League](https://developer.riotgames.com/apis#tft-league-v1), [TFT Match](https://developer.riotgames.com/apis#tft-match-v1)
- [API-Schlüssel und Limits](https://developer.riotgames.com/docs/portal#web-apis_api-keys)
- [Queue-Konstanten](https://static.developer.riotgames.com/docs/lol/queues.json)
- [Rangbilder über CommunityDragon](https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets/global/default/images/ranked-emblem/) – lokal enthalten; siehe [ASSETS.md](ASSETS.md).

Dieses öffentliche Repository enthält Quellcode, keinen öffentlichen Riot-Datendienst und keinen geteilten Token. Development-Keys sind für Entwicklung vorgesehen; für dauerhafte persönliche Nutzung bietet Riot Personal Keys an. Ein öffentlich angebotener Dienst benötigt eine passende Riot-Freigabe/Production-Key und gegebenenfalls RSO gemäß den aktuellen Richtlinien.

TFT Duo Overlay isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
